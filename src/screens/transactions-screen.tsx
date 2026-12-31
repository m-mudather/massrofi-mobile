import { FieldError } from '../lib/field-errors'
import { categoryTree } from '../lib/category-style'
import { WalletBadge } from '../ui/wallet-appearance'
import { fonts } from '../ui/theme'
import { dateEntry } from '../lib/number-entry'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { rememberDeletedTransaction } from '../features/transaction-undo'
import { Image, Pressable, View } from 'react-native'
import { api } from '../api/client'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { labelFor } from '../lib/finance'
import { pickImage } from '../lib/images'
import { addMoney, balanceDelta, formatMoney, parseAmount } from '../lib/money'
import type { Data } from '../sync/types'
import {
	confirmAction,
	displayDate,
	errorMessage,
	Form,
	Row,
	Select,
	SyncBadge,
	today,
	useFinance,
	type FormField,
} from '../ui/forms'
import {
	AppText,
	Button,
	Card,
	Field,
	Screen,
	StateMessage,
} from '../ui/primitives'
import { useAppTheme } from '../ui/theme-context'

function nextRun (date: string, repeatFrequency: string, now = Date.now()) {
	const next = new Date(date)
	do {
		if (repeatFrequency === 'DAILY') {
			next.setDate(next.getDate() + 1)
		} else if (repeatFrequency === 'WEEKLY') {
			next.setDate(next.getDate() + 7)
		} else if (repeatFrequency === 'YEARLY') {
			next.setFullYear(next.getFullYear() + 1)
		} else {
			next.setMonth(next.getMonth() + 1)
		}
	} while (next.getTime() <= now)
	return next
}

const transactionResets = {
	type: ['categoryId', 'categoryItemId'],
	categoryId: ['categoryItemId'],
}
const transferResets = { fromBankAccountId: ['toBankAccountId'] }

/** Displays one transaction and opens its details. */
export function TransactionRow ({ transaction, hidden = false, grouped = false }: { transaction: Data; hidden?: boolean; grouped?: boolean }) {
	const f = useFinance()
	const { locale } = useI18n()
	const { colors } = useAppTheme()
	const delta = balanceDelta(transaction.type, transaction.amount)
	const tree = categoryTree(f.records.Category)
	const item = f.find('CategoryItem', transaction.categoryItemId)
	const category = tree.byId.get(transaction.categoryId || item?.categoryId)
	const categoryPath = tree.path(category).map(f.name)
	if (item) categoryPath.push(f.name(item))
	const title = transaction.note || f.name(item) || f.name(category) || labelFor(transaction.type, locale)
	const open = () => {
		if (transaction.transferGroupId) {
			f.navigate('transfer', { id: transaction.transferGroupId })
		} else {
			f.navigate('transaction', { id: transaction.id })
		}
	}
	return (
		<Card>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={`${title}, ${hidden ? '••••' : formatMoney(delta, f.currency(transaction.accountId), locale)}`}
				onPress={open}
				style={{ gap: 12, flexDirection: 'row', alignItems: 'center' }}
			>
				{!transaction.transferGroupId && (category || item) ? (
					<WalletBadge {...tree.style(category, item)} />
				) : (
					<View style={{ padding: 10, borderRadius: 22, backgroundColor: (delta >= 0 ? colors.income : colors.expense) + '16' }}>
						<Ionicons name={transaction.transferGroupId ? 'swap-horizontal' : delta >= 0 ? 'arrow-down' : 'arrow-up'} size={20} color={delta >= 0 ? colors.income : colors.expense} />
					</View>
				)}
				<View style={{ flex: 1, gap: 3 }}>
					<View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
						<AppText numberOfLines={2} style={{ flex: 1, minWidth: 92, fontFamily: fonts.medium }}>{title}</AppText>
						<AppText style={{ flexShrink: 1, fontFamily: fonts.semibold, fontVariant: ['tabular-nums'], color: delta >= 0 ? colors.income : colors.expense }}>
							{hidden ? '••••' : formatMoney(delta, f.currency(transaction.accountId), locale)}
						</AppText>
					</View>
					<AppText variant="caption" isMuted>
						{[
							!grouped && displayDate(transaction.date),
							f.name(f.find('BankAccount', transaction.bankAccountId)),
							categoryPath.filter(name => name !== title).join(' / '),
						].filter(Boolean).join(' · ')}
					</AppText>
				</View>
			</Pressable>
			<SyncBadge record={transaction} />
		</Card>
	)
}

