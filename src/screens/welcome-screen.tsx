import { useCallback, useState } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import * as WebBrowser from 'expo-web-browser'
import { useNetInfo } from '@react-native-community/netinfo'
import { useI18n } from '../i18n/i18n-context'
import type { Locale } from '../i18n/translations'
import { env } from '../lib/env'
import { AppText, Button, Card, Screen } from '../ui/primitives'
import { spacing } from '../ui/theme'
import {
	useAppTheme,
	type ThemePreference,
} from '../ui/theme-context'

const THEMES: ThemePreference[] = ['light', 'dark', 'system']

/** Initial application screen with language and appearance preferences. */
export function WelcomeScreen () {
	const { locale, setLocale, t, hasStorageError } = useI18n()
	const theme = useAppTheme()
	const network = useNetInfo()
	const [hasLinkError, setHasLinkError] = useState(false)

	const handleArabic = useCallback(() => setLocale('ar'), [setLocale])
	const handleEnglish = useCallback(() => setLocale('en'), [setLocale])

	const openLegal = useCallback(async (page: 'privacy' | 'terms') => {
		setHasLinkError(false)
		try {
			const language: Locale = locale
			await WebBrowser.openBrowserAsync(
				`${env.webUrl}/${language}/${page}`,
			)
		} catch (err) {
			console.warn('Could not open legal page', err)
			setHasLinkError(true)
		}
	}, [locale])

	const handlePrivacy = useCallback(() => {
		void openLegal('privacy')
	}, [openLegal])
	const handleTerms = useCallback(() => {
		void openLegal('terms')
	}, [openLegal])

	return (
		<Screen>
			<View style={styles.hero}>
				<Image
					source={require('../../assets/logo.png')}
					style={styles.logo}
					accessibilityLabel={t('appName')}
				/>
				<AppText variant="title" isCentered>{t('appName')}</AppText>
				<AppText variant="heading" isCentered>{t('tagline')}</AppText>
				<AppText isMuted isCentered>{t('description')}</AppText>
			</View>

			{network.isConnected === false ? (
				<Card>
					<AppText accessibilityRole="alert">{t('offline')}</AppText>
				</Card>
			) : null}

			<Card>
				<AppText variant="heading">{t('language')}</AppText>
				<View style={styles.row}>
					<View style={styles.option}>
						<Button
							label={t('arabic')}
							onPress={handleArabic}
							isSelected={locale === 'ar'}
							variant={locale === 'ar' ? 'primary' : 'secondary'}
						/>
					</View>
					<View style={styles.option}>
						<Button
							label={t('english')}
							onPress={handleEnglish}
							isSelected={locale === 'en'}
							variant={locale === 'en' ? 'primary' : 'secondary'}
						/>
					</View>
				</View>
			</Card>

			<Card>
				<AppText variant="heading">{t('appearance')}</AppText>
				{THEMES.map((preference) => (
					<ThemeOption key={preference} preference={preference} />
				))}
			</Card>

			{hasStorageError || theme.hasStorageError ? (
				<AppText accessibilityRole="alert">{t('saveError')}</AppText>
			) : null}

			<View style={styles.row}>
				<View style={styles.option}>
					<Button
						label={t('privacy')}
						onPress={handlePrivacy}
						variant="ghost"
					/>
				</View>
				<View style={styles.option}>
					<Button
						label={t('terms')}
						onPress={handleTerms}
						variant="ghost"
					/>
				</View>
			</View>
			{hasLinkError ? (
				<AppText accessibilityRole="alert">{t('linkError')}</AppText>
			) : null}
		</Screen>
	)
}

interface ThemeOptionProps {
	preference: ThemePreference
}

function ThemeOption ({ preference }: ThemeOptionProps) {
	const { t } = useI18n()
	const theme = useAppTheme()
	const handlePress = useCallback(() => {
		theme.setPreference(preference)
	}, [theme, preference])
	const isSelected = theme.preference === preference
	return (
		<Button
			label={t(preference)}
			onPress={handlePress}
			isSelected={isSelected}
			variant={isSelected ? 'primary' : 'secondary'}
		/>
	)
}

const styles = StyleSheet.create({
	hero: {
		alignItems: 'center',
		gap: spacing.sm,
		paddingVertical: spacing.lg,
	},
	logo: { width: 96, height: 96 },
	row: { flexDirection: 'row', gap: spacing.sm },
	option: { flex: 1 },
})
