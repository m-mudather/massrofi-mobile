import { ScrollContext, useValidationFocus } from './validation-focus'
import Ionicons from '@expo/vector-icons/Ionicons'
import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import {
	ActivityIndicator,
	KeyboardAvoidingView,
	Modal,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
	type TextInputProps,
	type TextProps,
	type ViewProps,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useI18n } from '../i18n/i18n-context'
import { isolateLtr } from '../i18n/translations'
import { fonts, spacing } from './theme'
import { useAppTheme } from './theme-context'

interface AppTextProps extends TextProps {
	variant?: 'title' | 'heading' | 'body' | 'caption'
	isMuted?: boolean
	isCentered?: boolean
}

/** Renders text aligned to the current language. */
export function AppText ({
	variant = 'body',
	isMuted = false,
	isCentered = false,
	style,
	...props
}: AppTextProps) {
	const { colors } = useAppTheme()
	const { direction } = useI18n()
	return (
		<Text
			{...props}
			{...(Platform.OS === 'web' ? { dir: direction } : {})}
			accessibilityRole={
				props.accessibilityRole ??
				(variant === 'title' || variant === 'heading' ? 'header' : undefined)
			}
			style={[
				styles[variant],
				{
					color: isMuted ? colors.muted : colors.text,
					// Native Text mirrors physical right/left when the paragraph is RTL.
					direction,
					textAlign: isCentered ? 'center' : 'start',
					writingDirection: direction,
				},
				style,
			]}
		/>
	)
}

interface ScreenProps {
	children: ReactNode
	title?: string
	onBack?: () => void
	isScrollable?: boolean
}

/** Provides a safe, keyboard-aware screen container. */
export function Screen ({
	children,
	title,
	onBack,
	isScrollable = true,
}: ScreenProps) {
	const { colors } = useAppTheme()
	const { direction, t } = useI18n()
	const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
	const content = useRef<React.ComponentRef<typeof View>>(null)
	const viewport = useMemo(() => ({ scroll, content }), [])
	const header = title || onBack ? (
		<View style={styles.header}>
			{onBack ? (
				<Pressable accessibilityRole="button" accessibilityLabel={t('back')} onPress={onBack}
					style={({ pressed }) => ({
						width: 46, height: 46, alignItems: 'center', justifyContent: 'center',
						borderRadius: 16, backgroundColor: pressed ? colors.primarySoft : colors.surface,
						borderWidth: 1, borderColor: colors.border,
					})}>
					<Ionicons name={direction === 'rtl' ? 'arrow-forward' : 'arrow-back'} size={22} color={colors.primaryInk} />
				</Pressable>
			) : null}
			{title ? <AppText variant="title" style={{ flex: 1 }}>{title}</AppText> : null}
		</View>
	) : null

	return (
		<SafeAreaView
			style={[styles.flex, { backgroundColor: colors.background, direction }]}
		>
			<KeyboardAvoidingView
				style={styles.flex}
				behavior={Platform.OS === 'ios' ? 'padding' : undefined}
			>
				{isScrollable ? (
					<ScrollView
						ref={scroll}
						keyboardShouldPersistTaps="handled"
						keyboardDismissMode="on-drag"
						showsVerticalScrollIndicator={false}
						contentContainerStyle={styles.scroll}
					>
						<View ref={content} collapsable={false} style={styles.content}>
							{header}
							<ScrollContext.Provider value={viewport}>{children}</ScrollContext.Provider>
						</View>
					</ScrollView>
				) : (
					<View style={[styles.flex, styles.content]}>
						{header}
						{children}
					</View>
				)}
			</KeyboardAvoidingView>
		</SafeAreaView>
	)
}

/** Groups related content on a themed surface. */
export function Card ({ children, style, ...props }: ViewProps) {
	const { colors } = useAppTheme()
	return (
		<View
			{...props}
			style={[
				styles.card,
				{ backgroundColor: colors.surface, borderColor: colors.border },
				style,
			]}
		>
			{children}
		</View>
	)
}

interface ButtonProps {
	label: string
	onPress: () => void
	variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
	isDisabled?: boolean
	isLoading?: boolean
	isSelected?: boolean
}

/** Renders an accessible action button with loading and disabled states. */
export function Button ({
	label,
	onPress,
	variant = 'primary',
	isDisabled = false,
	isLoading = false,
	isSelected,
}: ButtonProps) {
	const { colors } = useAppTheme()
	const isFilled = variant === 'primary' || variant === 'danger'
	const backgroundColor = variant === 'primary'
		? colors.primary
		: variant === 'danger'
			? colors.danger
			: variant === 'secondary'
				? colors.primarySoft
				: 'transparent'
	const foreground = isFilled
		? colors.onPrimary
		: colors.primaryInk
	const isBlocked = isDisabled || isLoading

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityState={{
				disabled: isBlocked,
				busy: isLoading,
				...(isSelected === undefined ? {} : { selected: isSelected }),
			}}
			disabled={isBlocked}
			onPress={onPress}
			style={({ pressed }) => [
				styles.button,
				variant === 'ghost' && { paddingHorizontal: 9 },
				isFilled && { minHeight: 52 },
				pressed && { transform: [{ scale: 0.98 }] },
				{ backgroundColor },
				(pressed || isBlocked) && styles.dimmed,
			]}
		>
			{isLoading ? (
				<ActivityIndicator color={foreground} />
			) : (
				<AppText
					isCentered
					style={{ color: foreground, fontFamily: fonts.semibold, flexShrink: 1 }}
				>
					{label}
				</AppText>
			)}
		</Pressable>
	)
}

