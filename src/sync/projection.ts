import { addMoney, balanceDelta, roundMoney } from '../lib/money'
import {
	Data,
	ENTITIES,
	Entity,
	Mutation,
	QueuedMutation,
	recordKey,
	StoredRecord,
} from './types'

export type RecordMap = Map<string, StoredRecord>

/** Derives virtual transfer records from their two transaction legs. */
export function deriveTransfers (map: RecordMap): void {
	const groups = new Map<string, { out?: StoredRecord; inn?: StoredRecord }>()
	for (const record of map.values()) {
		if (record.entity !== 'Transaction' || !record.data.transferGroupId) continue
		const id = String(record.data.transferGroupId)
		const group = groups.get(id) || {}
		if (record.data.type === 'TRANSFER_OUT') group.out = record
		if (record.data.type === 'TRANSFER_IN') group.inn = record
		groups.set(id, group)
	}
	for (const [id, group] of groups) {
		const out = group.out
		const inn = group.inn
		if (!out || !inn) continue
		const key = recordKey('Transfer', id)
		const existing = map.get(key)
		const note = out.data.note
		map.set(key, {
			entity: 'Transfer',
			entityId: id,
			version: existing?.version ?? out.version,
			data: {
				id,
				userId: out.data.userId,
				accountId: out.data.accountId,
				fromBankAccountId: out.data.bankAccountId,
				toBankAccountId: inn.data.bankAccountId,
				amount: out.data.amount,
				date: out.data.date,
				note: note && !String(note).startsWith('Transfer ') ? note : '',
				outId: out.entityId,
				inId: inn.entityId,
				createdAt: out.data.createdAt,
				updatedAt: out.data.updatedAt,
				_syncStatus: out.data._syncStatus || inn.data._syncStatus,
			},
		})
	}
}

