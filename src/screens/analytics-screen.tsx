import { SummaryCard } from '../features/reports/summary-card'
import { WalletBadge } from '../ui/wallet-appearance'
import { categoryTree } from '../lib/category-style'
import Svg, { Circle } from 'react-native-svg'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useMemo, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useApp } from '../auth/app-context'
import {
	buildReports,
	localDay,
	selectedBudgets,
	type Breakdown,
	type CurrencyReport,
} from '../features/reports/analytics'
import { FamilySummary } from '../features/reports/family-summary'
import { useReportFiles } from '../features/reports/files'
import { InsightsPanel } from '../features/reports/insights-panel'
import {
	ErrorText,
	ExportPanel,
	FileStatus,
	FilterControls,
	ProgressBar,
	SavedFiles,
	useReportFilters,
} from '../features/reports/report-controls'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { labelFor } from '../lib/finance'
import { formatMoney, toMinor } from '../lib/money'
import type { Entity } from '../sync/types'
import { Row, useFinance } from '../ui/forms'
import { AppText, Button, Card, Loading, Screen, StateMessage } from '../ui/primitives'
import { useAppTheme } from '../ui/theme-context'

function BreakdownCard ({
	title,
	rows,
	entity,
	currency,
	fallback,
}: {
	title: string
	rows: Breakdown[]
	entity: Entity
	currency: string
	fallback: string
}) {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const [isExpanded, setIsExpanded] = useState(false)
	const { colors } = useAppTheme()
	const [focus, setFocus] = useState<string | null>(null)
	const tree = useMemo(() => categoryTree(f.records.Category), [f.records.Category])
	const total = rows.reduce((sum, row) => sum + toMinor(row.amount, currency), 0)
	const visible = (isExpanded ? rows : rows.slice(0, 8)).map(row => {
		const entry = f.find(entity, row.id)
		const item = entity === 'CategoryItem' ? entry : undefined
		const category = item ? tree.byId.get(item.categoryId) : entry
		const path = tree.path(category).map(f.name)
		if (item) path.push(f.name(item))
		return {
			...row, label: path.join(' / ') || fallback,
			badge: entry ? tree.style(category, item) : { icon: 'pricetag', color: '#64748B' },
			ratio: total ? toMinor(row.amount, currency) / total : 0,
		}
	})
	const active = visible.find(row => row.id === focus) || visible[0]
	const circumference = 2 * Math.PI * 58
	const segments = visible.slice(0, 8)
	if (active && !segments.includes(active)) segments[7] = active
	return (
		<Card>
			<AppText variant="heading">{title}</AppText>
			{!active ? (
				<AppText isMuted>{tr('No data', 'لا توجد بيانات')}</AppText>
			) : (
				<View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
					<View style={{ width: 128, height: 128, justifyContent: 'center', alignItems: 'center' }}>
						<Svg width={128} height={128} viewBox="0 0 140 140" style={{ position: 'absolute' }}>
							<Circle cx={70} cy={70} r={58} fill="none" stroke={colors.border} strokeWidth={14} />
							{segments.map((part, index) => {
								const offset = segments.slice(0, index).reduce((n, p) => n + p.ratio, 0)
								const length = part.ratio * circumference
								return length > 0 ? (
									<Circle key={part.id} cx={70} cy={70} r={58} fill="none" stroke={part.badge.color}
										strokeWidth={part === active ? 19 : 14} opacity={part === active ? 1 : 0.62}
										strokeDasharray={[length - (part.ratio === 1 ? 0 : Math.min(2, length / 4)), circumference]}
										strokeDashoffset={-offset * circumference} rotation={-90} origin="70,70" />
								) : null
							})}
						</Svg>
						<AppText variant="heading" isCentered>{Math.round(active.ratio * 100)}%</AppText>
					</View>
					<View style={{ flex: 1, minWidth: 100, gap: 4 }}>
						<AppText variant="caption" isMuted>{active === visible[0] ? tr('Largest share', 'أكبر حصة') : tr('Selected', 'المحدد')}</AppText>
						<AppText>{active.label}</AppText>
						<AppText variant="caption" isMuted>{active.count} {tr('transactions', 'عملية')}</AppText>
					</View>
				</View>
			)}
			{visible.map(row => (
				<Pressable key={row.id} accessibilityRole="button" accessibilityState={{ selected: row === active }}
					onPress={() => setFocus(row.id)}
					style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 16,
						backgroundColor: row === active ? colors.primarySoft : 'transparent' }}>
					<WalletBadge {...row.badge} />
					<View style={{ flex: 1, gap: 6 }}>
						<AppText variant="caption">{row.label}</AppText>
						<ProgressBar value={row.ratio} color={row.badge.color} />
						<Row>
							<AppText>{formatMoney(row.amount, currency, locale)}</AppText>
							<AppText variant="caption" isMuted>{Math.round(row.ratio * 100)}%</AppText>
						</Row>
					</View>
				</Pressable>
			))}
			{rows.length > 8 ? (
				<Button
					label={isExpanded
						? tr('Show fewer', 'عرض أقل')
						: `${tr('Show all', 'عرض الكل')} (${rows.length})`}
					variant="ghost"
					onPress={() => setIsExpanded(!isExpanded)}
				/>
			) : null}
		</Card>
	)
}

