import { LinearGradient } from 'expo-linear-gradient'
import { ScrollView } from 'react-native'
import { fonts } from './theme'
import { useState } from 'react'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Pressable, View } from 'react-native'
import { useText } from '../i18n/use-text'
import { AppText } from './primitives'
import { useAppTheme } from './theme-context'

const icons = [
	['wallet', 'Wallet', 'محفظة'], ['cash', 'Cash', 'نقدي'], ['card', 'Card', 'بطاقة'],
	['home', 'Home', 'المنزل'], ['briefcase', 'Work', 'العمل'], ['airplane', 'Travel', 'السفر'],
	['car', 'Car', 'السيارة'], ['cart', 'Shopping', 'التسوّق'], ['restaurant', 'Food', 'الطعام'],
	['school', 'Education', 'التعليم'], ['heart', 'Health', 'الصحة'], ['gift', 'Gifts', 'الهدايا'],
	['people', 'Family', 'العائلة'], ['business', 'Bank', 'بنك'], ['trending-up', 'Investment', 'الاستثمار'],
	['diamond', 'Savings', 'الادخار'],
] as const

const groups = [
	{ name: ['Daily spending', 'المصروفات اليومية'], icons: [
		['restaurant', 'Food', 'طعام'], ['cafe', 'Coffee', 'قهوة'], ['fast-food', 'Meals', 'وجبات'], ['pizza', 'Pizza', 'بيتزا'],
		['cart', 'Groceries', 'بقالة'], ['bag', 'Shopping', 'تسوّق'], ['shirt', 'Clothing', 'ملابس'], ['pricetag', 'Other', 'أخرى'],
	] },
	{ name: ['Home and family', 'البيت والعائلة'], icons: [
		['home', 'Housing', 'سكن'], ['flash', 'Electricity', 'كهرباء'], ['water', 'Water', 'مياه'], ['call', 'Phone', 'هاتف'],
		['wifi', 'Internet', 'إنترنت'], ['people', 'Family', 'عائلة'], ['heart', 'Health', 'صحة'], ['medkit', 'Medicine', 'دواء'],
	] },
	{ name: ['Transport and travel', 'المواصلات والسفر'], icons: [
		['car', 'Car', 'سيارة'], ['bus', 'Bus', 'حافلة'], ['train', 'Train', 'قطار'], ['airplane', 'Flight', 'طيران'],
	] },
	{ name: ['Education and leisure', 'التعليم والترفيه'], icons: [
		['book', 'Books', 'كتب'], ['school', 'Education', 'تعليم'], ['film', 'Movies', 'سينما'], ['game-controller', 'Games', 'ألعاب'],
		['football', 'Sports', 'رياضة'], ['repeat', 'Subscriptions', 'اشتراكات'], ['hand-left', 'Charity', 'صدقة'], ['ellipsis-horizontal', 'Other', 'متفرقات'],
	] },
	{ name: ['Income and investments', 'الإيرادات والاستثمار'], icons: [
		['wallet', 'Salary', 'راتب'], ['briefcase', 'Work', 'عمل'], ['trending-up', 'Investment', 'استثمار'], ['gift', 'Gift', 'هدية'],
		['cash', 'Cash', 'نقدي'], ['business', 'Business', 'أعمال'], ['laptop', 'Freelance', 'عمل حر'], ['add-circle', 'Other income', 'دخل آخر'],
	] },
	{ name: ['Payments and savings', 'المدفوعات والادخار'], icons: [
		['card', 'Card', 'بطاقة'], ['diamond', 'Savings', 'ادخار'], ['arrow-up', 'Payment', 'سداد'], ['arrow-down', 'Received', 'تحصيل'],
	] },
] as const
const allIcons = groups.flatMap(group => [...group.icons])

const palette = [
	['#08775D', 'Emerald', 'زمردي'], ['#087C89', 'Teal', 'فيروزي'],
	['#2563CB', 'Blue', 'أزرق'], ['#4846BA', 'Indigo', 'نيلي'],
	['#773FC0', 'Purple', 'بنفسجي'], ['#AC347F', 'Magenta', 'أرجواني'],
	['#C03255', 'Rose', 'وردي'], ['#BC4034', 'Red', 'أحمر'],
	['#B54C13', 'Orange', 'برتقالي'], ['#926300', 'Gold', 'ذهبي'],
	['#507623', 'Olive', 'زيتوني'], ['#43556D', 'Slate', 'رمادي مزرق'],
] as const