interface FieldProps extends TextInputProps {
	focusRequest?: object
	label: string
	error?: string
	hint?: string
	isLtr?: boolean
	currencyCode?: string
	allowNegative?: boolean
	leadingIcon?: React.ComponentProps<typeof Ionicons>['name']
	hideLabel?: boolean
}

/** Renders a labeled input with validation and optional password visibility. */
export function Field ({
	focusRequest,
	label,
	error,
	hint,
	isLtr = false,
	currencyCode,
	allowNegative,
	leadingIcon,
	hideLabel,
	secureTextEntry,
	style,
	...props
}: FieldProps) {
	const { colors } = useAppTheme()
	const { isRtl, t } = useI18n()
	const input = useRef<React.ComponentRef<typeof TextInput>>(null)
	const anchor = useValidationFocus(error ? focusRequest : undefined, input, true)
	const [focused, setFocused] = useState(false)
	const [isVisible, setIsVisible] = useState(false)
	const toggleVisibility = () => setIsVisible((value) => !value)
	const isFieldRtl = isRtl && !isLtr
	const icon = leadingIcon || (secureTextEntry ? 'lock-closed-outline' : props.keyboardType === 'email-address' ? 'mail-outline' : null)
	const amount = props.value || ''

	return (
		<View ref={anchor} collapsable={false} style={styles.field}>
			{!hideLabel && <AppText style={styles.label} variant="caption">{label}</AppText>}
			<View
				style={[
					styles.inputRow,
					currencyCode && { paddingHorizontal: 12, direction: 'ltr', borderRadius: 20 },
					focused && { boxShadow: '0 0 0 3px ' + colors.primary + '20' },
					{
						backgroundColor: colors.surface,
						borderColor: error ? colors.danger : focused ? colors.primary : colors.border,
					},
				]}
			>
				{icon && <Ionicons name={icon} size={20} color={focused ? colors.primary : colors.muted} style={{ marginHorizontal: 10 }} />}
				{allowNegative && (
					<Pressable accessibilityRole="button" accessibilityLabel={isRtl ? 'تغيير إشارة المبلغ' : 'Change amount sign'}
						onPress={() => props.onChangeText?.(amount.startsWith('-') ? amount.slice(1) : '-' + amount)}
						style={{ padding: 10 }}>
						<AppText style={{ color: colors.primary, fontSize: 22 }}>±</AppText>
					</Pressable>
				)}
				<TextInput
					ref={input}
					selectionColor={colors.primary}
					{...(Platform.OS === 'web' ? { dir: isFieldRtl ? 'rtl' : 'ltr' } : {})}
					{...props}
					accessibilityLabel={label}
					onFocus={(event) => { setFocused(true); props.onFocus?.(event) }}
					onBlur={(event) => { setFocused(false); props.onBlur?.(event) }}
					accessibilityHint={error || hint}
					placeholderTextColor={colors.muted}
					secureTextEntry={Boolean(secureTextEntry) && !isVisible}
					style={[
						styles.input,
						currencyCode && { minHeight: 76, fontSize: 30, fontFamily: fonts.semibold, paddingHorizontal: 8, fontVariant: ['tabular-nums'] },
						{
							color: colors.text,
							// Android EditText uses physical gravity, unlike static Text.
							direction: isFieldRtl ? 'rtl' : 'ltr',
							textAlign: Platform.OS === 'android' ? (isFieldRtl ? 'right' : 'left') : 'start',
							writingDirection: isFieldRtl ? 'rtl' : 'ltr',
						},
						style,
					]}
				/>
				{currencyCode ? (
					<View style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: colors.primarySoft }}>
						<AppText style={{ color: colors.primaryInk, fontFamily: fonts.semibold }}>{currencyCode}</AppText>
					</View>
				) : null}
				{secureTextEntry ? (
					<Pressable onPress={toggleVisibility} accessibilityRole="button"
						accessibilityLabel={t(isVisible ? 'hidePassword' : 'showPassword')}
						style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
						<Ionicons name={isVisible ? 'eye-off-outline' : 'eye-outline'} size={21} color={colors.muted} />
					</Pressable>
				) : null}
			</View>
			{error ? (
				<AppText
					variant="caption"
					accessibilityRole="alert"
					style={{ color: colors.danger }}
				>
					{error}
				</AppText>
			) : hint ? (
				<AppText variant="caption" isMuted>{hint}</AppText>
			) : null}
		</View>
	)
}

