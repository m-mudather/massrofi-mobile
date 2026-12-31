import { FieldError } from '../lib/field-errors'
import { categoryTree } from '../lib/category-style'
import { WalletBadge, walletDefaults } from '../ui/wallet-appearance'
import { Fragment, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import {
	budgetProgress,
	CURRENCIES,
	debtSchedule,
	labelFor,
} from '../lib/finance'
import { addMoney, formatMoney } from '../lib/money'
import type { Data, Entity } from '../sync/types'
import {
	confirmAction,
	displayDate,
	errorMessage,
	Form,
	Row,
	SyncBadge,
	today,
	useFinance,
	type FormField,
} from '../ui/forms'
import {
	AppText,
	Button,
	Card,
	Screen,
	StateMessage,
} from '../ui/primitives'
import { useAppTheme } from '../ui/theme-context'

const categoryResets = { type: ['parentId'] }

export type ManagedEntity =
	| 'Account'
	| 'BankAccount'
	| 'Category'
	| 'CategoryItem'
	| 'Contact'
	| 'Debt'
	| 'Budget'
	| 'SavingsGoal'
	| 'RecurringRule'
	| 'ShoppingList'
	| 'ListItem'

/** Manages offline financial records other than individual transactions. */
export function EntitiesScreen ({ entity }: { entity: ManagedEntity }) {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const { colors } = useAppTheme()
	const params = f.route.params || {}
	const [editing, setEditing] = useState<Data | 'new' | null>(
		params.create ? 'new' : null,
	)
	const [newParent, setNewParent] = useState<Data | null>(null)
	const [action, setAction] = useState<Data | null>(null)
	const [schedule, setSchedule] = useState<string | null>(null)
	const [showArchived, setShowArchived] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const titles: Record<ManagedEntity, string> = {
		Account: tr('Wallets', 'المحافظ'),
		BankAccount: tr('Bank accounts', 'الحسابات البنكية'),
		Category: tr('Categories', 'التصنيفات'),
		CategoryItem: tr('Category items', 'عناصر التصنيف'),
		Contact: tr('Contacts', 'جهات الاتصال'),
		Debt: tr('Debts', 'الديون'),
		Budget: tr('Budgets', 'الميزانيات'),
		SavingsGoal: tr('Savings goals', 'أهداف الادخار'),
		RecurringRule: tr('Recurring transactions', 'العمليات المتكررة'),
		ShoppingList: tr('Shopping lists', 'قوائم التسوق'),
		ListItem: tr('Shopping list', 'قائمة التسوق'),
	}
	const isNew = editing === 'new'
	const current = editing && editing !== 'new' ? editing : null
	const options = (values: string[]) =>
		values.map((value) => ({ value, label: labelFor(value, locale) }))
	const recordOptions = (items: Data[]) =>
		items.map((item) => ({ value: item.id, label: f.name(item) }))
	const writableWallets = f.records.Account.filter(
		(a) => !a.isArchived && f.canWrite(a.id),
	)
	const walletField: FormField = {
		key: 'accountId',
		label: tr('Wallet', 'المحفظة'),
		type: 'select',
		required: entity !== 'ShoppingList',
		options: recordOptions(writableWallets),
	}
	const appearance: FormField[] = [
		{ key: 'icon', label: tr('Icon', 'الأيقونة') },
		{
			key: 'color',
			label: tr('Color', 'اللون'),
			hint: '#0a7a5c',
		},
	]
	const note: FormField = {
		key: 'note',
		label: tr('Note', 'ملاحظة'),
		type: 'multiline',
	}
	const nameField: FormField = {
		key: 'name',
		label: entity === 'Account' ? tr('Wallet name', 'اسم المحفظة') : tr('Name', 'الاسم'),
		required: true,
	}
	const categories = f.records.Category
	const tree = categoryTree(categories)
	const categoryField: FormField = {
		key: 'categoryId',
		label: tr('Category', 'التصنيف'),
		type: 'select',
		options: tree.options(f.name),
	}
	const contactField: FormField = {
		key: 'contactId',
		label: tr('Contact', 'جهة الاتصال'),
		type: 'select',
		options: recordOptions(f.records.Contact),
	}
	const frequency: FormField = {
		key: 'frequency',
		label: tr('Frequency', 'التكرار'),
		type: 'select',
		required: true,
		options: options(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']),
	}

	let fields: FormField[] = []
	switch (entity) {
		case 'Account':
			fields = [
				nameField,
				...(isNew ? [{
					key: 'currency',
					label: tr('Currency', 'العملة'),
					type: 'select' as const,
					required: true,
					options: CURRENCIES.map((c) => ({ value: c, label: c })),
				}] : [{
					key: 'isArchived',
					label: tr('Archived', 'مؤرشف'),
					type: 'boolean' as const,
				}]),
				...appearance,
			]
			break
		case 'BankAccount':
			fields = [
				...(isNew ? [walletField] : []),
				nameField,
				{
					key: 'type',
					label: tr('Type', 'النوع'),
					type: 'select',
					required: true,
					options: options(['CASH', 'CHECKING', 'SAVINGS', 'CREDIT', 'INVESTMENT', 'PREPAID']),
				},
				...(isNew ? [{
					key: 'initialBalance',
					label: tr('Opening balance', 'الرصيد الافتتاحي'),
					type: 'money' as const,
					allowZero: true,
					allowNegative: true,
				}] : [{
					key: 'isArchived',
					label: tr('Archived', 'مؤرشف'),
					type: 'boolean' as const,
				}]),
				...appearance,
			]
			break
		case 'Category':
			fields = [
				{ key: 'nameAr', label: tr('Arabic name', 'الاسم بالعربية'), required: true },
				{ key: 'nameEn', label: tr('English name', 'الاسم بالإنجليزية'), required: true },
				...(isNew ? [
					{
						key: 'type',
						label: tr('Type', 'النوع'),
						type: 'select' as const,
						required: true,
						options: options(['EXPENSE', 'INCOME', 'DEBT_PAY', 'DEBT_RECEIVE']),
					},
					{
						key: 'parentId',
						label: tr('Parent category', 'التصنيف الرئيسي'),
						type: 'select' as const,
						options: tree.options(f.name),
					},
				] : []),
				...appearance,
			]
			break
		case 'CategoryItem':
			fields = [
				...(isNew ? [{ ...categoryField, required: true }] : []),
				{ key: 'nameAr', label: tr('Arabic name', 'الاسم بالعربية'), required: true },
				{ key: 'nameEn', label: tr('English name', 'الاسم بالإنجليزية') },
				...appearance,
			]
			break
		case 'Contact':
			fields = [
				nameField,
				{ key: 'phone', label: tr('Phone', 'الهاتف') },
				note,
			]
			break
		case 'Debt':
			fields = [
				...(isNew ? [
					walletField,
					contactField,
					{
						key: 'direction',
						label: tr('Direction', 'اتجاه الدين'),
						type: 'select' as const,
						required: true,
						options: options(['I_OWE', 'OWED_TO_ME']),
					},
					{
						key: 'principal',
						label: tr('Principal', 'أصل الدين'),
						type: 'money' as const,
						required: true,
					},
					{
						key: 'startDate',
						label: tr('Start date', 'تاريخ البدء'),
						type: 'date' as const,
						required: true,
					},
					{
						key: 'recordInitial',
						label: tr('Record initial cash movement', 'تسجيل الحركة المالية الأولية'),
						type: 'boolean' as const,
					},
				] : []),
				{ key: 'title', label: tr('Title', 'العنوان'), required: true },
				{ key: 'endDate', label: tr('Due date', 'تاريخ الاستحقاق'), type: 'date' },
				{ key: 'installmentCount', integer: true, label: tr('Number of installments', 'عدد الأقساط'), type: 'number' },
				{ key: 'installmentAmount', label: tr('Installment amount', 'مبلغ القسط'), type: 'money' },
				frequency,
				note,
			]
			break
		case 'Budget':
			fields = [
				...(isNew ? [walletField] : []),
				nameField,
				{ key: 'amount', label: tr('Amount', 'المبلغ'), type: 'money', required: true },
				{
					key: 'period',
					label: tr('Period', 'الفترة'),
					type: 'select',
					required: true,
					options: options(['WEEKLY', 'MONTHLY', 'YEARLY']),
				},
				{
					key: 'categoryIds',
					label: tr('Categories', 'التصنيفات'),
					type: 'multi',
					options: recordOptions(categories.filter((c) => c.type === 'EXPENSE')),
				},
				{
					key: 'categoryItemIds',
					label: tr('Category items', 'عناصر التصنيف'),
					type: 'multi',
					options: recordOptions(f.records.CategoryItem),
				},
				...(isNew ? [{
					key: 'startDate',
					label: tr('Start date', 'تاريخ البدء'),
					type: 'date' as const,
				}] : []),
				...appearance,
			]
			break
		case 'SavingsGoal':
			fields = [
				...(isNew ? [walletField] : []),
				nameField,
				{ key: 'targetAmount', label: tr('Target amount', 'المبلغ المستهدف'), type: 'money', required: true },
				{ key: 'currentAmount', label: tr('Saved amount', 'المبلغ المدخر'), type: 'money', allowZero: true },
				{ key: 'deadline', label: tr('Deadline', 'الموعد النهائي'), type: 'date' },
				...appearance,
			]
			break
		case 'RecurringRule':
			fields = [
				walletField,
				{
					key: 'type',
					label: tr('Type', 'النوع'),
					type: 'select',
					required: true,
					options: options(['EXPENSE', 'INCOME', 'DEBT_PAY', 'DEBT_RECEIVE']),
				},
				{ key: 'amount', label: tr('Amount', 'المبلغ'), type: 'money', required: true },
				categoryField,
				contactField,
				frequency,
				{ key: 'startDate', label: tr('Next / start date', 'تاريخ البدء أو التنفيذ التالي'), type: 'date', required: true },
				{ key: 'endDate', label: tr('End date', 'تاريخ الانتهاء'), type: 'date' },
				note,
				...(!isNew ? [{
					key: 'isActive',
					label: tr('Active', 'نشط'),
					type: 'boolean' as const,
				}] : []),
			]
			break
		case 'ShoppingList':
			fields = [nameField, walletField, note]
			break
		case 'ListItem':
			fields = [
				nameField,
				{ key: 'quantity', label: tr('Quantity', 'الكمية'), type: 'number', required: true },
				{ key: 'unitPrice', label: tr('Unit price', 'سعر الوحدة'), type: 'money', allowZero: true },
				categoryField,
				note,
			]
			break
	}

	const list = entity === 'ListItem' ? f.find('ShoppingList', params.id) : undefined
	const bankDetail = entity === 'BankAccount' && params.id
		? f.find('BankAccount', params.id)
		: undefined

	const defaultWallet =
		params.accountId ||
		f.walletId ||
		writableWallets[0]?.id ||
		''

	const initial: Record<string, any> = current
		? {
				...current,
				...(entity === 'RecurringRule' ? { startDate: current.nextRunAt } : {}),
			}
		: {
				...(entity === 'Account' || entity === 'BankAccount'
					? { ...walletDefaults, icon: entity === 'Account' ? walletDefaults.icon : 'card' } : {}),
				accountId: entity === 'ShoppingList' ? (f.walletId || '') : defaultWallet,
				currency: 'SAR',
				type: entity === 'BankAccount'
					? 'CHECKING'
					: entity === 'Category' || entity === 'RecurringRule'
						? 'EXPENSE'
						: undefined,
				period: 'MONTHLY',
				frequency: 'MONTHLY',
				direction: 'I_OWE',
				recordInitial: true,
				startDate: today(),
				quantity: 1,
				unitPrice: 0,
				currentAmount: 0,
				categoryId: params.categoryId || '',
				...(entity === 'Category' && newParent ? { parentId: newParent.id, type: newParent.type } : {}),
				isActive: true,
			}

	const currencyFor = (record?: Data | null): string => {
		if (entity === 'Account') return record?.currency || 'SAR'
		if (entity === 'ListItem') return f.currency(list?.accountId)
		return f.currency(record?.accountId || defaultWallet)
	}
	const money = (amount: number, record?: Data | null) =>
		formatMoney(amount, currencyFor(record), locale)

	const editable = (record: Data): boolean => {
		if (entity === 'Account') return record.accessRole === 'OWNER'
		if (['Category', 'CategoryItem', 'Contact'].includes(entity)) {
			return record.userId === f.user?.id
		}
		if (entity === 'ListItem') {
			return Boolean(list && list.userId === f.user?.id)
		}
		if (entity === 'ShoppingList') return record.userId === f.user?.id
		return f.canWrite(record.accountId)
	}

	const deletable = (record: Data): boolean => {
		if (entity === 'Debt' || entity === 'Contact') return false
		if (entity === 'BankAccount') {
			return f.find('Account', record.accountId)?.accessRole === 'OWNER'
		}
		return editable(record)
	}

	const handleDelete = async (record: Data) => {
		const confirmed = await confirmAction(
			tr('Delete record?', 'حذف السجل؟'),
			tr(
				'Deleting this record may also delete related records.',
				'قد يؤدي حذف هذا السجل إلى حذف السجلات المرتبطة به.',
			),
			tr('Delete', 'حذف'),
			tr('Cancel', 'إلغاء'),
		)
		if (!confirmed) return
		try {
			await f.mutate(entity, 'delete', record.id)
			if (params.id && (entity === 'BankAccount' || entity === 'Account')) {
				f.goBack()
			}
		} catch (err) {
			setError(errorMessage(err))
		}
	}

	const handleSave = async (
		values: Record<string, any>,
		changed: Record<string, any>,
	) => {
		if (entity === 'ListItem') {
			if (values.quantity !== undefined && values.quantity !== null && values.quantity <= 0) {
				throw new FieldError('quantity', tr('Quantity must be positive', 'يجب أن تكون الكمية أكبر من صفر'))
			}
		}
		if (entity === 'Debt' && values.installmentCount != null) {
			if (!Number.isInteger(values.installmentCount) || values.installmentCount <= 0) {
				throw new FieldError('installmentCount', tr('Installment count must be a positive integer', 'يجب أن يكون عدد الأقساط عددًا صحيحًا موجبًا'))
			}
		}
		if (isNew) {
			const data = Object.fromEntries(
				Object.entries(values).filter(([, value]) => value !== null && value !== ''),
			)
			if (entity === 'CategoryItem' && !data.color) data.color = null
			if (entity === 'ListItem') data.listId = params.id
			if (entity === 'CategoryItem' && !data.nameEn) data.nameEn = data.nameAr
			const id = await f.mutate(entity, 'create', null, data)
			setEditing(null)
			if (params.create) {
				f.goBack()
			}
			if (entity === 'Account' && params.onboarding) {
				f.navigate('bank-accounts', { create: true, accountId: id })
			}
		} else if (current) {
			if (Object.keys(changed).length) {
				await f.mutate(entity, 'update', current.id, changed)
			}
			setEditing(null)
		}
	}

	if (editing) {
		return (
			<Screen
				title={entity === 'Account' ? (isNew ? tr('New wallet', 'محفظة جديدة') : tr('Edit wallet', 'تعديل المحفظة')) : `${isNew ? tr('Add', 'إضافة') : tr('Edit', 'تعديل')} — ${titles[entity]}`}
				onBack={() => {
					setEditing(null)
					if (params.create) f.goBack()
				}}
			>
				<Form
					key={current?.id || 'new'}
					clearOnChange={entity === 'Category' ? categoryResets : undefined}
					categoryAppearance={entity === 'Category' || entity === 'CategoryItem' ? values => {
						const parent = tree.byId.get(entity === 'CategoryItem'
							? values.categoryId ?? current?.categoryId
							: values.parentId ?? current?.parentId)
						const type = values.type || current?.type || parent?.type || 'EXPENSE'
						return {
							...tree.style(parent || { id: '', type }, { ...values, id: '' }),
							type, hasParent: Boolean(parent), name: f.name({ ...values, id: '' }),
						}
					} : undefined}
					appearance={entity === 'Account' || entity === 'BankAccount' ? entity : undefined}
					fields={fields}
					initial={initial}
					currency={(values) => {
						if (entity === 'Account') return values.currency || current?.currency || 'SAR'
						if (entity === 'ListItem') return f.currency(list?.accountId)
						return f.currency(values.accountId || current?.accountId || defaultWallet)
					}}
					submitLabel={entity === 'Account' ? (isNew ? tr('Create wallet', 'إنشاء المحفظة') : tr('Save changes', 'حفظ التعديلات')) : undefined}
					onSubmit={handleSave}
					onCancel={() => {
						setEditing(null)
						if (params.create) f.goBack()
					}}
				/>
			</Screen>
		)
	}

	if (action) {
		const isDebt = entity === 'Debt'
		const accountId = isDebt ? action.accountId : list?.accountId
		const banks = f.records.BankAccount.filter(
			(b) =>
				!b.isArchived &&
				f.canWrite(b.accountId) &&
				(!accountId || b.accountId === accountId),
		)
		const actionFields: FormField[] = isDebt
			? [
					{ key: 'amount', label: tr('Payment amount', 'مبلغ الدفعة'), type: 'money', required: true },
					{ key: 'date', label: tr('Date', 'التاريخ'), type: 'date', required: true },
					note,
				]
			: [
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
					categoryField,
					{ key: 'date', label: tr('Date', 'التاريخ'), type: 'date', required: true },
				]
		if (entity === 'SavingsGoal') {
			actionFields.splice(0, actionFields.length, {
				key: 'amount',
				label: tr('Contribution', 'مبلغ المساهمة'),
				type: 'money',
				required: true,
			})
		}
		return (
			<Screen title={f.name(action)} onBack={() => setAction(null)}>
				<Form
					fields={actionFields}
					initial={{
						date: today(),
						bankAccountId: banks[0]?.id || '',
						categoryId: action.categoryId || '',
					}}
					currency={(values) => {
						if (entity === 'ListItem' && values.bankAccountId) {
							return f.currency(f.find('BankAccount', values.bankAccountId)?.accountId)
						}
						return currencyFor(action)
					}}
					onCancel={() => setAction(null)}
					onSubmit={async (values) => {
						if (isDebt && values.amount > addMoney(action.principal, -action.paid, currencyFor(action)) + 0.0001) {
							throw new FieldError('amount', tr('Payment exceeds remaining debt', 'الدفعة أكبر من المبلغ المتبقي من الدين'))
						}
						const data = Object.fromEntries(
							Object.entries(values).filter(([, value]) => value !== null),
						)
						await f.mutate(entity as Entity, 'action', action.id, {
							...data,
							action: isDebt ? 'pay' : entity === 'SavingsGoal' ? 'contribute' : 'purchase',
						})
						setAction(null)
					}}
				/>
			</Screen>
		)
	}

	let items = entity === 'Category' ? tree.sorted : f.records[entity]
	if (bankDetail) items = [bankDetail]
	else if (entity === 'BankAccount' && (params.accountId || f.walletId)) {
		items = items.filter((r) => r.accountId === (params.accountId || f.walletId))
	} else if (entity === 'ListItem') {
		items = items
			.filter((r) => r.listId === params.id)
			.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
	} else if (entity === 'CategoryItem' && params.categoryId) {
		items = items.filter((r) => r.categoryId === params.categoryId)
	} else if (
		f.walletId &&
		['Debt', 'Budget', 'SavingsGoal', 'RecurringRule', 'ShoppingList'].includes(entity)
	) {
		items = items.filter((r) => !r.accountId || r.accountId === f.walletId)
	}
	if (!showArchived && !bankDetail) items = items.filter((r) => !r.isArchived)

	const canCreate =
		entity === 'ListItem'
			? Boolean(list && list.userId === f.user?.id)
			: ['Account', 'Category', 'CategoryItem', 'Contact', 'ShoppingList'].includes(entity) ||
				writableWallets.length > 0

	return (
		<Screen
			title={bankDetail ? bankDetail.name : list ? list.name : titles[entity]}
			onBack={f.canGoBack ? f.goBack : undefined}
		>
			{error ? <AppText accessibilityRole="alert" style={{ color: colors.danger }}>{error}</AppText> : null}
			{canCreate && !bankDetail ? (
				<Button label={entity === 'Account' ? tr('New wallet', 'محفظة جديدة') : tr('Add', 'إضافة')} onPress={() => { setNewParent(null); setEditing('new') }} />
			) : null}
			{entity === 'Account' ? (
				<Row>
					<Button label={tr('Transfer', 'تحويل')} variant="secondary" onPress={() => f.navigate('transfer')} />
					<Button
						label={showArchived ? tr('Hide archived', 'إخفاء المؤرشف') : tr('Show archived', 'عرض المؤرشف')}
						variant="ghost"
						onPress={() => setShowArchived(!showArchived)}
					/>
				</Row>
			) : null}
			{entity === 'BankAccount' && !bankDetail ? (
				<Button
					label={showArchived ? tr('Hide archived', 'إخفاء المؤرشف') : tr('Show archived', 'عرض المؤرشف')}
					variant="ghost"
					onPress={() => setShowArchived(!showArchived)}
				/>
			) : null}
			{entity === 'Debt' ? (
				<Button label={tr('Contacts', 'جهات الاتصال')} variant="secondary" onPress={() => f.navigate('contacts')} />
			) : null}
			{entity === 'ListItem' && list ? (
				<Card>
					<AppText variant="heading">
						{tr('Total', 'الإجمالي')}: {money(
							items.reduce((sum, item) => addMoney(sum, item.quantity * item.unitPrice, currencyFor()), 0),
						)}
					</AppText>
					{list.note ? <AppText>{list.note}</AppText> : null}
				</Card>
			) : null}
			{items.length === 0 ? (
				<StateMessage
					title={tr('Nothing here yet', 'لا توجد بيانات بعد')}
					description={tr('Add your first record to get started.', 'أضف أول سجل للبدء.')}
				/>
			) : null}
			{items.map((record, index) => {
				const category = entity === 'Category' ? record : entity === 'CategoryItem' ? tree.byId.get(record.categoryId) : undefined
				const depth = entity === 'Category' ? Math.max(0, tree.path(record).length - 1) : 0
				const budget = entity === 'Budget'
					? budgetProgress(record, f.records.Transaction, currencyFor(record))
					: null
				const progress = budget
					? budget.progress
					: entity === 'SavingsGoal'
						? record.currentAmount / record.targetAmount
						: entity === 'Debt'
							? record.paid / record.principal
							: null
				return (
					<Fragment key={record.id}>
					{entity === 'Category' && items[index - 1]?.type !== record.type && (
						<AppText variant="heading">{labelFor(record.type, locale)}</AppText>
					)}
					<Card style={{ marginStart: Math.min(depth, 2) * 14 }}>
						<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
							{entity === 'Account' || entity === 'BankAccount' ? (
								<WalletBadge icon={record.icon} color={record.color} bank={entity === 'BankAccount'} />
							) : category || entity === 'CategoryItem' ? (
								<WalletBadge {...tree.style(category, entity === 'CategoryItem' ? record : undefined)} />
							) : record.color ? (
								<View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: record.color }} />
							) : null}
							<AppText variant="heading" style={{ flex: 1 }}>
								{f.name(record) || labelFor(record.type || '', locale) || tr('Untitled', 'بدون عنوان')}
							</AppText>
						</View>
						{record.isArchived ? <AppText isMuted>{tr('Archived', 'مؤرشف')}</AppText> : null}
						{record.accountId && entity !== 'Account' ? (
							<AppText variant="caption" isMuted>{f.name(f.find('Account', record.accountId))}</AppText>
						) : null}
						{entity === 'Account' || entity === 'BankAccount' ? (
							<>
								<AppText variant="title" style={{ fontVariant: ['tabular-nums'] }}>{money(record.balance || 0, record)}</AppText>
								<AppText isMuted>
									{entity === 'Account'
										? `${record.currency} · ${labelFor(record.accessRole || 'OWNER', locale)}`
										: labelFor(record.type, locale)}
								</AppText>
							</>
						) : null}
						{entity === 'Account' ? (
							<>
								{f.records.BankAccount.filter(
									(b) => b.accountId === record.id && (showArchived || !b.isArchived),
								).map((bank) => (
									<Pressable key={bank.id} accessibilityRole="button"
										onPress={() => f.navigate('bank-accounts', { id: bank.id })}
										style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10,
											paddingVertical: 6, opacity: pressed ? 0.65 : 1 })}>
										<WalletBadge bank icon={bank.icon} color={bank.color} />
										<AppText numberOfLines={2} style={{ flex: 1 }}>{bank.name}</AppText>
										<AppText style={{ flexShrink: 1 }}>{formatMoney(bank.balance, record.currency, locale)}</AppText>
									</Pressable>
								))}
								<Row>
									{f.canWrite(record.id) ? (
										<Button
											label={tr('Add bank account', 'إضافة حساب بنكي')}
											variant="secondary"
											onPress={() => f.navigate('bank-accounts', { create: true, accountId: record.id })}
										/>
									) : null}
									<Button
										label={tr('Sharing', 'المشاركة')}
										variant="secondary"
										onPress={() => f.navigate('sharing', { accountId: record.id })}
									/>
								</Row>
							</>
						) : null}
						{entity === 'Category' ? (
							<>
								<AppText isMuted>
									{labelFor(record.type, locale)}
									{record.parentId ? ` · ${f.name(f.find('Category', record.parentId))}` : ''}
								</AppText>
								{editable(record) && !record.parentId && (
									<Button label={tr('Add subcategory', 'إضافة تصنيف فرعي')} variant="ghost"
										onPress={() => { setNewParent(record); setEditing('new') }} />
								)}
								<Button
									label={`${tr('Items', 'العناصر')} (${f.records.CategoryItem.filter((i) => i.categoryId === record.id).length})`}
									variant="secondary"
									onPress={() => f.navigate('category-items', { categoryId: record.id })}
								/>
							</>
						) : null}
						{entity === 'Contact' ? (
							<>
								{record.phone ? <AppText>{`\u2066${record.phone}\u2069`}</AppText> : null}
								{record.note ? <AppText isMuted>{record.note}</AppText> : null}
							</>
						) : null}
						{budget ? (
							<AppText>
								{money(budget.spent, record)} / {money(record.amount, record)}
								{' · '}{labelFor(record.period, locale)}
							</AppText>
						) : null}
						{entity === 'SavingsGoal' ? (
							<AppText>
								{money(record.currentAmount, record)} / {money(record.targetAmount, record)}
								{record.deadline ? ` · ${displayDate(record.deadline)}` : ''}
							</AppText>
						) : null}
						{entity === 'Debt' ? (
							<>
								<AppText>
									{labelFor(record.direction, locale)} · {labelFor(record.status, locale)}
								</AppText>
								<AppText>
									{tr('Paid', 'المدفوع')}: {money(record.paid, record)} / {money(record.principal, record)}
								</AppText>
								{record.contactId ? <AppText>{f.name(f.find('Contact', record.contactId))}</AppText> : null}
								{record.endDate ? <AppText isMuted>{displayDate(record.endDate)}</AppText> : null}
							</>
						) : null}
						{progress !== null ? (
							<View
								accessibilityRole="progressbar"
								accessibilityValue={{ min: 0, max: 100, now: Math.round(Math.min(1, Math.max(0, progress)) * 100) }}
								style={{ height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' }}
							>
								<View style={{
									height: 8,
									width: `${Math.min(100, Math.max(0, progress * 100))}%`,
									backgroundColor: entity === 'Budget' && progress >= 1 ? colors.danger : colors.primary,
								}} />
							</View>
						) : null}
						{entity === 'RecurringRule' ? (
							<>
								<AppText>{money(record.amount, record)} · {labelFor(record.frequency, locale)}</AppText>
								<AppText isMuted>
									{record.note || ''} {displayDate(record.nextRunAt)} · {
										record.isActive ? tr('Active', 'نشط') : tr('Paused', 'متوقف')
									}
								</AppText>
							</>
						) : null}
						{entity === 'ShoppingList' ? (
							<Button
								label={`${tr('Open list', 'فتح القائمة')} (${f.records.ListItem.filter((i) => i.listId === record.id).length})`}
								variant="secondary"
								onPress={() => f.navigate('list', { id: record.id })}
							/>
						) : null}
						{entity === 'ListItem' ? (
							<>
								<AppText>
									{record.quantity} × {money(record.unitPrice, record)} = {money(record.quantity * record.unitPrice, record)}
								</AppText>
								<AppText isMuted>
									{record.isPurchased ? tr('Purchased', 'تم الشراء') : tr('Not purchased', 'لم يتم الشراء')}
								</AppText>
								{record.note ? <AppText isMuted>{record.note}</AppText> : null}
							</>
						) : null}
						<SyncBadge record={record} />
						<Row>
							{editable(record) ? (
								<Button label={tr('Edit', 'تعديل')} variant="secondary" onPress={() => setEditing(record)} />
							) : null}
							{entity === 'Debt' && editable(record) && record.status !== 'PAID' ? (
								<Button label={tr('Record payment', 'تسجيل دفعة')} onPress={() => setAction(record)} />
							) : null}
							{entity === 'Debt' && record.installmentCount ? (
								<Button
									label={tr('Installments', 'الأقساط')}
									variant="ghost"
									onPress={() => setSchedule(schedule === record.id ? null : record.id)}
								/>
							) : null}
							{entity === 'SavingsGoal' && editable(record) ? (
								<Button label={tr('Contribute', 'إضافة مساهمة')} onPress={() => setAction(record)} />
							) : null}
							{entity === 'ListItem' && editable(record) ? (
								<>
									{!record.isPurchased ? (
										<Button label={tr('Record purchase', 'تسجيل الشراء')} onPress={() => setAction(record)} />
									) : null}
									<Button
										label={record.isPurchased ? tr('Mark unpurchased', 'تحديد كغير مشترى') : tr('Mark purchased', 'تحديد كمشترى')}
										variant="ghost"
										onPress={() => {
											void f.mutate('ListItem', 'update', record.id, {
												isPurchased: !record.isPurchased,
											}).catch((err: unknown) => setError(errorMessage(err)))
										}}
									/>
								</>
							) : null}
							{entity === 'BankAccount' ? (
								<Button
									label={tr('Transactions', 'العمليات')}
									variant="ghost"
									onPress={() => f.navigate('bank-history', { bankAccountId: record.id })}
								/>
							) : null}
							{deletable(record) ? (
								<Button label={tr('Delete', 'حذف')} variant="ghost" onPress={() => void handleDelete(record)} />
							) : null}
						</Row>
						{schedule === record.id ? debtSchedule(record, currencyFor(record)).map((entry) => (
							<AppText key={entry.index} variant="caption">
								{entry.index}. {displayDate(entry.date)} · {money(entry.amount, record)} · {
									entry.isPaid ? tr('Paid', 'مدفوع') : tr('Due', 'مستحق')
								}
							</AppText>
						)) : null}
					</Card>
					</Fragment>
				)
			})}
		</Screen>
	)
}