/** Lists and filters transactions stored on the device. */
export function HistoryScreen () {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const { colors } = useAppTheme()
	const [search, setSearch] = useState('')
	const [type, setType] = useState('')
	const [bank, setBank] = useState(f.route.params?.bankAccountId || '')
	const [category, setCategory] = useState('')
	const [from, setFrom] = useState('')
	const [to, setTo] = useState('')
	const [min, setMin] = useState('')
	const [max, setMax] = useState('')
	const [showFilters, setShowFilters] = useState(false)
	const [limit, setLimit] = useState(50)

	const filtered = useMemo(() => {
		const text = search.trim().toLowerCase()
		const number = (value: string) => {
			try {
				return value ? parseAmount(value, 'KWD', { allowZero: true }) : null
			} catch {
				return null
			}
		}
		const minimum = number(min)
		const maximum = number(max)
		return f.records.Transaction.filter((tx) => {
			if (f.walletId && tx.accountId !== f.walletId) return false
			if (type && tx.type !== type) return false
			if (bank && tx.bankAccountId !== bank) return false
			if (category && !categoryTree(f.records.Category).path(f.find('Category', tx.categoryId)).some(c => c.id === category)) return false
			const date = displayDate(tx.date)
			if (from && date < from) return false
			if (to && date > to) return false
			if (minimum !== null && tx.amount < minimum) return false
			if (maximum !== null && tx.amount > maximum) return false
			if (text) {
				const haystack = [
					tx.note,
					...categoryTree(f.records.Category).path(f.find('Category', tx.categoryId)).map(f.name),
					f.name(f.find('CategoryItem', tx.categoryItemId)),
					f.name(f.find('BankAccount', tx.bankAccountId)),
					f.name(f.find('Contact', tx.contactId)),
					String(tx.amount),
				].join(' ').toLowerCase()
				if (!haystack.includes(text)) return false
			}
			return true
		})
	}, [f, search, type, bank, category, from, to, min, max])

	return (
		<Screen title={tr('Transactions', 'العمليات')} onBack={f.canGoBack ? f.goBack : undefined}>
			<Row>
				<Button label={tr('Add transaction', 'إضافة عملية')} onPress={() => f.navigate('transaction', { bankAccountId: bank || undefined })} />
				<Button label={tr('Transfer', 'تحويل')} variant="secondary" onPress={() => f.navigate('transfer')} />
			</Row>
			<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
				<View style={{ flex: 1 }}>
					<Field hideLabel leadingIcon="search-outline" label={tr('Search', 'بحث')} placeholder={tr('Search transactions', 'ابحث في العمليات')} value={search} onChangeText={setSearch} />
				</View>
				<Pressable accessibilityRole="button" accessibilityLabel={tr('Filters', 'عوامل التصفية')} accessibilityState={{ expanded: showFilters }}
					onPress={() => setShowFilters(!showFilters)}
					style={{ backgroundColor: showFilters || type || bank || category || from || to || min || max ? colors.primarySoft : colors.surface,
						padding: 14, borderRadius: 15, borderWidth: 1, borderColor: colors.border }}>
					<Ionicons name="options-outline" color={colors.primary} size={22} />
				</Pressable>
			</View>
			{showFilters ? (
				<Card>
					<Select
						label={tr('Type', 'النوع')}
						value={type}
						onChange={setType}
						options={['EXPENSE', 'INCOME', 'TRANSFER_OUT', 'TRANSFER_IN', 'DEBT_PAY', 'DEBT_RECEIVE'].map(
							(value) => ({ value, label: labelFor(value, locale) }),
						)}
					/>
					<Select
						label={tr('Bank account', 'الحساب البنكي')}
						value={bank}
						onChange={setBank}
						options={f.records.BankAccount.map((b) => ({ value: b.id, label: b.name }))}
					/>
					<Select
						label={tr('Category', 'التصنيف')}
						value={category}
						onChange={setCategory}
						options={categoryTree(f.records.Category).options(f.name)}
					/>
					<Field label={tr('From date', 'من تاريخ')} placeholder="YYYY-MM-DD" value={from} onChangeText={text => setFrom(dateEntry(text))} inputMode="numeric" keyboardType="number-pad" isLtr />
					<Field label={tr('To date', 'إلى تاريخ')} placeholder="YYYY-MM-DD" value={to} onChangeText={text => setTo(dateEntry(text))} inputMode="numeric" keyboardType="number-pad" isLtr />
					<Field label={tr('Minimum amount', 'الحد الأدنى للمبلغ')} value={min} onChangeText={setMin} inputMode="decimal" keyboardType="decimal-pad" isLtr />
					<Field label={tr('Maximum amount', 'الحد الأقصى للمبلغ')} value={max} onChangeText={setMax} inputMode="decimal" keyboardType="decimal-pad" isLtr />
					<Button
						label={tr('Clear filters', 'مسح عوامل التصفية')}
						variant="ghost"
						onPress={() => {
							setType('')
							setBank('')
							setCategory('')
							setFrom('')
							setTo('')
							setMin('')
							setMax('')
						}}
					/>
				</Card>
			) : null}
			{filtered.length === 0 ? (
				<StateMessage title={tr('No transactions found', 'لا توجد عمليات')} />
			) : filtered.slice(0, limit).map((tx, index) => {
				const date = displayDate(tx.date)
				const heading = index === 0 || displayDate(filtered[index - 1].date) !== date
				return (
					<Fragment key={tx.id}>
						{heading && (
							<AppText variant="caption" isMuted style={{ fontFamily: fonts.semibold }}>
								{date === today() ? tr('Today', 'اليوم') : new Date(date + 'T12:00:00').toLocaleDateString(
									locale === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
								)}
							</AppText>
						)}
						<TransactionRow transaction={tx} grouped />
					</Fragment>
				)
			})}
			{filtered.length > limit ? (
				<Button label={tr('Show more', 'عرض المزيد')} variant="secondary" onPress={() => setLimit(limit + 50)} />
			) : null}
		</Screen>
	)
}

