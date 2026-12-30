import { useState } from 'react'
import { LinearGradient } from 'expo-linear-gradient'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { budgetProgress } from '../lib/finance'
import { addMoney, formatMoney } from '../lib/money'
import { displayDate, Row, Select, useFinance } from '../ui/forms'
import { AppText, Button, Card, Screen, StateMessage } from '../ui/primitives'
import { TransactionRow } from './transactions-screen'
import { DashboardTour } from '../features/dashboard-tour'

/** Displays wallet balances, monthly totals, and recent activity. */
export function DashboardScreen () {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const [isHidden, setIsHidden] = useState(false)
	const wallets = f.records.Account.filter((a) => !a.isArchived)
	const selected = wallets.filter((a) => !f.walletId || a.id === f.walletId)
	const month = new Date()
	const totals: Record<string, { balance: number; income: number; expense: number }> = {}
	for (const wallet of selected) {
		const total = totals[wallet.currency] || { balance: 0, income: 0, expense: 0 }
		total.balance = addMoney(total.balance, wallet.balance || 0, wallet.currency)
		totals[wallet.currency] = total
	}
	const transactions = f.records.Transaction.filter(
		(tx) => !f.walletId || tx.accountId === f.walletId,
	)
	for (const tx of transactions) {
		const date = new Date(tx.date)
		if (date.getFullYear() !== month.getFullYear() || date.getMonth() !== month.getMonth()) continue
		const currency = f.currency(tx.accountId)
		const total = totals[currency]
		if (!total) continue
		if (tx.type === 'INCOME') total.income = addMoney(total.income, tx.amount, currency)
		if (tx.type === 'EXPENSE') total.expense = addMoney(total.expense, tx.amount, currency)
	}
	const show = (amount: number, currency: string) =>
		isHidden ? '••••' : formatMoney(amount, currency, locale)
	const conflicts = f.view.queue.filter((q) => q.status === 'conflict' || q.status === 'rejected').length
	const alerts = f.records.Budget
		.filter((b) => !f.walletId || b.accountId === f.walletId)
		.map((b) => ({ budget: b, ...budgetProgress(b, f.records.Transaction, f.currency(b.accountId)) }))
		.filter((b) => b.progress >= 0.8)
	const upcoming = f.records.RecurringRule
		.filter((r) => r.isActive && (!f.walletId || r.accountId === f.walletId))
		.sort((a, b) => String(a.nextRunAt).localeCompare(String(b.nextRunAt)))
		.slice(0, 3)

	return (
		<Screen title={`${tr('Hello', 'مرحبًا')}${f.user?.name ? `${tr(', ', '، ')}${f.user.name}` : ''}`}>
			<DashboardTour />
			{wallets.length > 0 ? (
				<Select
					label={tr('Wallet', 'المحفظة')}
					value={f.walletId || ''}
					onChange={(value) => f.setWalletId(value || null)}
					options={wallets.map((w) => ({ value: w.id, label: w.name }))}
					emptyLabel={tr('All wallets', 'كل المحافظ')}
				/>
			) : null}
			{wallets.length === 0 ? (
				<StateMessage
					title={f.isSyncing ? tr('Loading your finances…', 'جارٍ تحميل بياناتك المالية…') : tr('Create your first wallet', 'أنشئ محفظتك الأولى')}
					description={tr('Wallets group your cash and bank accounts.', 'تجمع المحافظ أموالك النقدية وحساباتك البنكية.')}
					actionLabel={tr('Create wallet', 'إنشاء محفظة')}
					onAction={() => f.navigate('accounts', { create: true })}
				/>
			) : null}
			{Object.entries(totals).map(([currency, total]) => (
				<LinearGradient
					key={currency}
					colors={['#0a7a5c', '#044636']}
					style={{ borderRadius: 20, padding: 20, gap: 10 }}
				>
					<AppText style={{ color: '#ffffff' }}>{tr('Total balance', 'إجمالي الرصيد')} · {currency}</AppText>
					<AppText variant="title" style={{ color: '#ffffff' }}>{show(total.balance, currency)}</AppText>
					<Row>
						<AppText style={{ color: '#ffffff' }}>{tr('Income this month', 'دخل هذا الشهر')}: {show(total.income, currency)}</AppText>
						<AppText style={{ color: '#ffffff' }}>{tr('Expenses this month', 'مصروفات هذا الشهر')}: {show(total.expense, currency)}</AppText>
					</Row>
				</LinearGradient>
			))}
			<Row>
				<Button label={tr('Add expense', 'إضافة مصروف')} onPress={() => f.navigate('transaction', { type: 'EXPENSE' })} />
				<Button label={tr('Add income', 'إضافة دخل')} variant="secondary" onPress={() => f.navigate('transaction', { type: 'INCOME' })} />
				<Button label={tr('Transfer', 'تحويل')} variant="secondary" onPress={() => f.navigate('transfer')} />
				<Button
					label={isHidden ? tr('Show balances', 'إظهار الأرصدة') : tr('Hide balances', 'إخفاء الأرصدة')}
					variant="ghost"
					onPress={() => setIsHidden(!isHidden)}
				/>
			</Row>
			<Card>
				<AppText>
					{!f.isOnline
						? tr('Offline — changes are saved on this device', 'غير متصل — تُحفظ التغييرات على هذا الجهاز')
						: f.isSyncing
							? tr('Synchronizing…', 'جارٍ المزامنة…')
							: f.view.queue.length
								? `${tr('Changes awaiting synchronization', 'تغييرات بانتظار المزامنة')}: ${f.view.queue.length}`
								: tr('All changes synchronized', 'تمت مزامنة جميع التغييرات')}
				</AppText>
				{conflicts > 0 ? (
					<AppText>{tr('Changes need your review', 'تغييرات تحتاج إلى مراجعتك')}: {conflicts}</AppText>
				) : null}
				<Button label={tr('Synchronization', 'المزامنة')} variant="ghost" onPress={() => f.navigate('sync')} />
			</Card>
			{alerts.map((alert) => (
				<Card key={alert.budget.id}>
					<AppText>
						{alert.budget.name}: {Math.round(alert.progress * 100)}% {tr('of budget used', 'من الميزانية مستخدم')}
					</AppText>
					<Button label={tr('View budgets', 'عرض الميزانيات')} variant="ghost" onPress={() => f.navigate('budgets')} />
				</Card>
			))}
			<Row>
				<AppText variant="heading">{tr('Recent transactions', 'أحدث العمليات')}</AppText>
				<Button label={tr('View all', 'عرض الكل')} variant="ghost" onPress={() => f.navigate('history')} />
			</Row>
			{transactions.length === 0 ? (
				<StateMessage title={tr('No transactions yet', 'لا توجد عمليات بعد')} />
			) : transactions.slice(0, 8).map((tx) => (
				<TransactionRow key={tx.id} transaction={tx} />
			))}
			{upcoming.length > 0 ? (
				<Card>
					<AppText variant="heading">{tr('Upcoming recurring transactions', 'العمليات المتكررة القادمة')}</AppText>
					{upcoming.map((rule) => (
						<AppText key={rule.id}>
							{rule.note || f.name(f.find('Category', rule.categoryId))} · {displayDate(rule.nextRunAt)} · {show(rule.amount, f.currency(rule.accountId))}
						</AppText>
					))}
				</Card>
			) : null}
		</Screen>
	)
}
