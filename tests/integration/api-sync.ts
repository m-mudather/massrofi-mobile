import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { openStore } from '../helpers/sqlite'
import type { SyncStore } from '../../src/sync/store'
import type { SyncTransport } from '../../src/sync/types'

const localDatabase =
	'postgresql://masareefi:devpassword@localhost:5433/masareefi'
process.env.TEST_DATABASE_URL ||= localDatabase

async function loadApi (path: string): Promise<any> {
	return import(pathToFileURL(
		fileURLToPath(new URL(`../../../api/src/${path}`, import.meta.url)),
	).href)
}

let ctx: any
let web: any
let user: any
let tokens: any
let dir: string
let phone: SyncStore
let second: SyncStore
let wallet: string
let bank: string
let bank2: string
let expenseId: string

const date = '2026-12-27T10:00:00.000Z'

async function request (
	path: string,
	body?: unknown,
	token?: string,
	method = body === undefined ? 'GET' : 'POST',
) {
	const headers: Record<string, string> = {
		'X-Masareefi-Client': 'mobile',
	}
	if (body !== undefined) headers['Content-Type'] = 'application/json'
	if (token) headers.Authorization = `Bearer ${token}`
	const response = await fetch(`${ctx.url}${path}`, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body),
	})
	const text = await response.text()
	const data = text ? JSON.parse(text) : null
	return { status: response.status, data }
}

async function login (email: string) {
	const result = await request('/auth/login', {
		email,
		password: 'correcthorse1',
	})
	assert.equal(result.status, 200, JSON.stringify(result.data))
	assert.ok(result.data.tokens?.accessToken)
	return result.data
}

function transport (
	getToken: () => string,
	options: { lose?: boolean } = {},
): SyncTransport {
	const unwrap = (result: { status: number; data: any }) => {
		if (result.status >= 400) {
			throw Object.assign(
				new Error(JSON.stringify(result.data)),
				{ status: result.status },
			)
		}
		return result.data
	}
	return {
		async push (mutations) {
			const result = unwrap(await request(
				'/api/sync/push',
				{ mutations },
				getToken(),
			))
			if (options.lose) {
				options.lose = false
				throw new Error('Connection lost after server commit')
			}
			return result
		},
		async pull (cursor, limit = 200) {
			const params = new URLSearchParams({ limit: String(limit) })
			if (cursor !== null) params.set('cursor', cursor)
			return unwrap(await request(
				`/api/sync/pull?${params}`,
				undefined,
				getToken(),
			))
		},
	}
}

const main = transport(() => tokens.accessToken)

async function synced (store: SyncStore, t: SyncTransport = main) {
	await store.sync(t)
	const view = await store.read()
	assert.deepEqual(view.queue, [], JSON.stringify(view.queue, null, 2))
	return view
}

async function balance (store: SyncStore, id = bank) {
	const view = await store.read()
	return view.records.BankAccount.find((b) => b.id === id)?.balance
}

async function webBalance (id = bank) {
	const result = await web.get('/api/bank-accounts')
	return result.body.bankAccounts.find((b: any) => b.id === id)?.balance
}

function expense (amount: number) {
	return {
		bankAccountId: bank,
		type: 'EXPENSE',
		amount,
		date,
		note: 'Initial',
	}
}

before(async () => {
	const harness = await loadApi('test/harness.ts')
	ctx = await harness.startTestServer()
	;({ client: web, user } = await harness.registerVerified(ctx.url, {
		email: 'mobile@example.com',
		name: 'Mobile',
	}))
	tokens = (await login('mobile@example.com')).tokens
	dir = mkdtempSync(join(tmpdir(), 'masareefi-integration-'))
	phone = await openStore(join(dir, 'phone.db'), user.id)
	second = await openStore(join(dir, 'second.db'), user.id)
})

after(async () => {
	await phone?.close()
	await second?.close()
	await ctx?.stop()
	if (dir) rmSync(dir, { recursive: true, force: true })
})

test('offline expense persists across restart and reaches the web once', async () => {
	await synced(phone)
	wallet = await phone.mutate('Account', 'create', null, {
		name: 'Main',
		currency: 'SAR',
		icon: 'home',
		color: '#2563CB',
	})
	bank = await phone.mutate('BankAccount', 'create', null, {
		accountId: wallet,
		name: 'Cash',
		type: 'CASH',
		balance: 100,
	})
	bank2 = await phone.mutate('BankAccount', 'create', null, {
		accountId: wallet,
		name: 'Savings',
		type: 'SAVINGS',
		balance: 0,
	})
	const initial = await phone.mutate('Transaction', 'create', null, expense(25.5))
	await phone.close()
	phone = await openStore(join(dir, 'phone.db'), user.id)
	assert.equal(await balance(phone), 74.5)

	await synced(phone)
	await synced(phone)
	assert.equal(await webBalance(), 74.5)
	const transactions = await web.get('/api/transactions')
	assert.equal(
		transactions.body.transactions.filter((t: any) => t.id === initial).length,
		1,
	)
	await phone.mutate('Transaction', 'delete', initial)
	await synced(phone)
	assert.equal(await webBalance(), 100)
	await synced(second)
	assert.equal(await balance(second), 100)
})

