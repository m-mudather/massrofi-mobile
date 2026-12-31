import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { api, ApiError, getSession, queryString } from '../../api/client'
import { useI18n } from '../../i18n/i18n-context'
import { useText } from '../../i18n/use-text'
import { formatMoney, fromMinor, toMinor } from '../../lib/money'
import { errorMessage, RemoteState, Row, Select, useFinance, useRemote } from '../../ui/forms'
import { AppText, Button, Card } from '../../ui/primitives'
import { useAppTheme } from '../../ui/theme-context'
import {
	filterTransactions,
	getRange,
	isAtCap,
	localizedName,
	percentChange,
	previousRange,
	selectedBudgets,
	summarize,
	type AiUsage,
	type Filters,
	type Period,
	type Range,
} from './analytics'
import { ErrorText } from './report-controls'

interface Insight {
	id: string
	kind: string
	severity: 'info' | 'warn' | 'good'
	params: Record<string, string | number>
}

interface InsightsResponse {
	insights: Insight[]
	topCategories: Array<{
		rank: number
		categoryId?: string | null
		nameAr: string
		nameEn: string
		amount: number
		share: number
	}>
	forecast: {
		spentSoFar: number
		projected: number
		daysElapsed: number
		daysInMonth: number
		avgDaily: number
	} | null
	narrative: { ar: string; en: string; generatedAt: string } | null
}

interface InsightsPanelProps {
	filters: Filters
	range: Range
	period: Period
	reportCurrency?: string
	now: Date
}