export const walletDefaults = { icon: icons[0][0], color: palette[0][0] }

type Appearance = { icon?: string | null; color?: string | null; bank?: boolean }

export function WalletBadge ({ icon, color, bank }: Appearance) {
	const glyph = allIcons.find(([id]) => id === icon)?.[0] ?? (bank ? 'card' : 'wallet')
	const backgroundColor = color && /^#[0-9a-f]{6}$/i.test(color) ? color : walletDefaults.color
	const [r, g, b] = [1, 3, 5].map(i => parseInt(backgroundColor.slice(i, i + 2), 16))
	const ink = r * 299 + g * 587 + b * 114 > 145000 ? '#102638' : '#ffffff'
	return (
		<View style={{ padding: 11, backgroundColor, borderRadius: 15 }}>
			<Ionicons name={glyph} size={24} color={ink} />
		</View>
	)
}

const presets = [
	['wallet', '#08775D', 'Personal', 'شخصية'],
	['home', '#2563CB', 'Household', 'المنزل'],
	['briefcase', '#4846BA', 'Work', 'العمل'],
	['airplane', '#B54C13', 'Travel', 'السفر'],
	['diamond', '#773FC0', 'Savings', 'الادخار'],
] as const

interface PickerProps extends Appearance {
	categoryType?: string
	onInherit?: () => void
	name: string
	currency?: string
	onIcon: (value: string) => void
	onColor: (value: string) => void
}