test('wallet appearance survives creation and offline edits on another device', async () => {
	const readStyle = async (device: SyncStore) => {
		const item = (await device.read()).records.Account.find(record => record.id === wallet)
		return [item?.icon, item?.color]
	}
	assert.deepEqual(await readStyle(second), ['home', '#2563CB'])
	await phone.mutate('Account', 'update', wallet, { icon: 'airplane', color: '#773FC0' })
	assert.deepEqual(await readStyle(phone), ['airplane', '#773FC0'])
	await synced(phone)
	await synced(second)
	assert.deepEqual(await readStyle(second), ['airplane', '#773FC0'])
})

test('independent edits merge and same-field conflicts persist until resolved', async () => {
	expenseId = await phone.mutate('Transaction', 'create', null, expense(100))
	await synced(phone)
	await synced(second)

	await phone.mutate('Transaction', 'update', expenseId, { note: 'Phone' })
	let result = await web.patch(`/api/transactions/${expenseId}`, { amount: 90 })
	assert.equal(result.status, 200, JSON.stringify(result.body))
	await synced(phone)
	let tx = (await phone.read()).records.Transaction.find((t) => t.id === expenseId)!
	assert.equal(tx.note, 'Phone')
	assert.equal(tx.amount, 90)

	await phone.mutate('Transaction', 'update', expenseId, { amount: 150 })
	result = await web.patch(`/api/transactions/${expenseId}`, { amount: 200 })
	assert.equal(result.status, 200, JSON.stringify(result.body))
	await phone.sync(main)
	await phone.close()
	phone = await openStore(join(dir, 'phone.db'), user.id)
	const conflict = (await phone.read()).queue[0]
	assert.equal(conflict.status, 'conflict')
	assert.equal(conflict.conflict?.local?.amount, 150)
	assert.equal(conflict.conflict?.server?.amount, 200)
	assert.equal(await webBalance(), -100)

	await phone.resolve(conflict.mutation.mutationId, 'local')
	await synced(phone)
	await synced(second)
	assert.equal(await webBalance(), -50)
	assert.equal(await balance(phone), -50)
	assert.equal(await balance(second), -50)
	tx = (await second.read()).records.Transaction.find((t) => t.id === expenseId)!
	assert.equal(tx.amount, 150)
})

test('income and expense edits move the net amount once, including offline account changes', async () => {
	const start = await webBalance(bank)
	const other = await webBalance(bank2)
	const id = await phone.mutate('Transaction', 'create', null, { ...expense(42.75), type: 'INCOME' })
	await synced(phone)
	assert.equal(await webBalance(bank), start + 42.75)
	await phone.mutate('Transaction', 'update', id, { amount: 32.25, bankAccountId: bank2 })
	assert.equal(await balance(phone), start)
	assert.equal(await balance(phone, bank2), other + 32.25)
	await synced(phone)
	assert.equal(await webBalance(bank), start)
	assert.equal(await webBalance(bank2), other + 32.25)
	await phone.mutate('Transaction', 'update', id, { type: 'EXPENSE', amount: 5.5, bankAccountId: bank })
	await synced(phone)
	assert.equal(await webBalance(bank), start - 5.5)
	assert.equal(await webBalance(bank2), other)
	await phone.mutate('Transaction', 'delete', id)
	await synced(phone)
	assert.equal(await webBalance(bank), start)
})