/** Creates, edits, and deletes income and expense transactions with receipts. */
export function TransactionScreen () {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const { colors } = useAppTheme()
	const params = f.route.params || {}
	const existing = f.find('Transaction', params.id)
	const [receipt, setReceipt] = useState<string | null>(existing?.receiptData || null)
	const [attachmentsOpen, setAttachmentsOpen] = useState(Boolean(existing?.hasReceipt || existing?.receiptData))
	const [receiptChanged, setReceiptChanged] = useState(false)
	const [scan, setScan] = useState<any>(null)
	const [external, setExternal] = useState<Record<string, any> | undefined>()
	const [values, setValues] = useState<Record<string, any>>({})
	const [error, setError] = useState<string | null>(null)
	const [isScanning, setIsScanning] = useState(false)
	const [needsNote, setNeedsNote] = useState(false)
	const [suggestion, setSuggestion] = useState<any>(null)

	const banks = f.records.BankAccount.filter(
		(b) =>
			(!b.isArchived || b.id === existing?.bankAccountId) &&
			f.canWrite(b.accountId),
	)
	const tree = useMemo(() => categoryTree(f.records.Category), [f.records.Category])
	const latest = useMemo(() => [...f.records.Transaction].sort(
		(a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
	), [f.records.Transaction])
	const lastBank = latest.find(
		(tx) =>
			tx.userId === f.user?.id &&
			banks.some(
				(b) =>
					b.id === tx.bankAccountId &&
					(!f.walletId || b.accountId === f.walletId),
			),
	)?.bankAccountId
	const defaultBank =
		params.bankAccountId ||
		lastBank ||
		banks.find((b) => !f.walletId || b.accountId === f.walletId)?.id ||
		''

	const initial = useMemo(() => existing ? { ...existing } : {
		type: params.type || 'EXPENSE',
		bankAccountId: defaultBank,
		date: today(),
		amount: params.amount,
		note: params.note,
		categoryId: params.categoryId,
		categoryItemId: params.categoryItemId,
		contactId: params.contactId,
	},
	// Capture the initial form values once so background sync doesn't reset input.
	// eslint-disable-next-line react-hooks/exhaustive-deps
	[],
	)

	useEffect(() => {
		if (!existing?.hasReceipt || existing.receiptData) return
		let active = true
		void api<{ transaction: Data }>(`/api/transactions/${existing.id}`)
			.then(async (result) => {
				if (!active) return
				setReceipt(result.transaction.receiptData || null)
				if (result.transaction.receiptData) {
					await f.store?.setCache(`receipt:${existing.id}`, result.transaction.receiptData)
				}
			})
			.catch(async () => {
				const cached = await f.store?.getCache<string>(`receipt:${existing.id}`)
				if (active && cached) setReceipt(cached)
			})
		return () => {
			active = false
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [existing?.id])

	if (params.id && !existing) {
		return (
			<Screen title={tr('Transaction', 'العملية')} onBack={f.goBack}>
				<StateMessage title={tr('Transaction not found', 'العملية غير موجودة')} />
			</Screen>
		)
	}

	const currentBank = f.find('BankAccount', values.bankAccountId || initial.bankAccountId)
	const currentType = values.type || initial.type
	const isReadOnly = Boolean(
		existing &&
		(!f.canWrite(existing.accountId) ||
			(existing.userId !== f.user?.id &&
				f.find('Account', existing.accountId)?.accessRole !== 'OWNER')),
	)

	const handlePick = async (source: 'camera' | 'library') => {
		setError(null)
		try {
			const image = await pickImage(source)
			if (image) {
				setReceipt(image)
				setReceiptChanged(true)
				setScan(null)
			}
		} catch (err) {
			setError(errorMessage(err))
		}
	}

	const handleScan = async () => {
		if (!receipt) return
		setIsScanning(true)
		setError(null)
		try {
			const result = await api('/api/ai/receipts/scan', {
				method: 'POST',
				json: {
					imageData: receipt,
					...(currentBank ? { accountId: currentBank.accountId } : {}),
					...(existing ? { excludeTransactionId: existing.id } : {}),
				},
			})
			setScan(result)
		} catch (err) {
			setError(errorMessage(err))
		} finally {
			setIsScanning(false)
		}
	}

	const applyScan = () => {
		if (!scan) return
		const next: Record<string, any> = { type: scan.direction || currentType }
		if (scan.totalAmount != null) next.amount = String(scan.totalAmount)
		if (scan.date) next.date = displayDate(scan.date)
		const note = [scan.merchant, scan.notes].filter(Boolean).join(' — ')
		if (note) next.note = note
		if (scan.category?.id) next.categoryId = scan.category.id
		if (scan.categoryItem?.id) next.categoryItemId = scan.categoryItem.id
		if (scan.bankAccount?.id) next.bankAccountId = scan.bankAccount.id
		setExternal(next)
		setScan(null)
	}

	const handleCategorize = async () => {
		setError(null)
		try {
			const note = String(values.note ?? initial.note ?? '').trim()
			if (!note) return setNeedsNote(true)
			setNeedsNote(false)
			const result = await api('/api/ai/categorize', {
				method: 'POST',
				json: {
					type: currentType === 'INCOME' ? 'INCOME' : 'EXPENSE',
					note: note.slice(0, 500),
				},
			})
			if (!result.categoryId) {
				throw new Error(tr('No category suggestion available', 'لا يوجد اقتراح لتصنيف'))
			}
			setSuggestion(result)
		} catch (err) {
			setError(errorMessage(err))
		}
	}

	const handleDelete = async () => {
		if (!existing) return
		const ok = await confirmAction(
			tr('Delete transaction?', 'حذف العملية؟'),
			tr('The account balance will be adjusted.', 'سيتم تعديل رصيد الحساب.'),
			tr('Delete', 'حذف'),
			tr('Cancel', 'إلغاء'),
		)
		if (!ok) return
		try {
			let savedReceipt = receipt
			if (existing.hasReceipt && !savedReceipt && !receiptChanged) {
				try {
					const result = await api<{ transaction: Data }>(
						`/api/transactions/${existing.id}`,
					)
					savedReceipt = result.transaction.receiptData || null
				} catch {
					savedReceipt = await f.store?.getCache<string>(
						`receipt:${existing.id}`,
					) || null
				}
				if (!savedReceipt) {
					throw new Error(tr(
						'Connect to load the receipt before deleting this transaction, so deletion can be undone.',
						'اتصل بالإنترنت لتحميل الإيصال قبل حذف هذه العملية حتى يمكن التراجع عن الحذف.',
					))
				}
			}
			await f.mutate('Transaction', 'delete', existing.id)
			if (
				f.user &&
				existing.bankAccountId &&
				!existing.debtId &&
				!existing.listItemId &&
				['EXPENSE', 'INCOME'].includes(existing.type)
			) {
				const data: Record<string, any> = {}
				for (const key of [
					'bankAccountId', 'categoryId', 'categoryItemId', 'contactId',
					'type', 'amount', 'date', 'note',
				]) {
					if (existing[key] !== null && existing[key] !== undefined) {
						data[key] = existing[key]
					}
				}
				if (savedReceipt) data.receiptData = savedReceipt
				rememberDeletedTransaction(f.user.id, data)
			}
			f.goBack()
		} catch (err) {
			setError(errorMessage(err))
		}
	}

	if (banks.length === 0 && !existing) {
		return (
			<Screen title={tr('Add transaction', 'إضافة عملية')} onBack={f.goBack}>
				<StateMessage
					title={tr('Add a bank account first', 'أضف حسابًا بنكيًا أولًا')}
					actionLabel={tr('Go to wallets', 'الذهاب إلى المحافظ')}
					onAction={() => f.navigate('accounts')}
				/>
			</Screen>
		)
	}

	if (isReadOnly && existing) {
		return (
			<Screen title={tr('Transaction', 'العملية')} onBack={f.goBack}>
				<TransactionRow transaction={existing} />
				{receipt ? <Image source={{ uri: receipt }} style={{ width: '100%', height: 300 }} resizeMode="contain" /> : null}
				<AppText isMuted>{tr('Only the transaction author can edit this transaction.', 'يمكن لمنشئ العملية فقط تعديلها.')}</AppText>
				{f.canWrite(existing.accountId) ? (
					<Button label={tr('Delete', 'حذف')} variant="danger" onPress={handleDelete} />
				) : null}
			</Screen>
		)
	}

	const categoryOptions = tree.options(f.name, currentType)
	const recentIds = new Set(latest.filter(tx => tx.type === currentType && tx.bankAccountId === currentBank?.id)
		.map(tx => tx.categoryId).filter(Boolean))
	const byCategory = new Map(categoryOptions.map(option => [option.value, option]))
	const quick = [...new Set([...recentIds, ...byCategory.keys()])]
		.flatMap(id => byCategory.get(id) || [])
	const currency = f.currency(currentBank?.accountId)
	let balanceHint: string | undefined
	if (currentBank) {
		try {
			const amount = parseAmount(String(values.amount ?? initial.amount ?? ''), currency)
			const original = existing?.bankAccountId === currentBank.id ? balanceDelta(existing.type, existing.amount) : 0
			const projected = addMoney(addMoney(currentBank.balance, -original, currency), balanceDelta(currentType, amount), currency)
			balanceHint = tr('Balance after saving', 'الرصيد بعد الحفظ') + ' · ' + formatMoney(projected, currency, locale)
		} catch {
			// The field validates partial amounts on submit.
		}
	}
	const fields: FormField[] = [
		{
			key: 'type', segmented: true,
			label: tr('Type', 'النوع'),
			type: 'select',
			required: true,
			options: ['EXPENSE', 'INCOME', 'DEBT_PAY', 'DEBT_RECEIVE'].map(
				(value) => ({ value, label: labelFor(value, locale) }),
			),
		},
		{ key: 'amount', label: tr('Amount', 'المبلغ'), type: 'money', required: true, hint: balanceHint },
		{
			key: 'bankAccountId',
			label: tr('Bank account', 'الحساب البنكي'),
			type: 'select',
			required: true,
			options: banks.map((b) => ({
				value: b.id,
				label: `${b.name} — ${f.name(f.find('Account', b.accountId))}`,
				badge: { icon: b.icon || 'card', color: b.color || '#08775D' },
			})),
		},
		{ key: 'date', label: tr('Date', 'التاريخ'), type: 'date', required: true, quickDate: true },
		{
			key: 'categoryId',
			label: tr('Category', 'التصنيف'),
			type: 'select',
			options: categoryOptions, quick,
		},
		{
			key: 'categoryItemId',
			omitWhenEmpty: true,
			label: tr('Category item', 'عنصر التصنيف'),
			type: 'select',
			options: f.records.CategoryItem
				.filter((c) => c.categoryId === (values.categoryId ?? initial.categoryId))
				.map((c) => ({ value: c.id, label: f.name(c),
					badge: tree.style(tree.byId.get(c.categoryId), c) })),
		},
		{
			key: 'contactId', detail: true,
			label: tr('Contact', 'جهة الاتصال'),
			type: 'select',
			options: f.records.Contact.map((c) => ({ value: c.id, label: c.name })),
		},
		{
			key: 'note', label: tr('Note', 'ملاحظة'), type: 'multiline',
			error: needsNote && !String(values.note ?? initial.note ?? '').trim()
				? tr('Enter a note first', 'أدخل ملاحظة أولًا') : undefined,
		},
		{
			key: 'repeatFrequency', detail: true,
			label: tr('Repeat automatically', 'تكرار تلقائي'),
			type: 'select',
			hidden: (v) =>
				Boolean(existing) || !['EXPENSE', 'INCOME'].includes(v.type),
			options: ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].map((value) => ({
				value,
				label: labelFor(value, locale),
			})),
		},
	]

	const handleRepeat = (source: Data) => {
		f.navigate('transaction', {
			type: source.type,
			bankAccountId: source.bankAccountId,
			amount: source.amount,
			note: source.note,
			categoryId: source.categoryId,
			categoryItemId: source.categoryItemId,
			contactId: source.contactId,
			copyOf: source.id,
		})
	}

	const suggestions: Data[] = []
	if (!existing && ['EXPENSE', 'INCOME'].includes(currentType)) {
		const allowedBanks = new Set(banks.map(bank => bank.id))
		const seen = new Set<string>()
		for (const tx of latest) {
			if (tx.type !== currentType || !allowedBanks.has(tx.bankAccountId)) continue
			const key = JSON.stringify([tx.bankAccountId, tx.categoryId, tx.amount, tx.note])
			if (seen.has(key)) continue
			seen.add(key)
			suggestions.push(tx)
			if (suggestions.length === 4) break
		}
	}

	const applySuggestion = (source: Data) => {
		const next = {
			type: source.type,
			bankAccountId: source.bankAccountId,
			amount: String(source.amount),
			note: source.note || '',
			categoryId: source.categoryId || '',
			categoryItemId: source.categoryItemId || '',
			contactId: source.contactId || '',
		}
		setExternal(next)
	}

	return (
		<Screen
			title={existing ? tr('Edit transaction', 'تعديل العملية') : tr('Add transaction', 'إضافة عملية')}
			onBack={f.goBack}
		>
			{existing ? <SyncBadge record={existing} /> : null}
			<Form
				afterActions={<>
					<Pressable accessibilityRole="button" accessibilityState={{ expanded: attachmentsOpen }}
						onPress={() => setAttachmentsOpen(!attachmentsOpen)}
						style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 8 }}>
						<Ionicons name="receipt-outline" color={colors.primary} size={20} />
						<AppText style={{ flex: 1, color: colors.primaryInk }}>{receipt ? tr('Receipt attached', 'الإيصال مرفق') : tr('Attach or scan a receipt', 'إرفاق إيصال أو مسحه')}</AppText>
						<Ionicons name={attachmentsOpen ? 'chevron-up' : 'chevron-down'} color={colors.muted} size={18} />
					</Pressable>
					{attachmentsOpen && (
						<Card>
							<AppText variant="heading">{tr('Receipt', 'الإيصال')}</AppText>
							{receipt ? (
								<Image
									source={{ uri: receipt }}
									style={{ width: '100%', height: 220 }}
									resizeMode="contain"
									accessibilityLabel={tr('Receipt image', 'صورة الإيصال')}
								/>
							) : null}
							<Row>
								<Button label={tr('Camera', 'الكاميرا')} variant="secondary" onPress={() => void handlePick('camera')} />
								<Button label={tr('Choose image', 'اختيار صورة')} variant="secondary" onPress={() => void handlePick('library')} />
								{receipt ? (
									<>
										<Button label={tr('Scan receipt', 'تحليل الإيصال')} onPress={handleScan} isLoading={isScanning} />
										<Button
											label={tr('Remove receipt', 'إزالة الإيصال')}
											variant="ghost"
											onPress={() => {
												setReceipt(null)
												setReceiptChanged(true)
												setScan(null)
											}}
										/>
									</>
								) : null}
							</Row>
							{scan ? (
								<View style={{ gap: 8 }}>
									<AppText>{tr('Review scanned receipt', 'راجع بيانات الإيصال')}</AppText>
									{scan.merchant ? <AppText>{scan.merchant}</AppText> : null}
									{scan.totalAmount != null ? (
										<AppText>{formatMoney(scan.totalAmount, scan.currency || f.currency(currentBank?.accountId), locale)}</AppText>
									) : null}
									{scan.date ? <AppText>{scan.date}</AppText> : null}
									{scan.duplicate ? (
										<AppText style={{ color: colors.danger }}>
											{tr('A similar transaction already exists.', 'توجد عملية مشابهة مسجلة مسبقًا.')}
										</AppText>
									) : null}
									<Button label={tr('Apply scanned details', 'تطبيق البيانات المستخرجة')} onPress={applyScan} />
								</View>
							) : null}
							{error ? <AppText accessibilityRole="alert" style={{ color: colors.danger }}>{error}</AppText> : null}
						</Card>
					)}
					{!attachmentsOpen && error && <AppText accessibilityRole="alert" style={{ color: colors.danger }}>{error}</AppText>}

					{suggestions.length > 0 ? (
						<View style={{ gap: 8 }}>
							<AppText variant="caption" isMuted>
								{tr('Use a recent transaction', 'استخدام عملية سابقة')}
							</AppText>
							<Row>
								{suggestions.map((source) => (
									<Button
										key={source.id}
										variant="ghost"
										label={`${source.note || f.name(f.find('Category', source.categoryId)) || labelFor(source.type, locale)} · ${formatMoney(source.amount, f.currency(source.accountId), locale)}`}
										onPress={() => applySuggestion(source)}
									/>
								))}
							</Row>
						</View>
					) : null}
					{!existing ? (
						<Row>
							<Button
								label={tr('Manage categories', 'إدارة التصنيفات')}
								variant="ghost"
								onPress={() => f.navigate('categories')}
							/>
						</Row>
					) : null}
					{f.user?.aiFeaturesEnabled !== false ? (
						<>
							<Button label={tr('Suggest category', 'اقتراح تصنيف')} variant="ghost" onPress={handleCategorize} />
							{suggestion ? (
								<Button
									variant="secondary"
									label={`${tr('Use', 'استخدام')}: ${f.name(f.find('Category', suggestion.categoryId))}`}
									onPress={() => {
										const next = {
											categoryId: suggestion.categoryId,
											categoryItemId: suggestion.categoryItemId || '',
										}
										setExternal(next)
										setSuggestion(null)
									}}
								/>
							) : null}
						</>
					) : null}
				</>}
				fields={fields}
				submitLabel={existing ? tr('Save changes', 'حفظ التعديلات') : currentType === 'EXPENSE' ? tr('Save expense', 'حفظ المصروف') : currentType === 'INCOME' ? tr('Save income', 'حفظ الدخل') : tr('Save', 'حفظ')}
				initial={initial}
				externalValues={external}
				clearOnChange={transactionResets}
				onValuesChange={setValues}
				currency={(v) => f.currency(f.find('BankAccount', v.bankAccountId)?.accountId)}
				onCancel={f.goBack}
				secondarySubmitLabel={
					existing ? undefined : tr('Save and add another', 'حفظ وإضافة عملية أخرى')
				}
				onSubmit={async (output, changed, isSecondary) => {
					if (!banks.some(bank => bank.id === output.bankAccountId)) {
						throw new FieldError('bankAccountId', tr('Choose an available account', 'اختر حسابًا متاحًا'))
					}
					const item = f.find('CategoryItem', output.categoryItemId)
					if (item && item.categoryId !== output.categoryId) {
						throw new FieldError('categoryItemId', tr('The selected item does not belong to this category', 'العنصر المحدد لا يتبع هذا التصنيف'))
					}
					if (existing) {
						const changes = { ...changed }
						if (receiptChanged) changes.receiptData = receipt
						if (Object.keys(changes).length) {
							await f.mutate('Transaction', 'update', existing.id, changes)
						}
					} else {
						const { repeatFrequency, ...fieldsToSave } = output
						const data: Record<string, any> = Object.fromEntries(
							Object.entries(fieldsToSave).filter(([, value]) => value !== null),
						)
						if (receipt) data.receiptData = receipt
						if (!data.note && item) data.note = f.name(item)
						const bank = f.find('BankAccount', data.bankAccountId)
						if (repeatFrequency && bank) {
							const next = nextRun(data.date, repeatFrequency)
							data.recurringRuleId = await f.mutate(
								'RecurringRule',
								'create',
								null,
								{
									accountId: bank.accountId,
									categoryId: data.categoryId || null,
									contactId: data.contactId || null,
									type: data.type,
									amount: data.amount,
									note: data.note || null,
									frequency: repeatFrequency,
									nextRunAt: next.toISOString(),
									isActive: true,
								},
							)
						}
						await f.mutate('Transaction', 'create', null, data)
					}
					if (isSecondary && !existing) {
						setReceipt(null)
						setReceiptChanged(false)
						setScan(null)
						setSuggestion(null)
						setExternal(undefined)
						setValues((current) => ({
							...current,
							amount: '',
							note: '',
							repeatFrequency: '',
						}))
						return
					}
					f.goBack()
				}}
			/>
			{existing && ['EXPENSE', 'INCOME'].includes(existing.type) ? (
				<Button
					label={tr('Repeat transaction', 'تكرار العملية')}
					variant="secondary"
					onPress={() => handleRepeat(existing)}
				/>
			) : null}
			{existing ? <Button label={tr('Delete transaction', 'حذف العملية')} variant="danger" onPress={handleDelete} /> : null}
		</Screen>
	)
}

