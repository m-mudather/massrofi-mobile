import { useState } from 'react'
import { Pressable, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useText } from '../i18n/use-text'
import { dateEntry } from '../lib/number-entry'
import { AppText, Field } from './primitives'
import { useAppTheme } from './theme-context'
import { WalletBadge } from './wallet-appearance'
import type { Option } from './forms'
import { fonts } from './theme'

interface QuickProps {
	trigger: React.RefObject<React.ComponentRef<typeof View> | null>
	options: Option[]
	value: string
	onChange: (id: string) => void
	open: () => void
}

export function QuickCategories ({ trigger, options, value, onChange, open }: QuickProps) {
	const { colors } = useAppTheme()
	const tr = useText()
	const top = options.slice(0, 3)
	const selected = options.find(option => option.value === value)
	if (selected && !top.includes(selected)) top[2] = selected
	return (
		<View style={{ gap: 5 }}>
			<View style={{ flexDirection: 'row', gap: 6 }}>
				{top.map(option => {
					const active = value === option.value
					return (
						<Pressable key={option.value} accessibilityRole="button" accessibilityLabel={option.label}
							accessibilityState={{ selected: active }} onPress={() => onChange(active ? '' : option.value)}
							style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 9, borderRadius: 17,
								backgroundColor: active ? colors.primarySoft : colors.surface,
								borderWidth: 1, borderColor: active ? colors.primary : colors.border }}>
							<WalletBadge {...option.badge} />
							<AppText variant="caption" numberOfLines={1} isCentered style={{ maxWidth: '94%', fontFamily: fonts.medium }}>
								{option.label.split(' / ').pop()}
							</AppText>
						</Pressable>
					)
				})}
				<Pressable ref={trigger} focusable accessibilityRole="button" onPress={open}
					style={{ flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: colors.surface, gap: 4 }}>
					<View style={{ padding: 11 }}><Ionicons name="grid-outline" size={24} color={colors.primary} /></View>
					<AppText variant="caption">{tr('All', 'الكل')}</AppText>
				</Pressable>
			</View>
			{selected?.depth ? <AppText variant="caption" isMuted>{selected.label}</AppText> : null}
		</View>
	)
}

export function EntryDate ({ focusRequest, value, onChange, error, label }: {
	focusRequest?: object
	value: string; onChange: (value: string) => void; error?: string; label: string
}) {
	const tr = useText()
	const { colors } = useAppTheme()
	const [custom, setCustom] = useState(false)
	const day = (offset: number) => {
		const d = new Date()
		d.setDate(d.getDate() + offset)
		return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
	}
	const days = [day(0), day(-1)]
	const selected = custom || error || !days.includes(value) ? 2 : days.indexOf(value)
	return (
		<View style={{ gap: 8 }}>
			<View style={{ flexDirection: 'row', gap: 6 }}>
				{[tr('Today', 'اليوم'), tr('Yesterday', 'أمس'), tr('Other date', 'تاريخ آخر')].map((text, i) => (
					<Pressable key={i} accessibilityRole="button" accessibilityState={{ selected: selected === i }}
						onPress={() => { setCustom(i === 2); if (i < 2) onChange(days[i]) }}
						style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
							borderRadius: 14, minHeight: 44, backgroundColor: selected === i ? colors.primarySoft : colors.surface }}>
						{i === 2 && <Ionicons name="calendar-outline" size={16} color={colors.primaryInk} />}
						<AppText variant="caption" isCentered style={{ color: colors.primaryInk, flexShrink: 1 }}>{text}</AppText>
					</Pressable>
				))}
			</View>
			{selected === 2 && <Field focusRequest={focusRequest} label={label} value={value} error={error} isLtr selectTextOnFocus
				placeholder="YYYY-MM-DD" inputMode="numeric" keyboardType="number-pad" onChangeText={text => onChange(dateEntry(text))} />}
		</View>
	)
}