test('transfer retry after a lost response applies both legs once', async () => {
	const before1 = await webBalance(bank)
	const id = await phone.mutate('Transfer', 'create', null, {
		fromBankAccountId: bank,
		toBankAccountId: bank2,
		amount: 10.25,
		date,
	})
	await assert.rejects(
		phone.sync(transport(() => tokens.accessToken, { lose: true })),
		/Connection lost/,
	)
	await phone.close()
	phone = await openStore(join(dir, 'phone.db'), user.id)
	const view = await synced(phone)
	assert.equal(
		view.records.Transaction.filter((t) => t.transferGroupId === id).length,
		2,
	)
	assert.equal(await webBalance(bank2), 10.25)
	assert.equal(
		Math.round((await webBalance(bank)) * 100),
		Math.round((before1 - 10.25) * 100),
	)
	await phone.mutate('Transfer', 'update', id, { amount: 20 })
	await synced(phone)
	assert.equal(await webBalance(bank2), 20)
	const deposit = await phone.mutate('Transaction', 'create', null, {
		...expense(30), bankAccountId: bank2, type: 'INCOME',
	})
	await synced(phone)
	await phone.mutate('Transfer', 'update', id, {
		fromBankAccountId: bank2, toBankAccountId: bank, amount: 7.25,
	})
	assert.equal(await balance(phone), before1 + 7.25)
	assert.equal(await balance(phone, bank2), 22.75)
	const reversed = await synced(phone)
	assert.equal(reversed.records.Transaction.filter(t => t.transferGroupId === id).length, 2)
	assert.equal(await webBalance(bank), before1 + 7.25)
	assert.equal(await webBalance(bank2), 22.75)
	await phone.mutate('Transfer', 'delete', id)
	await phone.mutate('Transaction', 'delete', deposit)
	await synced(phone)
	assert.equal(await webBalance(bank2), 0)
	assert.equal(await webBalance(bank), before1)
})

test('editing a remotely deleted transaction creates a conflict', async () => {
	await synced(phone)
	await phone.mutate('Transaction', 'update', expenseId, { amount: 80 })
	const deleted = await web.delete(`/api/transactions/${expenseId}`)
	assert.equal(deleted.status, 200, JSON.stringify(deleted.body))
	await phone.sync(main)
	const conflict = (await phone.read()).queue[0]
	assert.equal(conflict.status, 'conflict')
	assert.equal(conflict.conflict?.server, null)
	await phone.resolve(conflict.mutation.mutationId, 'server')
	const view = await synced(phone)
	assert.equal(view.records.Transaction.some((t) => t.id === expenseId), false)
	assert.equal(await webBalance(), 100)
	assert.equal(await balance(phone), 100)
})

test('category and child appearance sync and can revert to inheritance', async () => {
	const parentId = await phone.mutate('Category', 'create', null, {
		nameAr: 'رحلات', nameEn: 'Trips', type: 'EXPENSE', icon: 'airplane', color: '#2563CB',
	})
	const child = await phone.mutate('Category', 'create', null, {
		nameAr: 'تنقّل', nameEn: 'Transport', type: 'EXPENSE', parentId, icon: 'car',
	})
	const item = await phone.mutate('CategoryItem', 'create', null, {
		nameAr: 'قطار', nameEn: 'Train', categoryId: child, icon: 'train', color: '#08775D',
	})
	await synced(phone)
	const view = await synced(second)
	assert.equal(view.records.Category.find(c => c.id === parentId)?.color, '#2563CB')
	assert.equal(view.records.Category.find(c => c.id === child)?.parentId, parentId)
	assert.equal(view.records.CategoryItem.find(c => c.id === item)?.icon, 'train')
	await phone.mutate('CategoryItem', 'update', item, { icon: null, color: null })
	await synced(phone)
	const reset = (await synced(second)).records.CategoryItem.find(c => c.id === item)
	assert.equal(reset?.icon, null)
	assert.equal(reset?.color, null)
})

test('all remaining financial entities synchronize', async () => {
	const contact = await phone.mutate('Contact', 'create', null, { name: 'Ali' })
	const category = await phone.mutate('Category', 'create', null, {
		nameAr: 'طعام',
		nameEn: 'Food',
		type: 'EXPENSE',
	})
	const item = await phone.mutate('CategoryItem', 'create', null, {
		categoryId: category,
		nameAr: 'غداء',
		nameEn: 'Lunch',
	})
	const budget = await phone.mutate('Budget', 'create', null, {
		accountId: wallet,
		name: 'Monthly',
		amount: 500,
		period: 'MONTHLY',
		categoryIds: [category],
	})
	const goal = await phone.mutate('SavingsGoal', 'create', null, {
		accountId: wallet,
		name: 'Goal',
		targetAmount: 1000,
		currentAmount: 0,
	})
	await phone.mutate('SavingsGoal', 'action', goal, {
		action: 'contribute',
		amount: 50,
	})
	const debt = await phone.mutate('Debt', 'create', null, {
		accountId: wallet,
		contactId: contact,
		title: 'Loan',
		direction: 'I_OWE',
		principal: 30,
		startDate: date,
	})
	await phone.mutate('Debt', 'action', debt, {
		action: 'pay',
		bankAccountId: bank,
		amount: 10,
		date,
	})
	const recurring = await phone.mutate('RecurringRule', 'create', null, {
		accountId: wallet,
		categoryId: category,
		type: 'EXPENSE',
		amount: 5,
		frequency: 'MONTHLY',
		nextRunAt: '2027-12-27T10:00:00.000Z',
	})
	const list = await phone.mutate('ShoppingList', 'create', null, {
		accountId: wallet,
		name: 'Groceries',
	})
	const listItem = await phone.mutate('ListItem', 'create', null, {
		listId: list,
		categoryId: category,
		name: 'Milk',
		quantity: 2,
		unitPrice: 2.5,
	})
	await phone.mutate('ListItem', 'action', listItem, {
		action: 'purchase',
		bankAccountId: bank,
		categoryId: category,
		date,
	})
	const local = await phone.read()
	const view = await synced(phone)
	for (const [entity, id] of [
		['Contact', contact],
		['Category', category],
		['CategoryItem', item],
		['Budget', budget],
		['SavingsGoal', goal],
		['Debt', debt],
		['RecurringRule', recurring],
		['ShoppingList', list],
		['ListItem', listItem],
	] as const) {
		assert.ok(view.records[entity].some((r) => r.id === id), entity)
	}
	assert.equal(
		view.records.SavingsGoal.find((g) => g.id === goal)?.currentAmount,
		50,
	)
	assert.equal(await webBalance(), 115)
	assert.equal(
		local.records.BankAccount.find((b) => b.id === bank)?.balance,
		115,
	)
})

