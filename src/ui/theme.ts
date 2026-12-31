import {
	MD3DarkTheme,
	MD3LightTheme,
	configureFonts,
	type MD3Theme,
} from 'react-native-paper'

export const BRAND_COLOR = '#0a7a5c'

export const spacing = {
	xs: 4,
	sm: 8,
	md: 16,
	lg: 24,
	xl: 32,
} as const

export interface AppColors {
	primary: string
	onPrimary: string
	primarySoft: string
	primaryInk: string
	background: string
	surface: string
	text: string
	muted: string
	border: string
	danger: string
	income: string
	expense: string
}

export const lightColors: AppColors = {
	primary: BRAND_COLOR,
	onPrimary: '#ffffff',
	primarySoft: '#DFF6EF',
	primaryInk: '#044636',
	background: '#F4F7FA',
	surface: '#ffffff',
	text: '#102638',
	muted: '#536879',
	border: '#DCE5EB',
	danger: '#b83328',
	income: '#06794e',
	expense: '#bf4032',
}

export const darkColors: AppColors = {
	primary: '#55DFB4',
	onPrimary: '#07110d',
	primarySoft: '#123D39',
	primaryInk: '#9EF4D9',
	background: '#0A121C',
	surface: '#131F2D',
	text: '#F2F7FB',
	muted: '#A5B7C9',
	border: '#293B4D',
	danger: '#f77970',
	income: '#4ad195',
	expense: '#ff8b80',
}

export const fonts = {
	regular: 'IBMPlexSansArabic_400Regular',
	medium: 'IBMPlexSansArabic_500Medium',
	semibold: 'IBMPlexSansArabic_600SemiBold',
	bold: 'IBMPlexSansArabic_700Bold',
} as const

/** Creates the Paper theme corresponding to the selected color scheme. */
export function createPaperTheme (isDark: boolean): MD3Theme {
	const base = isDark ? MD3DarkTheme : MD3LightTheme
	const colors = isDark ? darkColors : lightColors
	return {
		...base,
		roundness: 3,
		colors: {
			...base.colors,
			primary: colors.primary,
			onPrimary: colors.onPrimary,
			primaryContainer: colors.primarySoft,
			onPrimaryContainer: colors.primaryInk,
			secondary: colors.primary,
			onSecondary: colors.onPrimary,
			secondaryContainer: colors.primarySoft,
			onSecondaryContainer: colors.primaryInk,
			background: colors.background,
			onBackground: colors.text,
			surface: colors.surface,
			onSurface: colors.text,
			onSurfaceVariant: colors.muted,
			outline: colors.border,
			error: colors.danger,
		},
		fonts: configureFonts({
			config: Object.fromEntries(
				Object.keys(base.fonts).map((key) => [
					key,
					{ fontFamily: fonts.regular },
				]),
			),
		}),
	}
}

export const paperThemes = {
	light: createPaperTheme(false),
	dark: createPaperTheme(true),
}
