import { useMemo, useState } from 'react'
import { Platform, View } from 'react-native'
import * as Print from 'expo-print'
import { queryString } from '../../api/client'
import { useI18n } from '../../i18n/i18n-context'
import { useText } from '../../i18n/use-text'
import { Row, Select, useFinance } from '../../ui/forms'
import { AppText, Button, Card, Field } from '../../ui/primitives'
import { useAppTheme } from '../../ui/theme-context'
import {
	filterTransactions,
	getRange,
	localDay,
	type Filters,
	type Period,
} from './analytics'
import type { ReportFiles } from './files'
import { buildCsv, buildReportHtml } from './report-content'

/** Maintains report filters and validates custom date ranges. */
export function useReportFilters () {
	const f = useFinance()
	const tr = useText()
	const [period, setPeriod] = useState<Period>('thisMonth')
	const [walletId, setWallet] = useState(f.walletId || '')
	const [bankAccountId, setBank] = useState('')
	const [categoryId, setCategory] = useState('')
	const [customFrom, setCustomFrom] = useState(() => {
		const d = new Date()
		d.setDate(1)
		return localDay(d)
	})
	const [customTo, setCustomTo] = useState(() => localDay(new Date()))
	const [now, setNow] = useState(() => new Date())

	const wallets = f.records.Account
	const isWalletMissing = Boolean(
		walletId && !wallets.some((w) => w.id === walletId),
	)
	const banks = f.records.BankAccount.filter(
		(b) => (!walletId || b.accountId === walletId) &&
			wallets.some((w) => w.id === b.accountId),
	)
	const isBankMissing = Boolean(
		bankAccountId && !banks.some((b) => b.id === bankAccountId),
	)
	const range = useMemo(
		() => getRange(period, now, customFrom, customTo),
		[period, now, customFrom, customTo],
	)
	const filters: Filters = useMemo(
		() => ({ walletId, bankAccountId, categoryId }),
		[walletId, bankAccountId, categoryId],
	)
	const periods: Array<{ value: Period; label: string }> = [
		{ value: 'thisMonth', label: tr('This month', 'هذا الشهر') },
		{ value: 'lastMonth', label: tr('Last month', 'الشهر الماضي') },
		{ value: 'last7', label: tr('Last 7 days', 'آخر 7 أيام') },
		{ value: 'last30', label: tr('Last 30 days', 'آخر 30 يومًا') },
		{ value: 'thisYear', label: tr('This year', 'هذه السنة') },
		{ value: 'custom', label: tr('Custom range', 'فترة مخصصة') },
	]
	return {
		period,
		setPeriod,
		periods,
		periodLabel: periods.find((p) => p.value === period)?.label || '',
		filters,
		range,
		now,
		refresh: () => setNow(new Date()),
		customFrom,
		customTo,
		setCustomFrom,
		setCustomTo,
		isUnavailable: isWalletMissing || isBankMissing,
		setWallet: (value: string) => {
			setWallet(value)
			setBank('')
		},
		setBank,
		setCategory,
	}
}

export type ReportFilterState = ReturnType<typeof useReportFilters>

/** Displays period, wallet, bank, and category filters. */
export function FilterControls ({ state }: { state: ReportFilterState }) {
	const f = useFinance()
	const tr = useText()
	const { filters } = state
	return (
		<Card>
			<Select
				label={tr('Period', 'الفترة')}
				value={state.period}
				required
				options={state.periods}
				onChange={(value) => state.setPeriod(value as Period)}
			/>
			{state.period === 'custom' ? (
				<>
					<Field
						label={tr('From', 'من')}
						value={state.customFrom}
						onChangeText={state.setCustomFrom}
						placeholder="YYYY-MM-DD"
						isLtr
					/>
					<Field
						label={tr('To', 'إلى')}
						value={state.customTo}
						onChangeText={state.setCustomTo}
						placeholder="YYYY-MM-DD"
						isLtr
					/>
					{!state.range ? (
						<ErrorText message={tr(
							'Enter valid dates (YYYY-MM-DD), with the end on or after the start.',
							'أدخل تواريخ صحيحة (YYYY-MM-DD)، بحيث يكون تاريخ النهاية مساويًا لتاريخ البداية أو بعده.',
						)} />
					) : null}
				</>
			) : null}
			<Select
				label={tr('Wallet', 'المحفظة')}
				value={filters.walletId}
				required
				onChange={state.setWallet}
				options={[
					{ value: '', label: tr('All wallets', 'جميع المحافظ') },
					...f.records.Account.map((w) => ({
						value: w.id,
						label: `${w.name} (${w.currency})${w.isArchived
							? tr(' — archived', ' — مؤرشفة') : ''}`,
					})),
				]}
			/>
			<Select
				label={tr('Bank account', 'الحساب البنكي')}
				value={filters.bankAccountId}
				required
				onChange={state.setBank}
				options={[
					{ value: '', label: tr('All bank accounts', 'جميع الحسابات') },
					...f.records.BankAccount
						.filter((b) => !filters.walletId || b.accountId === filters.walletId)
						.map((b) => ({
							value: b.id,
							label: filters.walletId
								? String(b.name)
								: `${b.name} — ${f.name(f.find('Account', b.accountId))}`,
						})),
				]}
			/>
			<Select
				label={tr('Category', 'التصنيف')}
				value={filters.categoryId}
				required
				onChange={state.setCategory}
				options={[
					{ value: '', label: tr('All categories', 'جميع التصنيفات') },
					...f.records.Category.map((c) => ({
						value: c.id,
						label: `${f.name(c)} (${c.type === 'INCOME'
							? tr('Income', 'دخل') : tr('Expense', 'مصروف')})`,
					})),
				]}
			/>
			{state.isUnavailable ? (
				<ErrorText message={tr(
					'The selected wallet or bank is no longer available. Choose another filter.',
					'المحفظة أو الحساب المحدد لم يعد متاحًا. اختر عامل تصفية آخر.',
				)} />
			) : null}
		</Card>
	)
}