/** Applies one local mutation to an in-memory projection. */
export function applyMutation (
	map: RecordMap,
	mutation: Mutation,
	userId: string,
	createdAt: string,
	status: QueuedMutation['status'] = 'pending',
): void {
	const get = (entity: Entity, id?: string | null): Data | undefined =>
		id ? map.get(recordKey(entity, id))?.data : undefined

	const put = (entity: Entity, data: Data): void => {
		const key = recordKey(entity, data.id)
		map.set(key, {
			entity,
			entityId: data.id,
			version: map.get(key)?.version ?? 0,
			data: { ...data, _syncStatus: status },
		})
	}

	const currencyOf = (accountId?: string | null): string =>
		get('Account', accountId)?.currency || 'SAR'

	const adjustBank = (bankId: string | null | undefined, delta: number) => {
		const bank = get('BankAccount', bankId)
		if (!bank || !delta) return
		put('BankAccount', {
			...bank,
			balance: addMoney(bank.balance || 0, delta, currencyOf(bank.accountId)),
		})
	}

	const adjustDebt = (transaction: Data, direction: 1 | -1) => {
		if (
			!transaction.debtId ||
			(transaction.type !== 'DEBT_PAY' && transaction.type !== 'DEBT_RECEIVE')
		) {
			return
		}
		const debt = get('Debt', transaction.debtId)
		if (!debt) return
		const currency = currencyOf(debt.accountId)
		const paid = Math.max(
			0,
			addMoney(debt.paid || 0, direction * transaction.amount, currency),
		)
		put('Debt', {
			...debt,
			paid,
			status: paid >= debt.principal ? 'PAID' : 'ACTIVE',
		})
	}

	const addTransaction = (input: Record<string, any>, id: string) => {
		const bank = get('BankAccount', input.bankAccountId)
		const accountId = bank?.accountId || input.accountId
		const currency = currencyOf(accountId)
		const transaction: Data = {
			...input,
			id,
			userId,
			accountId,
			amount: roundMoney(Number(input.amount), currency),
			date: input.date || createdAt,
			hasReceipt: Boolean(input.receiptData),
			createdAt,
			updatedAt: createdAt,
		}
		put('Transaction', transaction)
		adjustBank(
			transaction.bankAccountId,
			balanceDelta(transaction.type, transaction.amount),
		)
		adjustDebt(transaction, 1)
	}

	const removeTransaction = (id: string) => {
		const transaction = get('Transaction', id)
		if (!transaction) return
		adjustBank(
			transaction.bankAccountId,
			-balanceDelta(transaction.type, transaction.amount),
		)
		adjustDebt(transaction, -1)
		map.delete(recordKey('Transaction', id))
	}

	const firstBank = (accountId?: string | null): Data | undefined =>
		[...map.values()]
			.filter(
				(r) =>
					r.entity === 'BankAccount' &&
					r.data.accountId === accountId &&
					!r.data.isArchived,
			)
			.map((r) => r.data)
			.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))[0]

	const { entity, entityId, type, changes } = mutation

	if (mutation.resolution?.choice === 'server') return

	if (entity === 'Transfer') {
		const legs = [...map.values()].filter(
			(r) =>
				r.entity === 'Transaction' && r.data.transferGroupId === entityId,
		)
		const oldOut = legs.find((r) => r.data.type === 'TRANSFER_OUT')?.data
		const oldIn = legs.find((r) => r.data.type === 'TRANSFER_IN')?.data
		const previous = oldOut
			? {
					fromBankAccountId: oldOut.bankAccountId,
					toBankAccountId: oldIn?.bankAccountId,
					amount: oldOut.amount,
					date: oldOut.date,
					note: oldOut.note,
				}
			: {}
		for (const leg of legs) removeTransaction(leg.entityId)
		map.delete(recordKey('Transfer', entityId))
		if (type === 'delete') return
		const next: Record<string, any> = { ...previous, ...changes }
		const from = get('BankAccount', next.fromBankAccountId)
		const to = get('BankAccount', next.toBankAccountId)
		const common = {
			amount: Number(next.amount),
			date: next.date || createdAt,
			transferGroupId: entityId,
		}
		addTransaction(
			{
				...common,
				bankAccountId: next.fromBankAccountId,
				type: 'TRANSFER_OUT',
				note: next.note || `Transfer to ${to?.name || ''}`,
			},
			oldOut?.id || `${entityId}-out`,
		)
		addTransaction(
			{
				...common,
				bankAccountId: next.toBankAccountId,
				type: 'TRANSFER_IN',
				note: next.note || `Transfer from ${from?.name || ''}`,
			},
			oldIn?.id || `${entityId}-in`,
		)
		return
	}

	if (type === 'action') {
		if (entity === 'Debt' && changes.action === 'pay') {
			const debt = get('Debt', entityId)
			if (!debt) return
			const bank = changes.bankAccountId
				? get('BankAccount', changes.bankAccountId)
				: firstBank(debt.accountId)
			addTransaction(
				{
					bankAccountId: bank?.id,
					accountId: debt.accountId,
					debtId: debt.id,
					contactId: debt.contactId || null,
					type: debt.direction === 'I_OWE' ? 'DEBT_PAY' : 'DEBT_RECEIVE',
					amount: Number(changes.amount),
					date: changes.date || createdAt,
					note: changes.note || `Payment: ${debt.title}`,
				},
				`${mutation.mutationId}-payment`,
			)
		} else if (entity === 'SavingsGoal' && changes.action === 'contribute') {
			const goal = get('SavingsGoal', entityId)
			if (!goal) return
			put('SavingsGoal', {
				...goal,
				currentAmount: addMoney(
					goal.currentAmount || 0,
					Number(changes.amount),
					currencyOf(goal.accountId),
				),
			})
		} else if (entity === 'ListItem' && changes.action === 'purchase') {
			const item = get('ListItem', entityId)
			if (!item) return
			const list = get('ShoppingList', item.listId)
			const bank = changes.bankAccountId
				? get('BankAccount', changes.bankAccountId)
				: firstBank(changes.accountId || list?.accountId)
			addTransaction(
				{
					bankAccountId: bank?.id,
					categoryId: changes.categoryId || item.categoryId || null,
					listItemId: item.id,
					type: 'EXPENSE',
					amount: Number(item.quantity) * Number(item.unitPrice),
					date: changes.date || createdAt,
					note: item.name,
				},
				`${mutation.mutationId}-purchase`,
			)
			put('ListItem', { ...item, isPurchased: true, purchasedAt: createdAt })
		}
		return
	}

	if (entity === 'Transaction') {
		const existing = get('Transaction', entityId)
		if (type === 'create') {
			addTransaction(changes, entityId)
		} else if (type === 'delete') {
			removeTransaction(entityId)
		} else if (existing) {
			const next: Data = { ...existing, ...changes, id: entityId }
			const bank = get('BankAccount', next.bankAccountId)
			if (bank) next.accountId = bank.accountId
			adjustBank(
				existing.bankAccountId,
				-balanceDelta(existing.type, existing.amount),
			)
			adjustBank(next.bankAccountId, balanceDelta(next.type, next.amount))
			adjustDebt(existing, -1)
			adjustDebt(next, 1)
			if ('receiptData' in changes) next.hasReceipt = Boolean(changes.receiptData)
			put('Transaction', { ...next, updatedAt: createdAt })
		}
		return
	}

	if (type === 'create') {
		const data: Data = {
			...defaults(entity),
			...changes,
			id: entityId,
			userId,
			createdAt,
			updatedAt: createdAt,
		}
		if (entity === 'Account') {
			data.balance = 0
			data.accessRole = 'OWNER'
			data.allowedBankAccountIds = null
		}
		if (entity === 'BankAccount') {
			data.balance = Number(changes.initialBalance ?? changes.balance ?? 0)
			delete data.initialBalance
		}
		put(entity, data)
		if (entity === 'Debt' && changes.recordInitial !== false) {
			const bank = changes.bankAccountId
				? get('BankAccount', changes.bankAccountId)
				: firstBank(changes.accountId)
			if (bank) {
				addTransaction(
					{
						bankAccountId: bank.id,
						contactId: changes.contactId || null,
						type: changes.direction === 'I_OWE' ? 'DEBT_RECEIVE' : 'DEBT_PAY',
						amount: Number(changes.principal),
						date: changes.date || changes.startDate,
						note: changes.title,
					},
					`${mutation.mutationId}-initial`,
				)
			}
		}
		return
	}

	if (type === 'update') {
		const existing = get(entity, entityId)
		if (existing) {
			put(entity, { ...existing, ...changes, id: entityId, updatedAt: createdAt })
		}
		return
	}

	if (type === 'delete') {
		const existing = get(entity, entityId)
		map.delete(recordKey(entity, entityId))
		if (!existing) return
		for (const [key, record] of [...map.entries()]) {
			const data = record.data
			if (entity === 'Account' && data.accountId === entityId) {
				if (record.entity === 'ShoppingList') {
					map.set(key, { ...record, data: { ...data, accountId: null } })
				} else {
					map.delete(key)
				}
			} else if (
				entity === 'ShoppingList' &&
				record.entity === 'ListItem' &&
				data.listId === entityId
			) {
				map.delete(key)
			} else if (
				entity === 'Category' &&
				record.entity === 'CategoryItem' &&
				data.categoryId === entityId
			) {
				map.delete(key)
			} else if (entity === 'BankAccount' && record.entity === 'Transaction') {
				if (data.bankAccountId === entityId) {
					map.set(key, { ...record, data: { ...data, bankAccountId: null } })
				}
			}
		}
	}
}