interface StateMessageProps {
	title: string
	description?: string
	actionLabel?: string
	onAction?: () => void
}

/** Displays an empty or error state with an optional action. */
export function StateMessage ({
	title,
	description,
	actionLabel,
	onAction,
}: StateMessageProps) {
	return (
		<Card>
			<AppText variant="heading" isCentered>{title}</AppText>
			{description ? (
				<AppText isMuted isCentered>{description}</AppText>
			) : null}
			{actionLabel && onAction ? (
				<Button label={actionLabel} onPress={onAction} variant="secondary" />
			) : null}
		</Card>
	)
}

/** Displays a localized loading indicator. */
export function Loading () {
	const { colors } = useAppTheme()
	const { t } = useI18n()
	return (
		<View
			style={[styles.loading, { backgroundColor: colors.background }]}
			accessibilityRole="progressbar"
			accessibilityLabel={t('loading')}
		>
			<ActivityIndicator size="large" color={colors.primary} />
			<AppText isMuted isCentered>{t('loading')}</AppText>
		</View>
	)
}

interface DialogProps {
	isVisible: boolean
	title: string
	children: ReactNode
	onClose: () => void
}

/** Hides native dialog windows while the application is locked. */
export const PrivacyContext = createContext(false)

/** Displays a modal dialog that preserves the current language direction. */
export function Dialog ({ isVisible, title, children, onClose }: DialogProps) {
	const { direction, t } = useI18n()
	const isPrivate = useContext(PrivacyContext)
	const { colors } = useAppTheme()
	return (
		<Modal
			visible={isVisible && !isPrivate}
			transparent
			animationType="slide"
			onRequestClose={onClose}
		>
			<KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.overlay, { direction }]}>
				<Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
				<SafeAreaView edges={['bottom']} accessibilityViewIsModal style={styles.dialog}>
					<Card style={{ borderRadius: 28, paddingTop: 10, flexShrink: 1 }}>
						<View style={{ width: 38, height: 4, backgroundColor: '#82919D', borderRadius: 3, alignSelf: 'center' }} />
						<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
							<AppText variant="heading" style={{ flex: 1 }}>{title}</AppText>
							<Pressable accessibilityRole="button" accessibilityLabel={t('close')} onPress={onClose}
								style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
								<Ionicons name="close" size={24} color={colors.text} />
							</Pressable>
						</View>
						{children}
					</Card>
				</SafeAreaView>
			</KeyboardAvoidingView>
		</Modal>
	)
}

interface MoneyTextProps {
	amount: number
	currency: string
	isHidden?: boolean
}

/** Formats currency and isolates the value in bidirectional text. */
export function MoneyText ({
	amount,
	currency,
	isHidden = false,
}: MoneyTextProps) {
	const { locale } = useI18n()
	const formatted = isHidden
		? `•••• ${currency}`
		: new Intl.NumberFormat(locale === 'ar' ? 'ar-SA' : 'en-US', {
			style: 'currency',
			currency,
		}).format(amount)
	return <AppText>{isolateLtr(formatted)}</AppText>
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	scroll: { flexGrow: 1 },
	content: {
		width: '100%',
		maxWidth: 640,
		alignSelf: 'center',
		paddingHorizontal: 18,
		paddingVertical: 20,
		gap: 14,
	},
	header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
	title: {
		fontFamily: fonts.bold,
		fontSize: 26,
		lineHeight: 42,
	},
	heading: {
		fontFamily: fonts.semibold,
		fontSize: 19,
		lineHeight: 30,
	},
	body: {
		fontFamily: fonts.regular,
		fontSize: 16,
		lineHeight: 26,
	},
	caption: {
		fontFamily: fonts.regular,
		fontSize: 13,
		lineHeight: 22,
	},
	label: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 25 },
	card: {
		borderWidth: StyleSheet.hairlineWidth,
		borderRadius: 22,
		padding: spacing.md,
		gap: 12,
		boxShadow: '0 4px 16px rgba(8,29,47,0.055)',
	},
	button: {
		minHeight: 48,
		paddingHorizontal: spacing.md,
		paddingVertical: spacing.sm,
		borderRadius: 15,
		alignItems: 'center',
		justifyContent: 'center',
	},
	dimmed: { opacity: 0.6 },
	field: { gap: 6 },
	inputRow: {
		flexDirection: 'row',
		alignItems: 'center',
		borderWidth: 1,
		borderRadius: 15,
	},
	input: {
		flex: 1,
		minHeight: 48,
		paddingHorizontal: spacing.md,
		paddingVertical: spacing.sm,
		fontFamily: fonts.regular,
		fontSize: 16,
	},
	loading: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		gap: spacing.md,
	},
	overlay: {
		flex: 1,
		backgroundColor: 'rgba(0,10,22,0.58)',
		justifyContent: 'flex-end',
		alignItems: 'center',
		padding: 10,
	},
	dialog: { width: '100%', maxWidth: 540, maxHeight: '95%' },
})
