import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useI18n } from '../../i18n/i18n-context'
import { useText } from '../../i18n/use-text'
import { formatMoney } from '../../lib/money'
import { AppText, Card } from '../../ui/primitives'
import { fonts } from '../../ui/theme'
import { useAppTheme } from '../../ui/theme-context'
import { percentChange, type CurrencyReport } from './analytics'

export function SummaryCard ({ report }: { report: CurrencyReport }) {
	const { colors } = useAppTheme()
	const { locale } = useI18n()
	const tr = useText()
	const [expanded, setExpanded] = useState(false)
	const { currency, summary, previous } = report
	const money = (value: number) => formatMoney(value, currency, locale)
	const labels = { income: tr('Income', 'الدخل'), expense: tr('Expenses', 'المصروفات'), net: tr('Net cash flow', 'صافي الفترة') }
	return (
		<View style={{ gap: 10 }}>
			<LinearGradient colors={['#0B6358', '#103746', '#13283B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
				style={{ padding: 20, gap: 12, borderRadius: 26, overflow: 'hidden' }}>
				{[100, 162, 224].map(size => (
					<View key={size} style={{ position: 'absolute', width: size, height: size, end: -size / 2, top: 32 - size / 2,
						borderRadius: size, borderWidth: 1, borderColor: '#99FFDB2B' }} />
				))}
				<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
					<AppText style={{ color: '#C3E9DF' }}>{labels.net}</AppText>
					<AppText variant="caption" style={{ color: '#fff', fontFamily: fonts.semibold }}>{currency}</AppText>
				</View>
				<AppText variant="title" numberOfLines={1} adjustsFontSizeToFit style={{ color: '#fff', fontSize: 32, lineHeight: 46 }}>
					{money(summary.net)}
				</AppText>
				<View style={{ flexDirection: 'row', gap: 10, paddingTop: 12, borderTopWidth: 1, borderColor: '#FFFFFF28' }}>
					{(['income', 'expense'] as const).map(key => (
						<View key={key} style={{ flex: 1, gap: 4 }}>
							<View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
								<Ionicons name={key === 'income' ? 'arrow-down-circle' : 'arrow-up-circle'} size={19}
									color={key === 'income' ? '#7DF2C8' : '#FFB297'} />
								<AppText variant="caption" style={{ color: '#E3F0F1' }}>{labels[key]}</AppText>
							</View>
							<AppText numberOfLines={1} adjustsFontSizeToFit style={{ color: 'white', fontFamily: fonts.semibold }}>
								{money(summary[key])}
							</AppText>
						</View>
					))}
				</View>
			</LinearGradient>
			<Card>
				<View style={{ flexDirection: 'row', gap: 12 }}>
					<View style={{ flex: 1 }}>
						<AppText variant="caption" isMuted>{tr('Daily spending', 'متوسط الصرف اليومي')}</AppText>
						<AppText variant="heading" numberOfLines={1} adjustsFontSizeToFit>{money(summary.avgDailyExpense)}</AppText>
					</View>
					<View style={{ flex: 1, borderStartWidth: 1, borderColor: colors.border, paddingStart: 16 }}>
						<AppText variant="caption" isMuted>{tr('Savings rate', 'معدل الادخار')}</AppText>
						<AppText variant="heading" style={{ color: summary.net < 0 ? colors.expense : colors.income }}>
							{summary.income ? Math.round(summary.savingsRate * 100) + '%' : '—'}
						</AppText>
					</View>
				</View>
				<Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}
					style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, borderTopWidth: 1, borderColor: colors.border, gap: 8 }}>
					<Ionicons name="git-compare-outline" size={20} color={colors.primary} />
					<AppText style={{ flex: 1, color: colors.primaryInk }}>{tr('Compare with previous period', 'مقارنة بالفترة السابقة')}</AppText>
					<Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={17} color={colors.muted} />
				</Pressable>
				{expanded && (['income', 'expense', 'net'] as const).map(key => {
					const change = Math.round(percentChange(summary[key], previous[key]))
					const good = key === 'expense' ? change < 0 : change > 0
					return (
						<View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
							<AppText style={{ flexGrow: 1 }}>{labels[key]}</AppText>
							<AppText isMuted>{money(previous[key])}</AppText>
							<AppText variant="caption" style={{ color: !change || !previous[key] ? colors.muted : good ? colors.income : colors.expense }}>
								{!previous[key] && summary[key] ? '—' : (change > 0 ? '↑ ' : change < 0 ? '↓ ' : '') + Math.abs(change) + '%'}
							</AppText>
						</View>
					)
				})}
			</Card>
		</View>
	)
}