function defaults (entity: Entity): Record<string, any> {
	switch (entity) {
		case 'Account':
			return { isArchived: false, balance: 0 }
		case 'BankAccount':
			return { isArchived: false, type: 'CHECKING', balance: 0 }
		case 'Debt':
			return { paid: 0, status: 'ACTIVE', frequency: 'MONTHLY' }
		case 'SavingsGoal':
			return { currentAmount: 0 }
		case 'RecurringRule':
			return { isActive: true }
		case 'ListItem':
			return { quantity: 1, unitPrice: 0, isPurchased: false, sortOrder: 0 }
		case 'Budget':
			return { categoryIds: '[]', categoryItemIds: '[]' }
		default:
			return {}
	}
}

/** Builds the visible state from confirmed server records and queued mutations. */
export function project (
	server: StoredRecord[],
	queue: QueuedMutation[],
	userId: string,
): Record<Entity, Data[]> {
	const map: RecordMap = new Map(
		server.map((record) => [recordKey(record.entity, record.entityId), record]),
	)
	const affectedWallets = new Set<string>()
	for (const item of queue) {
		if (item.status === 'rejected') continue
		applyMutation(map, item.mutation, userId, item.createdAt, item.status)
	}

	const result = {} as Record<Entity, Data[]>
	for (const entity of ENTITIES) result[entity] = []
	deriveTransfers(map)

	for (const item of queue) {
		if (item.status === 'rejected') continue
		const m = item.mutation
		if (['Transaction', 'Transfer', 'BankAccount', 'Debt', 'ListItem'].includes(m.entity)) {
			for (const record of map.values()) {
				if (record.entity === 'Account') affectedWallets.add(record.entityId)
			}
			break
		}
	}

	for (const record of map.values()) {
		if (result[record.entity]) result[record.entity].push(record.data)
	}

	// Recompute wallet totals from visible bank accounts, matching the web API.
	result.Account = result.Account.map((account) => {
		const allBanks = result.BankAccount.filter(
			(bank) => bank.accountId === account.id,
		)
		const banks = allBanks.filter((bank) => !bank.isArchived)
		if (!affectedWallets.has(account.id) && allBanks.length === 0) return account
		const balance = banks.reduce(
			(sum, bank) => addMoney(sum, Number(bank.balance) || 0, account.currency),
			0,
		)
		return { ...account, balance }
	})

	result.Transaction.sort(
		(a, b) =>
			String(b.date).localeCompare(String(a.date)) ||
			String(b.createdAt).localeCompare(String(a.createdAt)),
	)
	return result
}
