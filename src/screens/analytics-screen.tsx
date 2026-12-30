import { useMemo, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useApp } from '../auth/app-context'
import {
	buildReports,
	localDay,
	percentChange,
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
import { formatMoney } from '../lib/money'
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
	const total = rows.reduce((sum, row) => sum + row.amount, 0)
	const visible = isExpanded ? rows : rows.slice(0, 8)
	return (
		<Card>
			<AppText variant="heading">{title}</AppText>
			{rows.length === 0 ? (
				<AppText isMuted>{tr('No data', 'لا توجد بيانات')}</AppText>
			) : visible.map((row) => (
				<View key={row.id || 'none'} style={{ gap: 4 }}>
					<Row>
						<AppText>{f.name(f.find(entity, row.id)) || fallback}</AppText>
						<AppText>{formatMoney(row.amount, currency, locale)}</AppText>
					</Row>
					<ProgressBar value={total > 0 ? row.amount / total : 0} />
					<AppText variant="caption" isMuted>
						{total > 0 ? Math.round(row.amount / total * 100) : 0}% · {row.count}{' '}
						{tr('transactions', 'عملية')}
					</AppText>
				</View>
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
	const { currency, summary, previous } = report
	const money = (value: number) => formatMoney(value, currency, locale)
	const metrics = [
		{
			key: 'income',
			label: tr('Income', 'الدخل'),
			value: summary.income,
			before: previous.income,
			color: colors.income,
		},
		{
			key: 'expense',
			label: tr('Expenses', 'المصروفات'),
			value: summary.expense,
			before: previous.expense,
			color: colors.expense,
		},
		{
			key: 'net',
			label: tr('Net', 'الصافي'),
			value: summary.net,
			before: previous.net,
			color: colors.text,
		},
	]
	const maxTrend = Math.max(
		1,
		...report.trend.map((row) => Math.max(row.income, row.expense)),
	)
	const selected = report.trend.find((row) => row.id === selectedTrend) ||
		report.trend[report.trend.length - 1]
	const recent = [...report.trend].reverse()

	return (
		<View style={{ gap: 16 }}>
			<AppText variant="heading">{tr('Currency', 'العملة')}: {currency}</AppText>
			<Card>
				{metrics.map((metric) => {
					const change = percentChange(metric.value, metric.before)
					const isGood = metric.key === 'expense' ? change < 0 : change > 0
					return (
						<View key={metric.key} style={{ gap: 2, paddingVertical: 4 }}>
							<AppText isMuted>{metric.label}</AppText>
							<AppText variant="heading" style={{ color: metric.color }}>
								{money(metric.value)}
							</AppText>
							<AppText variant="caption" isMuted>
								{tr('Previous period', 'الفترة السابقة')}: {money(metric.before)}
							</AppText>
							<AppText
								variant="caption"
								style={{
									color: Math.abs(change) < 0.5
										? colors.muted
										: isGood ? colors.income : colors.expense,
								}}
							>
								{Math.abs(change) < 0.5
									? tr('No change', 'لا تغيير')
									: `${change > 0 ? tr('Up', 'زيادة') : tr('Down', 'انخفاض')} ${Math.abs(change).toFixed(0)}%`}
							</AppText>
						</View>
					)
				})}
				<AppText>
					{tr('Average daily expenses', 'متوسط المصروفات اليومية')}: {money(summary.avgDailyExpense)}
				</AppText>
				<AppText>
					{tr('Savings rate', 'معدل الادخار')}: {(summary.savingsRate * 100).toFixed(0)}%
				</AppText>
			</Card>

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

			<BreakdownCard
				title={tr('Expenses by category', 'المصروفات حسب التصنيف')}
				rows={report.expenses}
				entity="Category"
				currency={currency}
				fallback={tr('Uncategorized', 'بدون تصنيف')}
			/>
			<BreakdownCard
				title={tr('Income by category', 'الدخل حسب التصنيف')}
				rows={report.incomes}
				entity="Category"
				currency={currency}
				fallback={tr('Uncategorized', 'بدون تصنيف')}
			/>
			<BreakdownCard
				title={tr('Expenses by item', 'المصروفات حسب العنصر')}
				rows={report.items}
				entity="CategoryItem"
				currency={currency}
				fallback={tr('Unknown item', 'عنصر غير معروف')}
			/>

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
	const title = tr('Analytics', 'التحليلات')
	const onBack = f.canGoBack ? f.goBack : undefined

	if (!f.store || (!f.view.lastSyncedAt && f.isSyncing && !f.records.Account.length)) {
		return <Screen title={title} onBack={onBack}><Loading /></Screen>
	}

	const hasTransactions = result.reports.some((r) => r.transactions.length > 0)
	const wallets = f.records.Account.filter(
		(w) => !filters.walletId || w.id === filters.walletId,
	)

	return (
		<Screen title={title} onBack={onBack}>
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
					<Row>
						<Button
							label={isHidden
								? tr('Show analytics', 'إظهار التحليلات')
								: tr('Hide analytics', 'إخفاء التحليلات')}
							variant="secondary"
							onPress={() => setIsHidden(!isHidden)}
						/>
						<Button
							label={tr('Refresh', 'تحديث')}
							variant="ghost"
							onPress={refresh}
							isLoading={f.isSyncing}
						/>
					</Row>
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
							{!hasTransactions ? (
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
							{result.reports.map((report) => (
								<CurrencySection key={report.currency} report={report} />
							))}
							<InsightsPanel
								filters={filters}
								range={range}
								period={period}
								reports={result.reports}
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