export function WalletAppearance ({ name, currency, icon, color, bank, onIcon, onColor, categoryType, onInherit }: PickerProps) {
	const { colors } = useAppTheme()
	const tr = useText()
	const sections = categoryType
		? (categoryType === 'INCOME' || categoryType === 'DEBT_RECEIVE' ? [...groups.slice(4), ...groups.slice(0, 4)] : groups)
		: [{ name: ['Icon', 'الأيقونة'], icons }]
	const selectedIcon = icon || (bank ? 'card' : walletDefaults.icon)
	const [customize, setCustomize] = useState(false)
	const [sectionName, setSectionName] = useState('')
	const section = sections.find(s => s.name[0] === sectionName)
		|| sections.find(s => s.icons.some(([id]) => id === selectedIcon)) || sections[0]
	const selectedColor = color?.toUpperCase() || walletDefaults.color
	return (
		<View style={{ gap: 12 }}>
			{categoryType ? (
				<View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12,
					backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border }}>
					<WalletBadge icon={icon} color={color} />
					<AppText variant="heading" numberOfLines={1} style={{ flex: 1 }}>{name.trim() || tr('Category', 'التصنيف')}</AppText>
				</View>
			) : (
				<>
					<LinearGradient colors={[/^#[a-f0-9]{6}$/i.test(selectedColor) ? selectedColor : walletDefaults.color, '#102739']}
						start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
						style={{ padding: 18, borderRadius: 24, overflow: 'hidden', gap: 16 }}>
						<View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: '#08182642' }} />
						{[108, 158, 208].map(size => (
							<View key={size} style={{ position: 'absolute', width: size, height: size, end: 24 - size / 2, bottom: 14 - size / 2,
								borderRadius: size, borderWidth: 1, borderColor: '#FFFFFF40' }} />
						))}
						<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
							<WalletBadge icon={icon} color={color} bank={bank} />
							<AppText style={{ color: 'white', fontFamily: fonts.semibold }}>{currency}</AppText>
						</View>
						<AppText variant="title" numberOfLines={1} style={{ color: 'white' }}>
							{name.trim() || (bank ? tr('My account', 'حسابي') : tr('My wallet', 'محفظتي'))}
						</AppText>
					</LinearGradient>
					<ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
						contentContainerStyle={{ gap: 8 }}>
						{presets.map(([glyph, hex, en, ar]) => {
							const active = selectedIcon === glyph && selectedColor === hex
							return (
								<Pressable key={glyph} accessibilityRole="button" accessibilityState={{ selected: active }}
									onPress={() => { onIcon(glyph); onColor(hex) }}
									style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 46, paddingHorizontal: 14,
										borderRadius: 18, borderWidth: 1, borderColor: active ? colors.primary : colors.border,
										backgroundColor: active ? colors.primarySoft : colors.surface }}>
									<Ionicons name={glyph} size={18} color={active ? colors.primaryInk : colors.muted} />
									<AppText variant="caption">{tr(en, ar)}</AppText>
								</Pressable>
							)
						})}
					</ScrollView>
					<Pressable accessibilityRole="button" accessibilityState={{ expanded: customize }} onPress={() => setCustomize(!customize)}
						style={{ flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 46 }}>
						<Ionicons name="color-palette-outline" color={colors.primary} size={23} />
						<AppText style={{ flex: 1 }}>{tr('Customize icon and color', 'تخصيص الأيقونة واللون')}</AppText>
						<Ionicons name={customize ? 'chevron-up' : 'chevron-down'} color={colors.muted} size={18} />
					</Pressable>
				</>
			)}
			{(categoryType || customize) && <>
			{onInherit && <Pressable accessibilityRole="button" onPress={onInherit} style={{ paddingVertical: 10 }}>
				<AppText style={{ color: colors.primary }}>{tr('Use parent icon and color', 'استخدام أيقونة ولون القسم الرئيسي')}</AppText>
			</Pressable>}
			{categoryType && (
				<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
					{sections.map(group => (
						<Pressable key={group.name[0]} accessibilityRole="button" accessibilityState={{ selected: group === section }}
							onPress={() => setSectionName(group.name[0])}
							style={{ paddingHorizontal: 12, minHeight: 44, justifyContent: 'center', borderRadius: 16,
								backgroundColor: group === section ? colors.primary : colors.primarySoft }}>
							<AppText variant="caption" style={{ color: group === section ? colors.onPrimary : colors.primaryInk }}>
								{tr(group.name[0], group.name[1])}
							</AppText>
						</Pressable>
					))}
				</View>
			)}
			<View key={section.name[0]} style={{ gap: 8 }}>
				<AppText>{tr(section.name[0], section.name[1])}</AppText>
				<View accessibilityRole="radiogroup" accessibilityLabel={tr('Icon', 'الأيقونة')}
					style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, justifyContent: 'space-between' }}>
					{section.icons.map(([id, en, ar]) => {
						const checked = id === selectedIcon
						return (
							<Pressable key={id} accessibilityRole="radio" accessibilityLabel={tr(en, ar)}
								accessibilityState={{ checked }} onPress={() => onIcon(id)}
								style={({ pressed }) => ({ width: '23%', height: 48, alignItems: 'center', justifyContent: 'center',
									borderRadius: 15, borderWidth: checked ? 2 : 1, opacity: pressed ? 0.65 : 1,
									borderColor: checked ? colors.primary : colors.border,
									backgroundColor: checked ? colors.primarySoft : colors.surface })}>
								<Ionicons name={id} size={23} color={checked ? colors.primaryInk : colors.muted} />
							</Pressable>
						)
					})}
				</View>
			</View>
			<AppText>{tr('Color', 'اللون')}</AppText>
			<View accessibilityRole="radiogroup" accessibilityLabel={tr('Color', 'اللون')}
				style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, justifyContent: 'space-between' }}>
				{palette.map(([hex, en, ar]) => {
					const checked = hex === selectedColor
					return (
						<Pressable key={hex} accessibilityRole="radio" accessibilityLabel={tr(en, ar)}
							accessibilityState={{ checked }} onPress={() => onColor(hex)}
							style={{ width: '23%', minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
							<View style={{ padding: 3, borderRadius: 24, borderWidth: 2, borderColor: checked ? colors.text : 'transparent' }}>
								<View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: hex, alignItems: 'center', justifyContent: 'center' }}>
									{checked && <Ionicons name="checkmark" color="white" size={24} />}
								</View>
							</View>
						</Pressable>
					)
				})}
			</View>
			</>}
		</View>
	)
}
