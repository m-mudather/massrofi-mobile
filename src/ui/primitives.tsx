import Ionicons from '@expo/vector-icons/Ionicons'
import { createContext, useContext, useState, type ReactNode } from 'react'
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
						keyboardShouldPersistTaps="handled"
						contentContainerStyle={styles.scroll}
					>
						<View style={styles.content}>
							{header}
							{children}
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
				{ backgroundColor },
				(pressed || isBlocked) && styles.dimmed,
			]}
		>
			{isLoading ? (
				<ActivityIndicator color={foreground} />
			) : (
				<AppText
					isCentered
					style={{ color: foreground, fontFamily: fonts.semibold }}
				>
					{label}
				</AppText>
			)}
		</Pressable>
	)
}

interface FieldProps extends TextInputProps {
	label: string
	error?: string
	hint?: string
	isLtr?: boolean
}

/** Renders a labeled input with validation and optional password visibility. */
export function Field ({
	label,
	error,
	hint,
	isLtr = false,
	secureTextEntry,
	style,
	...props
}: FieldProps) {
	const { colors } = useAppTheme()
	const { isRtl, t } = useI18n()
	const [focused, setFocused] = useState(false)
	const [isVisible, setIsVisible] = useState(false)
	const toggleVisibility = () => setIsVisible((value) => !value)
	const isFieldRtl = isRtl && !isLtr

	return (
		<View style={styles.field}>
			<AppText style={styles.label} variant="caption">{label}</AppText>
			<View
				style={[
					styles.inputRow,
					{
						backgroundColor: colors.surface,
						borderColor: error ? colors.danger : focused ? colors.primary : colors.border,
					},
				]}
			>
				<TextInput
					{...props}
					accessibilityLabel={label}
					onFocus={(event) => { setFocused(true); props.onFocus?.(event) }}
					onBlur={(event) => { setFocused(false); props.onBlur?.(event) }}
					accessibilityHint={error || hint}
					placeholderTextColor={colors.muted}
					secureTextEntry={Boolean(secureTextEntry) && !isVisible}
					style={[
						styles.input,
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
	return (
		<Modal
			visible={isVisible && !isPrivate}
			transparent
			animationType="fade"
			onRequestClose={onClose}
		>
			<View style={[styles.overlay, { direction }]}>
				<View accessibilityViewIsModal style={styles.dialog}>
					<Card>
						<AppText variant="heading">{title}</AppText>
						{children}
						<Button label={t('close')} onPress={onClose} variant="ghost" />
					</Card>
				</View>
			</View>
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
		fontSize: 20,
		lineHeight: 32,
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
		borderWidth: 1,
		borderRadius: 21,
		padding: spacing.md,
		gap: 12,
		boxShadow: '0 3px 10px rgba(6,47,36,0.04)',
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
		backgroundColor: 'rgba(0,0,0,0.5)',
		justifyContent: 'center',
		alignItems: 'center',
		padding: spacing.lg,
	},
	dialog: { width: '100%', maxWidth: 480 },
})