test('expired cursors reload data and revoked sharing rejects offline writes', async () => {
	const harness = await loadApi('test/harness.ts')
	const member = await harness.registerVerified(ctx.url, {
		email: 'member@example.com',
		name: 'Member',
	})
	const memberAuth = await login('member@example.com')
	const memberTransport = transport(() => memberAuth.tokens.accessToken)
	const shared = await openStore(':memory:', member.user.id)
	const { prisma } = await loadApi('config/prisma.ts')
	try {
		let view = await synced(shared, memberTransport)
		assert.equal(view.records.Account.length, 0)

		await prisma.accountMember.create({
			data: { accountId: wallet, userId: member.user.id, role: 'EDITOR' },
		})
		view = await synced(shared, memberTransport)
		assert.ok(view.records.Account.some((a) => a.id === wallet))

		await shared.mutate('Transaction', 'create', null, expense(3))
		await prisma.accountMember.update({
			where: {
				accountId_userId: { accountId: wallet, userId: member.user.id },
			},
			data: { role: 'VIEWER' },
		})
		await shared.sync(memberTransport)
		view = await shared.read()
		assert.equal(view.queue[0]?.status, 'rejected')
		assert.equal(view.queue[0]?.code, 'FORBIDDEN')
		assert.equal(await webBalance(), 115)
		await shared.discard(view.queue[0].mutation.mutationId)

		await prisma.accountMember.delete({
			where: {
				accountId_userId: { accountId: wallet, userId: member.user.id },
			},
		})
		view = await synced(shared, memberTransport)
		assert.equal(view.records.Account.some((a) => a.id === wallet), false)
		assert.equal(view.records.BankAccount.length, 0)

		await phone.mutate('Contact', 'create', null, { name: 'Pending contact' })
		let expired = true
		const expiring: SyncTransport = {
			push: (mutations) => main.push(mutations),
			async pull (cursor, limit) {
				if (expired) {
					expired = false
					throw Object.assign(new Error('expired'), { status: 410 })
				}
				return main.pull(cursor, limit)
			},
		}
		view = await synced(phone, expiring)
		assert.ok(view.records.Contact.some((c) => c.name === 'Pending contact'))
		assert.equal(await balance(phone), 115)
	} finally {
		await shared.close()
	}
})

test('mobile sessions rotate, revoke, and leave web cookies unchanged', async () => {
	const session = await login('mobile@example.com')
	const refreshed = await request('/auth/mobile/refresh', {
		refreshToken: session.tokens.refreshToken,
	})
	assert.equal(refreshed.status, 200, JSON.stringify(refreshed.data))
	assert.notEqual(
		refreshed.data.tokens.refreshToken,
		session.tokens.refreshToken,
	)
	const me = await request(
		'/auth/me',
		undefined,
		refreshed.data.tokens.accessToken,
	)
	assert.equal(me.status, 200)
	const logout = await request('/auth/mobile/logout', {
		refreshToken: refreshed.data.tokens.refreshToken,
	})
	assert.equal(logout.status, 200)
	const revoked = await request(
		'/api/sync/pull',
		undefined,
		refreshed.data.tokens.accessToken,
	)
	assert.equal(revoked.status, 401)
	assert.equal((await web.get('/auth/me')).status, 200)

	const cookieLogin = await web.post('/auth/login', {
		email: 'mobile@example.com',
		password: 'correcthorse1',
	})
	assert.equal(cookieLogin.status, 200)
	assert.equal(cookieLogin.body.tokens, undefined)
})
