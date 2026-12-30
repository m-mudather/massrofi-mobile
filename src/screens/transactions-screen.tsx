import Ionicons from '@expo/vector-icons/Ionicons'
import { useEffect, useMemo, useState } from 'react'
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

/** Displays one transaction and opens its details. */
export function TransactionRow ({ transaction, hidden = false }: { transaction: Data; hidden?: boolean }) {
	const f = useFinance()
	const { locale } = useI18n()
	const { colors } = useAppTheme()
	const delta = balanceDelta(transaction.type, transaction.amount)
	const category = f.find('Category', transaction.categoryId)
	const title = transaction.note || f.name(category) || labelFor(transaction.type, locale)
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
				<View style={{ padding: 10, borderRadius: 22, backgroundColor: (delta >= 0 ? colors.income : colors.expense) + '16' }}>
					<Ionicons name={transaction.transferGroupId ? 'swap-horizontal' : delta >= 0 ? 'arrow-down' : 'arrow-up'} size={20} color={delta >= 0 ? colors.income : colors.expense} />
				</View>
				<View style={{ flex: 1, gap: 3 }}>
					<View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
						<AppText style={{ flex: 1, minWidth: 92 }}>{title}</AppText>
						<AppText style={{ flexShrink: 1, color: delta >= 0 ? colors.income : colors.expense }}>
							{hidden ? '••••' : formatMoney(delta, f.currency(transaction.accountId), locale)}
						</AppText>
					</View>
					<AppText variant="caption" isMuted>
						{[
							displayDate(transaction.date),
							f.name(f.find('BankAccount', transaction.bankAccountId)),
							f.name(category),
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
			if (category && tx.categoryId !== category) return false
			const date = displayDate(tx.date)
			if (from && date < from) return false
			if (to && date > to) return false
			if (minimum !== null && tx.amount * 1000 < minimum) return false
			if (maximum !== null && tx.amount * 1000 > maximum) return false
			if (text) {
				const haystack = [
					tx.note,
					f.name(f.find('Category', tx.categoryId)),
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
			<Field label={tr('Search', 'بحث')} value={search} onChangeText={setSearch} />
			<Button
				label={showFilters ? tr('Hide filters', 'إخفاء عوامل التصفية') : tr('Filters', 'عوامل التصفية')}
				variant="ghost"
				onPress={() => setShowFilters(!showFilters)}
			/>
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
						options={f.records.Category.map((c) => ({ value: c.id, label: f.name(c) }))}
					/>
					<Field label={tr('From date', 'من تاريخ')} placeholder="YYYY-MM-DD" value={from} onChangeText={setFrom} isLtr />
					<Field label={tr('To date', 'إلى تاريخ')} placeholder="YYYY-MM-DD" value={to} onChangeText={setTo} isLtr />
					<Field label={tr('Minimum amount', 'الحد الأدنى للمبلغ')} value={min} onChangeText={setMin} keyboardType="decimal-pad" isLtr />
					<Field label={tr('Maximum amount', 'الحد الأقصى للمبلغ')} value={max} onChangeText={setMax} keyboardType="decimal-pad" isLtr />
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
			) : filtered.slice(0, limit).map((tx) => (
				<TransactionRow key={tx.id} transaction={tx} />
			))}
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
	const [receiptChanged, setReceiptChanged] = useState(false)
	const [scan, setScan] = useState<any>(null)
	const [external, setExternal] = useState<Record<string, any> | undefined>()
	const [values, setValues] = useState<Record<string, any>>({})
	const [error, setError] = useState<string | null>(null)
	const [isScanning, setIsScanning] = useState(false)
	const [suggestion, setSuggestion] = useState<any>(null)

	const banks = f.records.BankAccount.filter(
		(b) =>
			(!b.isArchived || b.id === existing?.bankAccountId) &&
			f.canWrite(b.accountId),
	)
	const latest = [...f.records.Transaction].sort(
		(a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
	)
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
		setValues((current) => ({ ...current, ...next }))
		setScan(null)
	}

	const handleCategorize = async () => {
		setError(null)
		try {
			const note = String(values.note ?? initial.note ?? '').trim()
			if (!note) throw new Error(tr('Enter a note first', 'أدخل ملاحظة أولًا'))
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

	const fields: FormField[] = [
		{
			key: 'type',
			label: tr('Type', 'النوع'),
			type: 'select',
			required: true,
			options: ['EXPENSE', 'INCOME', 'DEBT_PAY', 'DEBT_RECEIVE'].map(
				(value) => ({ value, label: labelFor(value, locale) }),
			),
		},
		{ key: 'amount', label: tr('Amount', 'المبلغ'), type: 'money', required: true },
		{
			key: 'bankAccountId',
			label: tr('Bank account', 'الحساب البنكي'),
			type: 'select',
			required: true,
			options: banks.map((b) => ({
				value: b.id,
				label: `${b.name} — ${f.name(f.find('Account', b.accountId))}`,
			})),
		},
		{ key: 'date', label: tr('Date', 'التاريخ'), type: 'date', required: true },
		{
			key: 'categoryId',
			label: tr('Category', 'التصنيف'),
			type: 'select',
			options: f.records.Category
				.filter((c) => c.type === currentType)
				.map((c) => ({ value: c.id, label: f.name(c) })),
		},
		{
			key: 'categoryItemId',
			label: tr('Category item', 'عنصر التصنيف'),
			type: 'select',
			options: f.records.CategoryItem
				.filter((c) => c.categoryId === (values.categoryId ?? initial.categoryId))
				.map((c) => ({ value: c.id, label: f.name(c) })),
		},
		{
			key: 'contactId',
			label: tr('Contact', 'جهة الاتصال'),
			type: 'select',
			options: f.records.Contact.map((c) => ({ value: c.id, label: c.name })),
		},
		{ key: 'note', label: tr('Note', 'ملاحظة'), type: 'multiline' },
		{
			key: 'repeatFrequency',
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

	const suggestions = existing
		? []
		: latest
			.filter(
				(tx, index, list) =>
					tx.type === currentType &&
					['EXPENSE', 'INCOME'].includes(tx.type) &&
					banks.some((b) => b.id === tx.bankAccountId) &&
					list.findIndex(
						(other) =>
							other.type === tx.type &&
							other.bankAccountId === tx.bankAccountId &&
							other.categoryId === tx.categoryId &&
							other.amount === tx.amount &&
							other.note === tx.note,
					) === index,
			)
			.slice(0, 4)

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
		setValues((current) => ({ ...current, ...next }))
	}

	return (
		<Screen
			title={existing ? tr('Edit transaction', 'تعديل العملية') : tr('Add transaction', 'إضافة عملية')}
			onBack={f.goBack}
		>
			{existing ? <SyncBadge record={existing} /> : null}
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
			<Form
				fields={fields}
				initial={initial}
				externalValues={external}
				onValuesChange={setValues}
				currency={(v) => f.currency(f.find('BankAccount', v.bankAccountId)?.accountId)}
				onCancel={f.goBack}
				secondarySubmitLabel={
					existing ? undefined : tr('Save and add another', 'حفظ وإضافة عملية أخرى')
				}
				onSubmit={async (output, changed, isSecondary) => {
					const item = f.find('CategoryItem', output.categoryItemId)
					if (item && item.categoryId !== output.categoryId) {
						throw new Error(tr('The selected item does not belong to this category', 'العنصر المحدد لا يتبع هذا التصنيف'))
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
							const next = new Date(data.date)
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
							} while (next.getTime() <= Date.now())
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
			>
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
									setValues((current) => ({ ...current, ...next }))
									setSuggestion(null)
								}}
							/>
						) : null}
					</>
				) : null}
			</Form>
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
	const options = banks.map((b) => ({
		value: b.id,
		label: `${b.name} — ${f.name(f.find('Account', b.accountId))}`,
	}))
	const first = banks.find((b) => !f.walletId || b.accountId === f.walletId)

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
			{banks.length < 2 ? (
				<StateMessage title={tr('Add at least two bank accounts to transfer money', 'أضف حسابين بنكيين على الأقل لإجراء تحويل')} />
			) : (
				<Form
					fields={[
						{ key: 'fromBankAccountId', label: tr('From', 'من'), type: 'select', required: true, options },
						{ key: 'toBankAccountId', label: tr('To', 'إلى'), type: 'select', required: true, options },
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
					onSubmit={async (values, changed) => {
						const from = f.find('BankAccount', values.fromBankAccountId)
						const to = f.find('BankAccount', values.toBankAccountId)
						if (!from || !to || from.id === to.id) {
							throw new Error(tr('Choose two different accounts', 'اختر حسابين مختلفين'))
						}
						if (from.accountId !== to.accountId) {
							throw new Error(tr('Both accounts must belong to the same wallet', 'يجب أن يتبع الحسابان المحفظة نفسها'))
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