function CurrencySection ({ report }: { report: CurrencyReport }) {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const { colors } = useAppTheme()
	const [selectedTrend, setSelectedTrend] = useState('')
	const [isTrendExpanded, setIsTrendExpanded] = useState(false)
	const { currency } = report
	const money = (value: number) => formatMoney(value, currency, locale)
	const [breakdown, setBreakdown] = useState<'expenses' | 'incomes' | 'items'>('expenses')
	const sections = [
		{ key: 'expenses', label: tr('Expenses', 'المصروفات') },
		{ key: 'incomes', label: tr('Income', 'الدخل') },
		{ key: 'items', label: tr('Items', 'العناصر') },
	] as const
	const maxTrend = Math.max(
		1,
		...report.trend.map((row) => Math.max(row.income, row.expense)),
	)
	const selected = report.trend.find((row) => row.id === selectedTrend) ||
		report.trend[report.trend.length - 1]
	const recent = [...report.trend].reverse()

	return (
		<View style={{ gap: 16 }}>
			<SummaryCard report={report} />
			<View style={{ flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 18, padding: 4 }}>
				{sections.map(section => (
					<Pressable key={section.key} accessibilityRole="tab" accessibilityState={{ selected: breakdown === section.key }}
						onPress={() => setBreakdown(section.key)}
						style={{ flex: 1, minHeight: 46, borderRadius: 14, justifyContent: 'center',
							backgroundColor: breakdown === section.key ? colors.primarySoft : 'transparent' }}>
						<AppText variant="caption" isCentered isMuted={breakdown !== section.key}>{section.label}</AppText>
					</Pressable>
				))}
			</View>
			<BreakdownCard key={breakdown}
				title={breakdown === 'items' ? tr('Expenses by item', 'المصروفات حسب العنصر') : breakdown === 'incomes'
					? tr('Income by category', 'الدخل حسب التصنيف') : tr('Expenses by category', 'المصروفات حسب التصنيف')}
				rows={report[breakdown]} currency={currency}
				entity={breakdown === 'items' ? 'CategoryItem' : 'Category'}
				fallback={tr('Uncategorized', 'بدون تصنيف')}
			/>
			<Card>
				<AppText variant="heading">{tr('Trend', 'الاتجاه')}</AppText>
				{report.trend.length === 0 ? (
					<AppText isMuted>{tr('No data', 'لا توجد بيانات')}</AppText>
				) : (
					<>
						<Row>
							<AppText variant="caption" style={{ color: colors.income }}>
								■ {tr('Income', 'الدخل')}
							</AppText>
							<AppText variant="caption" style={{ color: colors.expense }}>
								■ {tr('Expenses', 'المصروفات')}
							</AppText>
						</Row>
						<ScrollView horizontal showsHorizontalScrollIndicator>
							<View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
								{report.trend.map((row) => (
									<Pressable
										key={row.id}
										accessibilityRole="button"
										accessibilityLabel={`${row.id}, ${tr('Income', 'الدخل')} ${money(row.income)}, ${tr('Expenses', 'المصروفات')} ${money(row.expense)}`}
										accessibilityState={{ selected: selected?.id === row.id }}
										onPress={() => setSelectedTrend(row.id)}
										style={{
											width: 48,
											alignItems: 'center',
											gap: 4,
											paddingVertical: 4,
											backgroundColor: selected?.id === row.id
												? colors.primarySoft : 'transparent',
											borderRadius: 6,
										}}
									>
										<View style={{
											height: 120,
											flexDirection: 'row',
											alignItems: 'flex-end',
											gap: 3,
										}}>
											<View style={{
												width: 14,
												height: Math.max(row.income > 0 ? 2 : 0, row.income / maxTrend * 120),
												backgroundColor: colors.income,
												borderRadius: 3,
											}} />
											<View style={{
												width: 14,
												height: Math.max(row.expense > 0 ? 2 : 0, row.expense / maxTrend * 120),
												backgroundColor: colors.expense,
												borderRadius: 3,
											}} />
										</View>
										<AppText variant="caption" isCentered>
											{row.id.length === 7 ? row.id : row.id.slice(5)}
										</AppText>
									</Pressable>
								))}
							</View>
						</ScrollView>
						{selected ? (
							<View>
								<AppText>{selected.id}</AppText>
								<AppText variant="caption">
									{tr('Income', 'الدخل')}: {money(selected.income)}
								</AppText>
								<AppText variant="caption">
									{tr('Expenses', 'المصروفات')}: {money(selected.expense)}
								</AppText>
							</View>
						) : null}
						<Button
							label={isTrendExpanded
								? tr('Hide trend details', 'إخفاء تفاصيل الاتجاه')
								: tr('Show trend details', 'عرض تفاصيل الاتجاه')}
							variant="ghost"
							onPress={() => setIsTrendExpanded(!isTrendExpanded)}
						/>
						{isTrendExpanded ? recent.map((row) => (
							<View key={row.id}>
								<AppText variant="caption">{row.id}</AppText>
								<AppText variant="caption" isMuted>
									{tr('Income', 'الدخل')}: {money(row.income)} · {tr('Expenses', 'المصروفات')}: {money(row.expense)}
								</AppText>
							</View>
						)) : null}
					</>
				)}
			</Card>

			<Card>
				<AppText variant="heading">{tr('By bank account', 'حسب الحساب البنكي')}</AppText>
				{report.banks.length === 0 ? (
					<AppText isMuted>{tr('No data', 'لا توجد بيانات')}</AppText>
				) : report.banks.map((row) => (
					<View key={row.id || 'none'} style={{ gap: 2 }}>
						<AppText>
							{f.name(f.find('BankAccount', row.id)) ||
								tr('No bank account', 'بدون حساب بنكي')}
						</AppText>
						<AppText variant="caption" style={{ color: colors.income }}>
							{tr('Income', 'الدخل')}: {money(row.income)}
						</AppText>
						<AppText variant="caption" style={{ color: colors.expense }}>
							{tr('Expenses', 'المصروفات')}: {money(row.expense)}
						</AppText>
						<AppText variant="caption" isMuted>
							{tr('Transactions', 'العمليات')}: {row.count}
						</AppText>
					</View>
				))}
			</Card>

			<Card>
				<AppText variant="heading">{tr('Top expenses', 'أكبر المصروفات')}</AppText>
				{report.top.length === 0 ? (
					<AppText isMuted>{tr('No data', 'لا توجد بيانات')}</AppText>
				) : report.top.map((tx) => (
					<Pressable
						key={tx.id}
						accessibilityRole="button"
						onPress={() => f.navigate('transaction', { id: tx.id })}
						style={{ minHeight: 48, justifyContent: 'center', gap: 2 }}
					>
						<AppText>
							{f.name(f.find('CategoryItem', tx.categoryItemId)) ||
								f.name(f.find('Category', tx.categoryId)) ||
								tx.note || labelFor(tx.type, locale)}
						</AppText>
						<AppText style={{ color: colors.expense }}>{money(Number(tx.amount))}</AppText>
						<AppText variant="caption" isMuted>
							{[f.name(f.find('BankAccount', tx.bankAccountId)), localDay(tx.date)]
								.filter(Boolean).join(' · ')}
						</AppText>
					</Pressable>
				))}
			</Card>
		</View>
	)
}