/** Displays an accessible error message. */
export function ErrorText ({ message }: { message: string }) {
	const { colors } = useAppTheme()
	return (
		<AppText accessibilityRole="alert" style={{ color: colors.danger }}>
			{message}
		</AppText>
	)
}

/** Displays a horizontal progress bar. */
export function ProgressBar ({
	value,
	color,
}: {
	value: number
	color?: string
}) {
	const { colors } = useAppTheme()
	const percent = Math.max(0, Math.min(100, Number.isFinite(value) ? value * 100 : 0))
	return (
		<View
			accessibilityRole="progressbar"
			accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }}
			style={{
				height: 7,
				borderRadius: 4,
				backgroundColor: colors.border,
				overflow: 'hidden',
			}}
		>
			<View
				style={{
					width: `${percent}%`,
					height: '100%',
					backgroundColor: color || colors.primary,
				}}
			/>
		</View>
	)
}

/** Shows operation errors and status messages. */
export function FileStatus ({ files }: { files: ReportFiles }) {
	return (
		<>
			{files.error ? <Card><ErrorText message={files.error} /></Card> : null}
			{files.notice ? (
				<Card>
					<AppText accessibilityLiveRegion="polite">{files.notice}</AppText>
				</Card>
			) : null}
		</>
	)
}

/** Lists previously generated files so they can be shared again offline. */
export function SavedFiles ({ files }: { files: ReportFiles }) {
	const tr = useText()
	const [isExpanded, setIsExpanded] = useState(false)
	if (!files.files.length) return null
	const visible = isExpanded ? files.files : files.files.slice(0, 3)
	return (
		<Card>
			<AppText variant="heading">{tr('Saved files', 'الملفات المحفوظة')}</AppText>
			<AppText variant="caption" isMuted>
				{tr(
					'These temporary files can be shared offline and are removed when you sign out.',
					'يمكن مشاركة هذه الملفات المؤقتة دون اتصال، وتُحذف عند تسجيل الخروج.',
				)}
			</AppText>
			{visible.map((file) => (
				<View key={file.uri} style={{ gap: 4 }}>
					<AppText>{file.name}</AppText>
					<Row>
						<Button
							label={tr('Share', 'مشاركة')}
							variant="secondary"
							isDisabled={Boolean(files.busy)}
							onPress={() => void files.run(`share:${file.uri}`, () => files.share(file))}
						/>
						<Button
							label={tr('Delete', 'حذف')}
							variant="ghost"
							isDisabled={Boolean(files.busy)}
							onPress={() => void files.run('delete', async () => files.remove(file))}
						/>
					</Row>
				</View>
			))}
			{files.files.length > 3 ? (
				<Button
					label={isExpanded
						? tr('Show fewer', 'عرض أقل')
						: `${tr('Show all', 'عرض الكل')} (${files.files.length})`}
					variant="ghost"
					onPress={() => setIsExpanded(!isExpanded)}
				/>
			) : null}
		</Card>
	)
}