/** Creates, edits, and deletes both sides of a transfer together. */
export function TransferScreen () {
	const f = useFinance()
	const tr = useText()
	const existing = f.find('Transfer', f.route.params?.id)
	const { locale } = useI18n()
	const [error, setError] = useState<string | null>(null)
	const [preview, setPreview] = useState<Record<string, any> | null>(null)
	const banks = f.records.BankAccount.filter(
		(b) => !b.isArchived && f.canWrite(b.accountId),
	)
	if (f.route.params?.id && !existing) {
		return (
			<Screen title={tr('Transfer', 'تحويل')} onBack={f.goBack}>
				<StateMessage title={tr('Transfer not found', 'التحويل غير موجود')} />
			</Screen>
		)
	}
	const eligible = banks.filter(bank => banks.some(other =>
		other.id !== bank.id && other.accountId === bank.accountId,
	))
	const options = eligible.map((b) => ({
		value: b.id,
		label: `${b.name} — ${f.name(f.find('Account', b.accountId))}`,
	}))
	const first = eligible.find(b => b.accountId === f.walletId) || (!f.walletId ? eligible[0] : undefined)
	const sourceId = preview?.fromBankAccountId ?? existing?.fromBankAccountId ?? first?.id
	const source = eligible.find(b => b.id === sourceId)
	const destinations = options.filter(option =>
		option.value !== sourceId && f.find('BankAccount', option.value)?.accountId === source?.accountId,
	)

	const handleDelete = async () => {
		if (!existing) return
		const ok = await confirmAction(
			tr('Delete transfer?', 'حذف التحويل؟'),
			tr('Both account balances will be restored.', 'سيتم استعادة رصيد الحسابين.'),
			tr('Delete', 'حذف'),
			tr('Cancel', 'إلغاء'),
		)
		if (!ok) return
		try {
			await f.mutate('Transfer', 'delete', existing.id)
			f.goBack()
		} catch (err) {
			setError(errorMessage(err))
		}
	}

	return (
		<Screen title={existing ? tr('Edit transfer', 'تعديل التحويل') : tr('Transfer', 'تحويل')} onBack={f.goBack}>
			{eligible.length === 0 ? (
				<StateMessage title={tr('Add two active accounts in the same wallet to transfer money', 'أضف حسابين نشطين داخل نفس المحفظة لإجراء تحويل')} />
			) : (
				<Form
					fields={[
						{ key: 'fromBankAccountId', label: tr('From', 'من'), type: 'select', required: true, options },
						{ key: 'toBankAccountId', label: tr('To', 'إلى'), type: 'select', required: true, options: destinations },
						{ key: 'amount', label: tr('Amount', 'المبلغ'), type: 'money', required: true },
						{ key: 'date', label: tr('Date', 'التاريخ'), type: 'date', required: true },
						{ key: 'note', label: tr('Note', 'ملاحظة'), type: 'multiline' },
					]}
					initial={existing || {
						fromBankAccountId: first?.id || '',
						toBankAccountId: banks.find((b) => b.id !== first?.id && b.accountId === first?.accountId)?.id || '',
						date: today(),
					}}
					currency={(v) => f.currency(f.find('BankAccount', v.fromBankAccountId)?.accountId)}
					onCancel={f.goBack}
					onValuesChange={setPreview}
					clearOnChange={transferResets}
					submitLabel={existing ? tr('Save changes', 'حفظ التعديلات') : tr('Confirm transfer', 'تأكيد التحويل')}
					onSubmit={async (values, changed) => {
						const from = f.find('BankAccount', values.fromBankAccountId)
						const to = f.find('BankAccount', values.toBankAccountId)
						if (!from || !to || from.id === to.id || !eligible.includes(from) || !eligible.includes(to)) {
							throw new FieldError('toBankAccountId', tr('Choose two different accounts', 'اختر حسابين مختلفين'))
						}
						if (from.accountId !== to.accountId) {
							throw new FieldError('toBankAccountId', tr('Both accounts must belong to the same wallet', 'يجب أن يتبع الحسابان المحفظة نفسها'))
						}
						if (existing) {
							if (Object.keys(changed).length) {
								await f.mutate('Transfer', 'update', existing.id, changed)
							}
						} else {
							await f.mutate('Transfer', 'create', null, {
								...values,
								note: values.note || '',
							})
						}
						f.goBack()
					}}
				>
					{preview ? (
						<TransferPreview
							values={preview}
							existing={existing}
							locale={locale}
						/>
					) : null}
				</Form>
			)}
			{existing ? <Button label={tr('Delete transfer', 'حذف التحويل')} variant="danger" onPress={handleDelete} /> : null}
			{error ? <AppText accessibilityRole="alert">{error}</AppText> : null}
		</Screen>
	)
}