function AnalyticsContent () {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const { colors } = useAppTheme()
	const state = useReportFilters()
	const files = useReportFiles()
	const [currency, setCurrency] = useState('')
	const [isHidden, setIsHidden] = useState(false)
	const { filters, range, period, isUnavailable, now } = state

	const result = useMemo(() => {
		try {
			if (!range || isUnavailable) return { reports: [], error: null }
			return {
				reports: buildReports(f.records, filters, range, period),
				error: null,
			}
		} catch (err) {
			return {
				reports: [] as CurrencyReport[],
				error: err instanceof Error ? err.message : String(err),
			}
		}
	}, [f.records, filters, range, period, isUnavailable])

	const budgets = useMemo(() => {
		try {
			return isUnavailable ? [] : selectedBudgets(f.records, filters, now)
		} catch {
			return []
		}
	}, [f.records, filters, now, isUnavailable])

	const refresh = () => {
		state.refresh()
		if (f.isOnline) void f.syncNow()
	}
	const title = tr('Reports', 'التقارير')
	const onBack = f.canGoBack ? f.goBack : undefined

	if (!f.store || (!f.view.lastSyncedAt && f.isSyncing && !f.records.Account.length)) {
		return <Screen title={title} onBack={onBack}><Loading /></Screen>
	}

	const populated = result.reports.filter(r => r.transactions.length > 0 || r.previous.income || r.previous.expense)
	const current = populated.find(r => r.currency === currency) || populated.find(r => r.transactions.length) || populated[0]
	const wallets = f.records.Account.filter(
		(w) => !filters.walletId || w.id === filters.walletId,
	)

	return (
		<Screen>
			<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
				{onBack && <Pressable accessibilityRole="button" accessibilityLabel={tr('Back', 'رجوع')} onPress={onBack} style={{ padding: 11 }}>
					<Ionicons name={locale === 'ar' ? 'arrow-forward' : 'arrow-back'} size={22} color={colors.text} />
				</Pressable>}
				<AppText variant="title" style={{ flex: 1 }}>{title}</AppText>
				<Pressable accessibilityRole="button" accessibilityLabel={isHidden ? tr('Show reports', 'إظهار التقارير') : tr('Hide reports', 'إخفاء التقارير')}
					onPress={() => setIsHidden(!isHidden)} style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 11 }}>
					<Ionicons name={isHidden ? 'eye-off-outline' : 'eye-outline'} size={22} color={colors.text} />
				</Pressable>
				<Pressable accessibilityRole="button" accessibilityLabel={tr('Refresh', 'تحديث')} disabled={f.isSyncing}
					onPress={refresh} style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 11, opacity: f.isSyncing ? 0.45 : 1 }}>
					<Ionicons name="refresh-outline" size={22} color={colors.text} />
				</Pressable>
			</View>
			{!f.isOnline ? (
				<Card>
					<AppText>
						{tr(
							'You are offline. Analytics use data saved on this device.',
							'أنت غير متصل. تعتمد التحليلات على البيانات المحفوظة على هذا الجهاز.',
						)}
					</AppText>
				</Card>
			) : null}
			{f.syncError ? (
				<Card>
					<ErrorText message={tr(
						'Synchronization failed. Showing data saved on this device.',
						'فشلت المزامنة. يتم عرض البيانات المحفوظة على هذا الجهاز.',
					)} />
					<AppText variant="caption" isMuted>{f.syncError}</AppText>
					<Button
						label={tr('View synchronization', 'عرض المزامنة')}
						variant="ghost"
						onPress={() => f.navigate('sync')}
					/>
				</Card>
			) : null}
			{f.records.Account.length === 0 ? (
				<StateMessage
					title={tr('No wallets yet', 'لا توجد محافظ بعد')}
					description={tr(
						'Create a wallet or synchronize to view analytics.',
						'أنشئ محفظة أو قم بالمزامنة لعرض التحليلات.',
					)}
					actionLabel={tr('Go to wallets', 'الانتقال إلى المحافظ')}
					onAction={() => f.navigate('accounts')}
				/>
			) : (
				<>
					<FilterControls state={state} />
					{result.error ? (
						<StateMessage
							title={tr('Could not calculate analytics', 'تعذر حساب التحليلات')}
							description={result.error}
							actionLabel={tr('Retry', 'إعادة المحاولة')}
							onAction={refresh}
						/>
					) : null}
					{isHidden ? (
						<StateMessage
							title={tr('Analytics are hidden', 'التحليلات مخفية')}
							actionLabel={tr('Show analytics', 'إظهار التحليلات')}
							onAction={() => setIsHidden(false)}
						/>
					) : range && !isUnavailable && !result.error ? (
						<>
							{!current?.transactions.length ? (
								<StateMessage
									title={tr('No transactions in this period', 'لا توجد عمليات في هذه الفترة')}
									description={tr(
										'Change the filters or add a transaction.',
										'غيّر عوامل التصفية أو أضف عملية.',
									)}
									actionLabel={tr('Add transaction', 'إضافة عملية')}
									onAction={() => f.navigate('transaction')}
								/>
							) : null}
							{populated.length > 1 && (
								<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
									{populated.map(report => (
										<Pressable key={report.currency} accessibilityRole="tab" accessibilityState={{ selected: current === report }}
											onPress={() => setCurrency(report.currency)}
											style={{ borderRadius: 22, paddingHorizontal: 22, minHeight: 44, justifyContent: 'center',
												backgroundColor: current === report ? colors.primarySoft : colors.surface }}>
											<AppText isMuted={current !== report}>{report.currency}</AppText>
										</Pressable>
									))}
								</ScrollView>
							)}
							{current && <CurrencySection key={current.currency} report={current} />}
							<InsightsPanel
								filters={filters}
								range={range}
								period={period}
								reportCurrency={current?.currency}
								now={now}
							/>
							<Card>
								<AppText variant="heading">{tr('Budgets', 'الميزانيات')}</AppText>
								<AppText variant="caption" isMuted>
									{tr(
										'Each budget shows spending in its current budget period.',
										'تعرض كل ميزانية المصروفات خلال فترتها الحالية.',
									)}
								</AppText>
								{budgets.length === 0 ? (
									<AppText isMuted>{tr('No budgets', 'لا توجد ميزانيات')}</AppText>
								) : budgets.map((b) => (
									<View key={b.budget.id} style={{ gap: 4 }}>
										<AppText>{b.budget.name}</AppText>
										<AppText variant="caption">
											{formatMoney(b.spent, b.currency, locale)} / {formatMoney(Number(b.budget.amount), b.currency, locale)}
										</AppText>
										<ProgressBar
											value={b.progress}
											color={b.progress > 1 ? colors.expense : colors.primary}
										/>
										<AppText variant="caption" isMuted>
											{Math.round(b.progress * 100)}% · {tr('Remaining', 'المتبقي')}: {formatMoney(b.remaining, b.currency, locale)}
										</AppText>
									</View>
								))}
								<Button
									label={tr('Manage budgets', 'إدارة الميزانيات')}
									variant="ghost"
									onPress={() => f.navigate('budgets')}
								/>
							</Card>
						</>
					) : null}
					{range && !isUnavailable ? wallets.map((wallet) => (
						<FamilySummary
							key={wallet.id}
							accountId={wallet.id}
							filters={filters}
							range={range}
							isHidden={isHidden}
						/>
					)) : null}
					<FileStatus files={files} />
					<ExportPanel state={state} files={files} isHidden={isHidden} />
					{!isHidden ? <SavedFiles files={files} /> : null}
					<Button
						label={tr('Import, backup, and restore', 'الاستيراد والنسخ الاحتياطي والاستعادة')}
						variant="secondary"
						onPress={() => f.navigate('data')}
					/>
				</>
			)}
		</Screen>
	)
}

/** Displays offline financial analytics, isolated to the signed-in account. */
export function AnalyticsScreen () {
	const { user } = useApp()
	return <AnalyticsContent key={user?.id || 'signed-out'} />
}