/** Displays offline rule-based insights and cached server narratives. */
export function InsightsPanel (props: InsightsPanelProps) {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const { colors } = useAppTheme()
	const { filters, range, period, now } = props
	const [selected, setSelected] = useState('')
	const wallets = f.records.Account.filter(
		(w) => (!filters.walletId || w.id === filters.walletId) &&
			(!props.reportCurrency || (w.currency || 'SAR') === props.reportCurrency),
	)
	const bank = f.find('BankAccount', filters.bankAccountId)
	const available = bank ? wallets.filter((w) => w.id === bank.accountId) : wallets
	const wallet = available.find((w) => w.id === selected) ||
		available.find((w) => !w.isArchived) || available[0]
	const walletId = wallet?.id || ''
	const currency = wallet?.currency || 'SAR'
	const cacheKey = `reports:insights:${JSON.stringify([
		walletId,
		filters.bankAccountId,
		period,
		period === 'custom' ? [range.from, range.to] : [],
		wallet?.allowedBankAccountIds ?? null,
		currency,
	])}`
	const [data, setData] = useState<InsightsResponse | null>(null)
	const [isLoading, setIsLoading] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [isQuota, setIsQuota] = useState(false)
	const requestId = useRef(0)
	const loadingRef = useRef(false)
	const usage = useRemote<AiUsage>(
		walletId ? '/auth/me/ai-usage' : null,
	)
	const isAiDisabled = f.user?.aiFeaturesEnabled === false
	const isCapped = isQuota || isAtCap(usage.data, 'insights')
	const { store, isOnline, isSessionExpired } = f

	const load = useCallback(async (force = false) => {
		if (!store || !walletId) return
		if (loadingRef.current && force) return
		const id = ++requestId.current
		loadingRef.current = true
		setIsLoading(true)
		setError(null)
		try {
			const cached = await store.getCache<InsightsResponse>(cacheKey)
			if (id !== requestId.current) return
			if (cached) setData(cached)
			if (!isOnline || isSessionExpired) return
			const previous = previousRange(range)
			const result = await api<InsightsResponse>(
				`/api/analytics/insights${queryString({
					accountId: walletId,
					bankAccountId: filters.bankAccountId,
					from: range.from,
					to: range.to,
					prevFrom: previous.from,
					prevTo: previous.to,
					refresh: force ? 'true' : undefined,
				})}`,
				{ timeoutMs: 90000 },
			)
			if (getSession()?.user.id !== store.userId) return
			if (id !== requestId.current) return
			await store.setCache(cacheKey, result)
			if (id === requestId.current) {
				setData(result)
				if (force) usage.reload()
			}
		} catch (err) {
			if (id !== requestId.current) return
			if (err instanceof ApiError && [403, 404].includes(err.status)) {
				setData(null)
				await store.setCache(cacheKey, null).catch(() => undefined)
			}
			if (err instanceof ApiError && err.status === 402) {
				setIsQuota(true)
				usage.reload()
			}
			setError(errorMessage(err))
		} finally {
			if (id === requestId.current) {
				loadingRef.current = false
				setIsLoading(false)
			}
		}
	// The usage reload function is stable.
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [store, walletId, cacheKey, isOnline, isSessionExpired, range,
		filters.bankAccountId, usage.reload])

	useEffect(() => {
		setData(null)
		setError(null)
		void load(false)
		return () => {
			requestId.current += 1
			loadingRef.current = false
		}
	}, [load])

	useEffect(() => {
		if (f.user?.aiFeaturesEnabled !== undefined) setIsQuota(false)
	}, [f.user?.aiFeaturesEnabled])

	if (!wallet) return null

	const money = (amount: number) => formatMoney(amount, currency, locale)
	const localFilters: Filters = {
		walletId,
		bankAccountId: filters.bankAccountId,
		categoryId: filters.categoryId,
	}
	const scoped = filterTransactions(f.records, localFilters)
	const current = scoped.filter((tx) => {
		const time = new Date(tx.date).getTime()
		return time >= new Date(range.from).getTime() && time <= new Date(range.to).getTime()
	})
	const prevRange = previousRange(range)
	const previous = scoped.filter((tx) => {
		const time = new Date(tx.date).getTime()
		return time >= new Date(prevRange.from).getTime() &&
			time <= new Date(prevRange.to).getTime()
	})
	const summary = summarize(current, currency, range)
	const before = summarize(previous, currency, prevRange)
	const monthRange = getRange('thisMonth', now)!
	const month = scoped.filter((tx) => {
		const time = new Date(tx.date).getTime()
		return time >= new Date(monthRange.from).getTime() &&
			time <= new Date(monthRange.to).getTime()
	})
	const monthSummary = summarize(month, currency, monthRange)
	const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
	const daysElapsed = now.getDate()
	const projected = fromMinor(
		Math.round(toMinor(monthSummary.expense, currency) / daysElapsed * daysInMonth),
		currency,
	)

	const categoryTotals = (transactions: typeof current) => {
		const totals = new Map<string, number>()
		for (const tx of transactions) {
			if (tx.type !== 'EXPENSE') continue
			const id = String(tx.categoryId || '')
			totals.set(id, (totals.get(id) || 0) + toMinor(Number(tx.amount), currency))
		}
		return totals
	}
	const categories = categoryTotals(current)
	const previousCategories = categoryTotals(previous)
	const top = [...categories.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
	const categoryName = (id: string) =>
		localizedName(f.find('Category', id), locale) || tr('Uncategorized', 'بدون تصنيف')

	const local: Array<{ id: string; text: string; isWarning?: boolean }> = []
	const change = percentChange(summary.expense, before.expense)
	if (before.expense > 0 && summary.expense > 0 && Math.abs(change) >= 8) {
		local.push({
			id: 'expense',
			text: change > 0
				? tr(
					`Spending is up ${Math.round(change)}% vs the previous period`,
					`المصروف أعلى بنسبة ${Math.round(change)}% عن الفترة السابقة`,
				)
				: tr(
					`Spending is down ${Math.round(-change)}% vs the previous period`,
					`المصروف أقل بنسبة ${Math.round(-change)}% عن الفترة السابقة`,
				),
			isWarning: change > 0,
		})
	} else if (summary.expense > 0) {
		local.push({
			id: 'steady',
			text: tr(
				'Spending is steady compared with the previous period',
				'إنفاقك مستقر مقارنة بالفترة السابقة',
			),
		})
	}
	if (top[0] && summary.expense > 0) {
		const amount = fromMinor(top[0][1], currency)
		const share = Math.round(amount / summary.expense * 100)
		if (share >= 25) {
			local.push({
				id: 'top',
				text: tr(
					`Most spent on “${categoryName(top[0][0])}” (${share}%)`,
					`أكثر صرفك كان على «${categoryName(top[0][0])}» (${share}%)`,
				),
			})
		}
	}
	const minDelta = Math.max(30, summary.expense * 0.05)
	const strongest = [...categories.entries()]
		.filter(([id]) => Boolean(id))
		.map(([id, value]) => {
			const amount = fromMinor(value, currency)
			const prior = fromMinor(previousCategories.get(id) || 0, currency)
			return { id, amount, prior, delta: amount - prior }
		})
		.filter((row) => row.prior === 0
			? row.amount >= minDelta
			: Math.abs(row.delta) >= minDelta &&
				Math.abs(percentChange(row.amount, row.prior)) >= 15)
		.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0]
	if (strongest) {
		const pct = Math.round(Math.abs(percentChange(strongest.amount, strongest.prior)))
		const name = categoryName(strongest.id)
		local.push({
			id: 'category',
			text: strongest.prior === 0
				? tr(`New spending on “${name}” this period`, `بدأ الصرف على «${name}» خلال هذه الفترة`)
				: strongest.delta > 0
				? tr(
					`Spending on “${name}” increased by ${pct}%`,
					`ارتفع صرفك على «${name}» بنسبة ${pct}%`,
				)
				: tr(
					`Spending on “${name}” decreased by ${pct}%`,
					`انخفض صرفك على «${name}» بنسبة ${pct}%`,
				),
			isWarning: strongest.delta > 0,
		})
	}
	if (summary.income > 0 && summary.expense > 0) {
		if (summary.savingsRate >= 0.15) {
			const rate = Math.round(summary.savingsRate * 100)
			local.push({
				id: 'savings',
				text: tr(`Healthy savings rate: ${rate}%`, `معدل ادخار جيد: ${rate}%`),
			})
		} else if (summary.net < 0) {
			local.push({
				id: 'negative',
				text: tr('Expenses exceed income in this period', 'المصروف يتجاوز الدخل هذه الفترة'),
				isWarning: true,
			})
		}
	}
	const risky = selectedBudgets(f.records, localFilters, now)
		.filter((b) => b.progress >= 0.85)
		.sort((a, b) => b.progress - a.progress)[0]
	if (risky) {
		const progress = Math.round(risky.progress * 100)
		local.push({
			id: 'budget',
			text: tr(
				`Budget “${risky.budget.name}” is at ${progress}%`,
				`ميزانية «${risky.budget.name}» عند ${progress}%`,
			),
			isWarning: true,
		})
	}

	const narrative = !isAiDisabled && data?.narrative
		? data.narrative[locale]
		: null

	return (
		<Card>
			<AppText variant="heading">{tr('Insights and forecast', 'الرؤى والتوقعات')}</AppText>
			{available.length > 1 ? (
				<Select
					label={tr('Wallet for insights', 'محفظة الرؤى')}
					value={walletId}
					required
					onChange={setSelected}
					options={available.map((w) => ({
						value: w.id,
						label: `${w.name} (${w.currency})`,
					}))}
				/>
			) : (
				<AppText variant="caption" isMuted>{wallet.name} · {currency}</AppText>
			)}
			{local.map((insight) => (
				<AppText
					key={insight.id}
					style={insight.isWarning ? { color: colors.expense } : undefined}
				>
					{insight.text}
				</AppText>
			))}
			{monthSummary.expense > 0 ? (
				<View style={{ gap: 4 }}>
					<AppText>{tr('This month’s forecast', 'توقعات هذا الشهر')}</AppText>
					<AppText variant="caption" isMuted>
						{tr('Spent so far', 'المصروف حتى الآن')}: {money(monthSummary.expense)}
					</AppText>
					<AppText>
						{tr('Projected month-end spending', 'المصروف المتوقع بنهاية الشهر')}: {money(projected)}
					</AppText>
					<AppText variant="caption" isMuted>
						{tr('Daily average', 'المتوسط اليومي')}: {money(monthSummary.expense / daysElapsed)}
						{' · '}
						{tr('Days remaining', 'الأيام المتبقية')}: {daysInMonth - daysElapsed}
					</AppText>
				</View>
			) : null}
			{top.length > 0 ? (
				<View style={{ gap: 4 }}>
					<AppText>{tr('Top expense categories', 'أكثر تصنيفات المصروفات')}</AppText>
					{top.map(([id, value], index) => {
						const amount = fromMinor(value, currency)
						return (
							<AppText key={id || 'none'} variant="caption">
								{index + 1}. {categoryName(id)} · {money(amount)} · {summary.expense > 0
									? Math.round(amount / summary.expense * 100) : 0}%
							</AppText>
						)
					})}
				</View>
			) : null}
			{local.length === 0 && monthSummary.expense === 0 && top.length === 0 ? (
				<AppText isMuted>
					{tr('No insights for this period yet.', 'لا توجد رؤى لهذه الفترة بعد.')}
				</AppText>
			) : null}

			<AppText>{tr('AI summary', 'ملخص الذكاء الاصطناعي')}</AppText>
			{filters.categoryId ? (
				<AppText variant="caption" isMuted>
					{tr(
						'The AI summary covers all categories in this wallet.',
						'يشمل ملخص الذكاء الاصطناعي جميع التصنيفات في هذه المحفظة.',
					)}
				</AppText>
			) : null}
			{isAiDisabled ? (
				<>
					<AppText isMuted>
						{tr(
							'AI features are disabled for your account.',
							'ميزات الذكاء الاصطناعي معطّلة في حسابك.',
						)}
					</AppText>
					<Button
						label={tr('Open profile', 'فتح الملف الشخصي')}
						variant="ghost"
						onPress={() => f.navigate('profile')}
					/>
				</>
			) : (
				<>
					{error ? (
						<>
							<ErrorText message={isQuota
								? tr('Monthly insights limit reached.', 'وصلت إلى الحد الشهري للرؤى.')
								: error}
							/>
							{data ? (
								<AppText variant="caption" isMuted>
									{tr('Showing saved insights.', 'يتم عرض الرؤى المحفوظة.')}
								</AppText>
							) : null}
						</>
					) : null}
					{narrative ? (
						<>
							<AppText selectable>{narrative}</AppText>
							<AppText variant="caption" isMuted>
								{tr('Generated', 'تاريخ الإنشاء')}: {localizedDate(
									data!.narrative!.generatedAt,
									locale,
								)}
							</AppText>
						</>
					) : (
						<AppText isMuted>
							{isLoading
								? tr('Loading summary…', 'جارٍ تحميل الملخص…')
								: !isOnline
									? tr(
										'No saved AI summary. Connect to generate one.',
										'لا يوجد ملخص محفوظ. اتصل بالإنترنت لإنشاء ملخص.',
									)
									: tr(
										'AI summary is currently unavailable.',
										'ملخص الذكاء الاصطناعي غير متاح حاليًا.',
									)}
						</AppText>
					)}
					{isCapped ? (
						<>
							<AppText variant="caption">
								{tr(
									'You have reached your monthly insights limit.',
									'وصلت إلى الحد الشهري لإنشاء الرؤى.',
								)}
							</AppText>
							<Button
								label={tr('View Pro', 'عرض Pro')}
								variant="secondary"
								onPress={() => f.navigate('pro')}
							/>
						</>
					) : null}
					<Row>
						<Button
							label={narrative
								? tr('Regenerate summary', 'إعادة إنشاء الملخص')
								: tr('Generate summary', 'إنشاء ملخص')}
							variant="secondary"
							isLoading={isLoading}
							isDisabled={!isOnline || isSessionExpired || isCapped}
							onPress={() => void load(true)}
						/>
						{error ? (
							<Button
								label={tr('Retry', 'إعادة المحاولة')}
								variant="ghost"
								isDisabled={!isOnline || isLoading}
								onPress={() => void load(false)}
							/>
						) : null}
					</Row>
					{usage.error && isOnline ? (
						<RemoteState
							isLoading={usage.isLoading}
							error={usage.error}
							hasData={Boolean(usage.data)}
							onRetry={usage.reload}
						/>
					) : null}
				</>
			)}
		</Card>
	)
}

function localizedDate (value: string, locale: string): string {
	const date = new Date(value)
	if (Number.isNaN(date.getTime())) return ''
	try {
		return date.toLocaleString(locale === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US')
	} catch {
		return date.toISOString().slice(0, 16).replace('T', ' ')
	}
}