/** Exports filtered transactions as Excel, CSV, or PDF. */
export function ExportPanel ({
	state,
	files,
	isHidden = false,
}: {
	state: ReportFilterState
	files: ReportFiles
	isHidden?: boolean
}) {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const [pdfLocale, setPdfLocale] = useState<'ar' | 'en' | ''>('')
	const language = pdfLocale || locale
	const { filters, range } = state
	const transactions = useMemo(
		() => range && !state.isUnavailable
			? filterTransactions(f.records, filters, range)
			: [],
		[f.records, filters, range, state.isUnavailable],
	)
	const isDisabled = Boolean(files.busy) || !range || state.isUnavailable

	const excel = () => void files.run('excel', async () => {
		if (!range) return
		files.requireOnline()
		const path = `/api/exports/transactions${queryString({
			accountId: filters.walletId,
			from: range.from,
			to: range.to,
		})}`
		const file = await files.download(
			path,
			`transactions-${localDay(new Date())}.xlsx`,
		)
		await files.share(file)
	})

	const csv = () => void files.run('csv', async () => {
		if (!transactions.length) {
			files.setNotice(tr('No transactions to export.', 'لا توجد عمليات لتصديرها.'))
			return
		}
		const file = await files.write(
			`transactions-${localDay(new Date())}.csv`,
			buildCsv(f.records, transactions, locale),
		)
		await files.share(file)
	})

	const pdf = (isPrinting: boolean) => void files.run(
		isPrinting ? 'print' : 'pdf',
		async () => {
			if (!range) return
			if (!transactions.length) {
				files.setNotice(tr(
					'No transactions to include in the report.',
					'لا توجد عمليات لإضافتها إلى التقرير.',
				))
				return
			}
			const periodLabel = language === locale
				? state.periodLabel
				: ({
					thisMonth: ['This month', 'هذا الشهر'],
					lastMonth: ['Last month', 'الشهر الماضي'],
					last7: ['Last 7 days', 'آخر 7 أيام'],
					last30: ['Last 30 days', 'آخر 30 يومًا'],
					thisYear: ['This year', 'هذه السنة'],
					custom: ['Custom range', 'فترة مخصصة'],
				}[state.period][language === 'ar' ? 1 : 0])
			const html = buildReportHtml({
				records: f.records,
				transactions,
				filters,
				range,
				periodLabel,
				locale: language,
				isHidden,
			})
			if (isPrinting) {
				files.assertUser()
				await Print.printAsync({ html })
			} else if (Platform.OS === 'web') {
				await Print.printAsync({ html })
			} else {
				const file = await files.createPdf(html)
				await files.share(file)
			}
		},
	)

	const hasExtraFilters = Boolean(filters.bankAccountId || filters.categoryId)

	return (
		<Card>
			<AppText variant="heading">{tr('Export and print', 'التصدير والطباعة')}</AppText>
			<AppText variant="caption" isMuted>
				{tr(
					'The server Excel export includes transactions you created in the selected period and wallet.',
					'يتضمن تصدير Excel من الخادم العمليات التي أنشأتها في الفترة والمحفظة المحددتين.',
				)}
			</AppText>
			{hasExtraFilters ? (
				<AppText variant="caption">
					{tr(
						'The server Excel export does not apply bank or category filters. Use CSV or PDF to apply every filter.',
						'لا يطبّق تصدير Excel من الخادم تصفية الحساب أو التصنيف. استخدم CSV أو PDF لتطبيق جميع عوامل التصفية.',
					)}
				</AppText>
			) : null}
			{!filters.walletId && f.records.Account.length > 1 ? (
				<AppText variant="caption" isMuted>
					{tr(
						'The server Excel file does not include a currency column. Select one wallet or use CSV when you need currencies identified.',
						'لا يحتوي ملف Excel من الخادم على عمود للعملة. اختر محفظة واحدة أو استخدم CSV لتحديد العملات.',
					)}
				</AppText>
			) : null}
			{f.view.queue.length > 0 ? (
				<AppText variant="caption" isMuted>
					{tr(
						'Server exports may omit changes that have not synchronized.',
						'قد لا يتضمن تصدير الخادم التغييرات التي لم تتم مزامنتها.',
					)}
				</AppText>
			) : null}
			<Button
				label={tr('Export Excel and share', 'تصدير Excel ومشاركته')}
				onPress={excel}
				isLoading={files.busy === 'excel'}
				isDisabled={
					isDisabled || !f.isOnline || f.isSessionExpired
				}
			/>
			<Button
				label={tr('Export filtered CSV', 'تصدير CSV مصفّى')}
				variant="secondary"
				onPress={csv}
				isLoading={files.busy === 'csv'}
				isDisabled={isDisabled || isHidden}
			/>
			<Select
				label={tr('PDF language', 'لغة PDF')}
				value={language}
				required
				onChange={(value) => setPdfLocale(value === 'ar' ? 'ar' : 'en')}
				options={[
					{ value: 'ar', label: 'العربية' },
					{ value: 'en', label: 'English' },
				]}
			/>
			<Row>
				<Button
					label={tr('Save PDF and share', 'حفظ PDF ومشاركته')}
					variant="secondary"
					onPress={() => pdf(false)}
					isLoading={files.busy === 'pdf'}
					isDisabled={isDisabled}
				/>
				<Button
					label={tr('Print', 'طباعة')}
					variant="ghost"
					onPress={() => pdf(true)}
					isLoading={files.busy === 'print'}
					isDisabled={isDisabled}
				/>
			</Row>
			<AppText variant="caption" isMuted>
				{tr(
					'CSV and PDF use data saved on this device, including offline changes.',
					'يستخدم CSV وPDF البيانات المحفوظة على هذا الجهاز، بما فيها التغييرات دون اتصال.',
				)}
			</AppText>
		</Card>
	)
}