interface TransferPreviewProps {
	values: Record<string, any>
	existing?: Data
	locale: string
}

function TransferPreview ({ values, existing, locale }: TransferPreviewProps) {
	const f = useFinance()
	const tr = useText()
	const from = f.find('BankAccount', values.fromBankAccountId)
	const to = f.find('BankAccount', values.toBankAccountId)
	if (!from || !to || from.id === to.id || from.accountId !== to.accountId) {
		return null
	}
	const currency = f.currency(from.accountId)
	let amount: number
	try {
		amount = parseAmount(String(values.amount || ''), currency)
	} catch {
		return null
	}
	const balances = new Map<string, number>()
	for (const bank of f.records.BankAccount) balances.set(bank.id, bank.balance)
	const adjust = (id: string, delta: number) => {
		balances.set(id, addMoney(balances.get(id) || 0, delta, currency))
	}
	if (existing) {
		adjust(existing.fromBankAccountId, Number(existing.amount))
		adjust(existing.toBankAccountId, -Number(existing.amount))
	}
	adjust(from.id, -amount)
	adjust(to.id, amount)
	return (
		<Card>
			<AppText variant="heading">
				{tr('Balances after transfer', 'الأرصدة بعد التحويل')}
			</AppText>
			{[from, to].map((bank) => (
				<AppText key={bank.id}>
					{bank.name}: {formatMoney(balances.get(bank.id) || 0, currency, locale as 'ar' | 'en')}
				</AppText>
			))}
		</Card>
	)
}
