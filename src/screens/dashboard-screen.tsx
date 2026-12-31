import { WalletBadge } from '../ui/wallet-appearance'
import { storageMode } from '../sync/storage-mode'
import { isExpoGo } from '../lib/runtime'
import { env } from '../lib/env'
import Ionicons from '@expo/vector-icons/Ionicons'
import { View, Pressable } from 'react-native'
import { useAppTheme } from '../ui/theme-context'
import { fonts } from '../ui/theme'
import { useState } from 'react'
import { LinearGradient } from 'expo-linear-gradient'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { budgetProgress } from '../lib/finance'
import { addMoney, formatMoney } from '../lib/money'
import { displayDate, Select, useFinance } from '../ui/forms'
import { AppText, Button, Card, Screen, StateMessage } from '../ui/primitives'
import { TransactionRow } from './transactions-screen'
import { DashboardTour } from '../features/dashboard-tour'

/** Displays wallet balances, monthly totals, and recent activity. */
export function DashboardScreen () {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const { colors } = useAppTheme()
	const actions = [
		{ icon: 'arrow-up', label: tr('Expense', 'مصروف'), go: () => f.navigate('transaction', { type: 'EXPENSE' }) },
		{ icon: 'arrow-down', label: tr('Income', 'دخل'), go: () => f.navigate('transaction', { type: 'INCOME' }) },
		{ icon: 'swap-horizontal', label: tr('Transfer', 'تحويل'), go: () => f.navigate('transfer') },
	] as const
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
		<Screen>
			<View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
				<Pressable accessibilityRole="button" accessibilityLabel={tr('Profile', 'الملف الشخصي')} onPress={() => f.navigate('profile')}
					style={{ width: 48, height: 48, backgroundColor: colors.primarySoft, borderRadius: 24, alignItems: 'center', justifyContent: 'center' }}>
					<Ionicons name="person-outline" size={22} color={colors.primary} />
				</Pressable>
				<View style={{ flex: 1 }}>
					<AppText variant="caption" isMuted>{month.toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', { weekday: 'long', day: 'numeric', month: 'long' })}</AppText>
					<AppText variant="heading" numberOfLines={1}>{tr('Hello', 'أهلًا')}{f.user?.name ? tr(', ', '، ') + f.user.name.split(' ')[0] : ''}</AppText>
				</View>
				<Pressable onPress={() => f.navigate('notifications')} accessibilityRole="button" accessibilityLabel={tr('Notifications', 'الإشعارات')}
					style={{ backgroundColor: colors.surface, borderRadius: 24, padding: 12 }}>
					<Ionicons name="notifications-outline" color={colors.text} size={23} />
				</Pressable>
			</View>
			<DashboardTour />
			{storageMode(isExpoGo(), __DEV__, env.apiUrl) === 'memory' && (
				<Pressable accessibilityRole="button" onPress={() => f.navigate('sync')}>
					<AppText variant="caption" style={{ color: colors.danger }}>
						{tr('Temporary storage · Unsynced changes are lost on exit. Check sync status.', 'تخزين مؤقت · ستفقد التغييرات غير المتزامنة عند الإغلاق. راجع حالة المزامنة.')}
					</AppText>
				</Pressable>
			)}
			{wallets.length > 1 || f.walletId ? (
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
					colors={['#106F60', '#06483F', '#063735']}
					start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
					style={{ borderRadius: 26, padding: 20, gap: 12, overflow: 'hidden' }}
				>
					{[170, 225, 280].map(size => (
						<View key={size} pointerEvents="none" style={{ position: 'absolute', width: size, height: size,
							borderRadius: size, top: -size / 2, end: -size / 2, borderWidth: 1, borderColor: '#ffffff24' }} />
					))}
					<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
						{selected.length === 1 && <WalletBadge icon={selected[0].icon} color={selected[0].color} />}
						<AppText numberOfLines={1} style={{ color: '#ceeee6', flex: 1, marginHorizontal: 8 }}>{selected.length === 1 ? selected[0].name : tr('Total balance', 'إجمالي الرصيد')} · {currency}</AppText>
						<Pressable accessibilityRole="button" hitSlop={6} onPress={() => setIsHidden(value => !value)}
							accessibilityLabel={isHidden ? tr('Show balances', 'إظهار الأرصدة') : tr('Hide balances', 'إخفاء الأرصدة')}
							style={{ padding: 10, backgroundColor: '#ffffff19', borderRadius: 24 }}>
							<Ionicons name={isHidden ? 'eye-off-outline' : 'eye-outline'} color="white" size={21} />
						</Pressable>
					</View>
					<AppText variant="title" adjustsFontSizeToFit numberOfLines={1} style={{ color: '#fff', fontSize: 34, lineHeight: 48 }}>
						{show(total.balance, currency)}
					</AppText>
					<View style={{ borderTopColor: '#ffffff35', borderTopWidth: 1, paddingTop: 14, flexDirection: 'row', gap: 12 }}>
						{[total.income, total.expense].map((amount, i) => (
							<View key={i} style={{ flex: 1, gap: 4 }}>
								<View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
									<Ionicons name={i ? 'arrow-up-circle' : 'arrow-down-circle'} size={18} color={i ? '#ffb79f' : '#80efd0'} />
									<AppText variant="caption" style={{ color: '#dbf7ef', flexShrink: 1 }}>
										{i ? tr('Spent this month', 'مصروف الشهر') : tr('Monthly income', 'دخل الشهر')}
									</AppText>
								</View>
								<AppText numberOfLines={1} adjustsFontSizeToFit style={{ color: '#fff', fontFamily: fonts.semibold }}>{show(amount, currency)}</AppText>
							</View>
						))}
					</View>
				</LinearGradient>
			))}
			{wallets.length > 0 && <View style={{ flexDirection: 'row', gap: 10 }}>
				{actions.map(({ icon, label, go }, index) => (
					<Pressable key={icon} accessibilityRole="button" onPress={go} style={({ pressed }) => ({
						flex: 1, alignItems: 'center', paddingVertical: 14, gap: 6, borderRadius: 18,
						backgroundColor: index ? colors.surface : colors.primary, opacity: pressed ? 0.7 : 1,
						borderWidth: 1, borderColor: index ? colors.border : colors.primary,
					})}>
						<Ionicons name={icon} size={23} color={index ? colors.primary : colors.onPrimary} />
						<AppText style={{ fontFamily: fonts.semibold, color: index ? colors.text : colors.onPrimary }}>{label}</AppText>
					</Pressable>
				))}
			</View>}
			<Pressable accessibilityRole="button" onPress={() => f.navigate('sync')}
				style={{ flexDirection: 'row', gap: 8, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -8 }}>
				<Ionicons name={conflicts ? 'alert-circle-outline' : !f.isOnline ? 'cloud-offline-outline' : f.isSyncing || f.view.queue.length ? 'sync' : 'cloud-done-outline'} size={18} color={conflicts ? colors.danger : colors.muted} />
				<AppText variant="caption" isMuted style={{ flexShrink: 1 }}>
					{conflicts ? tr('Review changes', 'مراجعة التغييرات') + ' · ' + conflicts
						: !f.isOnline ? tr('Offline · saved on device', 'دون اتصال · محفوظ على الجهاز')
						: f.isSyncing ? tr('Syncing…', 'جارٍ المزامنة…')
						: f.view.queue.length ? tr('Pending changes', 'تغييرات معلّقة') + ' · ' + f.view.queue.length
						: tr('All changes synced', 'تمت مزامنة كل التغييرات')}
				</AppText>
			</Pressable>
			{alerts.map((alert) => (
				<Card key={alert.budget.id}>
					<AppText>
						{alert.budget.name}: {Math.round(alert.progress * 100)}% {tr('of budget used', 'من الميزانية مستخدم')}
					</AppText>
					<Button label={tr('View budgets', 'عرض الميزانيات')} variant="ghost" onPress={() => f.navigate('budgets')} />
				</Card>
			))}
			<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
				<AppText variant="heading">{tr('Recent transactions', 'أحدث العمليات')}</AppText>
				<Button label={tr('View all', 'عرض الكل')} variant="ghost" onPress={() => f.navigate('history')} />
			</View>
			{transactions.length === 0 ? (
				<StateMessage title={tr('No transactions yet', 'لا توجد عمليات بعد')}
					description={tr('Your latest income and expenses will appear here.', 'ستظهر هنا أحدث مصروفاتك وإيراداتك.')} />
			) : transactions.slice(0, 8).map((tx) => (
				<TransactionRow key={tx.id} transaction={tx} hidden={isHidden} />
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
