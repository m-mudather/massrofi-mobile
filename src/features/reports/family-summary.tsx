import { View } from 'react-native'
import { useText } from '../../i18n/use-text'
import { useI18n } from '../../i18n/i18n-context'
import { formatMoney, fromMinor, toMinor } from '../../lib/money'
import { useFinance, useRemote } from '../../ui/forms'
import { AppText, Button, Card } from '../../ui/primitives'
import { filterTransactions, type Filters, type Range } from './analytics'
import { ProgressBar } from './report-controls'

interface MembersResponse {
	members: Array<{
		id: string
		role: string
		user: { id: string; name?: string | null; email: string }
	}>
}

interface FamilySummaryProps {
	accountId: string
	filters: Filters
	range: Range
	isHidden?: boolean
}

/** Displays locally calculated income and spending for each member of a shared wallet. */
export function FamilySummary ({
	accountId,
	filters,
	range,
	isHidden = false,
}: FamilySummaryProps) {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const wallet = f.find('Account', accountId)
	const members = useRemote<MembersResponse>(
		wallet ? `/api/accounts/${encodeURIComponent(accountId)}/members` : null,
	)
	if (!wallet) return null
	const list = members.data?.members || []

	if (!members.data) {
		if (members.error && wallet.userId !== f.user?.id) {
			return (
				<Card>
					<AppText variant="heading">{tr('Activity by member', 'النشاط حسب العضو')}</AppText>
					<AppText isMuted>
						{f.isOnline
							? members.error
							: tr(
								'Member information is unavailable offline.',
								'معلومات الأعضاء غير متاحة دون اتصال.',
							)}
					</AppText>
					{f.isOnline ? (
						<Button
							label={tr('Retry', 'إعادة المحاولة')}
							variant="ghost"
							onPress={members.reload}
						/>
					) : null}
				</Card>
			)
		}
		return null
	}
	if (list.length <= 1) return null

	const currency = wallet.currency || 'SAR'
	const transactions = filterTransactions(
		f.records,
		{ ...filters, walletId: accountId },
		range,
	)
	const rows = new Map<string, {
		id: string
		name: string
		income: number
		expense: number
		count: number
	}>()
	for (const member of list) {
		if (!member.user) continue
		rows.set(member.user.id, {
			id: member.user.id,
			name: member.user.name || member.user.email,
			income: 0,
			expense: 0,
			count: 0,
		})
	}
	for (const tx of transactions) {
		if (tx.type !== 'INCOME' && tx.type !== 'EXPENSE') continue
		const id = String(tx.userId || '')
		let row = rows.get(id)
		if (!row) {
			row = {
				id,
				name: id === f.user?.id
					? f.user?.name || tr('You', 'أنت')
					: tr('Former member', 'عضو سابق'),
				income: 0,
				expense: 0,
				count: 0,
			}
			rows.set(id, row)
		}
		const amount = toMinor(Number(tx.amount), currency)
		if (tx.type === 'INCOME') row.income += amount
		else row.expense += amount
		row.count += 1
	}
	const sorted = [...rows.values()].sort(
		(a, b) => b.income + b.expense - (a.income + a.expense),
	)
	const max = Math.max(1, ...sorted.map((r) => r.income + r.expense))
	const money = (value: number) => isHidden
		? '••••'
		: formatMoney(fromMinor(value, currency), currency, locale)

	return (
		<Card>
			<AppText variant="heading">
				{tr('Activity by member', 'النشاط حسب العضو')} · {wallet.name}
			</AppText>
			{isHidden ? (
				<AppText isMuted>{tr('Amounts are hidden', 'المبالغ مخفية')}</AppText>
			) : (
				<>
					{sorted.every((r) => r.count === 0) ? (
						<AppText isMuted>
							{tr('No member activity in this period.', 'لا يوجد نشاط للأعضاء في هذه الفترة.')}
						</AppText>
					) : null}
					{sorted.map((row) => (
						<View key={row.id} style={{ gap: 4 }}>
							<AppText>{row.name}</AppText>
							<AppText variant="caption">
								{tr('Expenses', 'المصروفات')}: {money(row.expense)}
							</AppText>
							<AppText variant="caption">
								{tr('Income', 'الدخل')}: {money(row.income)}
							</AppText>
							<AppText variant="caption" isMuted>
								{tr('Transactions', 'العمليات')}: {row.count}
							</AppText>
							<ProgressBar value={(row.income + row.expense) / max} />
						</View>
					))}
				</>
			)}
			{members.error ? (
				<AppText variant="caption" isMuted>
					{tr(
						'Using saved member information.',
						'يتم استخدام معلومات الأعضاء المحفوظة.',
					)}
				</AppText>
			) : null}
		</Card>
	)
}
