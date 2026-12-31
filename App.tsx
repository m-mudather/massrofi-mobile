import { Component, useEffect, useState, type ReactNode } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { useFonts } from 'expo-font'
import {
	IBMPlexSansArabic_400Regular,
} from '@expo-google-fonts/ibm-plex-sans-arabic/400Regular'
import {
	IBMPlexSansArabic_500Medium,
} from '@expo-google-fonts/ibm-plex-sans-arabic/500Medium'
import {
	IBMPlexSansArabic_600SemiBold,
} from '@expo-google-fonts/ibm-plex-sans-arabic/600SemiBold'
import {
	IBMPlexSansArabic_700Bold,
} from '@expo-google-fonts/ibm-plex-sans-arabic/700Bold'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { PaperProvider } from 'react-native-paper'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { I18nProvider, useI18n } from './src/i18n/i18n-context'
import { RootNavigator } from './src/screens/root-navigator'
import { AppProvider } from './src/auth/app-context'
import { DeviceProvider } from './src/features/device/device-context'
import { Loading, StateMessage, Screen } from './src/ui/primitives'
import { ThemeProvider, useAppTheme } from './src/ui/theme-context'

void SplashScreen.preventAutoHideAsync().catch(() => undefined)

interface ErrorBoundaryProps {
	children: ReactNode
}

interface ErrorBoundaryState {
	hasError: boolean
}

class ErrorBoundary extends Component<
	ErrorBoundaryProps,
	ErrorBoundaryState
> {
	state: ErrorBoundaryState = { hasError: false }

	static getDerivedStateFromError (): ErrorBoundaryState {
		return { hasError: true }
	}

	componentDidCatch (error: Error) {
		console.error('Application render error', error.name)
		void SplashScreen.hideAsync().catch(() => undefined)
	}

	handleRetry = () => {
		this.setState({ hasError: false })
	}

	render () {
		if (this.state.hasError) {
			return <ErrorFallback onRetry={this.handleRetry} />
		}
		return this.props.children
	}
}

function ErrorFallback ({ onRetry }: { onRetry: () => void }) {
	const { t } = useI18n()
	return (
		<Screen>
			<StateMessage
				title={t('errorTitle')}
				description={t('errorBody')}
				actionLabel={t('retry')}
				onAction={onRetry}
			/>
		</Screen>
	)
}

function Root () {
	const [areFontsLoaded, fontError] = useFonts({
		IBMPlexSansArabic_400Regular,
		IBMPlexSansArabic_500Medium,
		IBMPlexSansArabic_600SemiBold,
		IBMPlexSansArabic_700Bold,
	})
	const { isReady, direction } = useI18n()
	const theme = useAppTheme()
	const [hasFontTimeout, setHasFontTimeout] = useState(false)

	useEffect(() => {
		if (areFontsLoaded || fontError) {
			return
		}
		const timer = setTimeout(() => setHasFontTimeout(true), 2000)
		return () => clearTimeout(timer)
	}, [areFontsLoaded, fontError])

	const isLaunching = !isReady || !theme.isReady ||
		(!areFontsLoaded && !fontError && !hasFontTimeout)

	useEffect(() => {
		if (!isLaunching) {
			void SplashScreen.hideAsync().catch(() => undefined)
		}
	}, [isLaunching])

	return (
		<PaperProvider theme={theme.paperTheme}>
			<View
				{...(Platform.OS === 'web' ? { dir: direction } : {})}
				style={[
					styles.root,
					{ direction, backgroundColor: theme.colors.background },
				]}
			>
				<StatusBar style={theme.isDark ? 'light' : 'dark'} />
				{isLaunching ? (
					<Loading />
				) : (
					<ErrorBoundary>
						<AppProvider>
							<DeviceProvider>
								<RootNavigator />
							</DeviceProvider>
						</AppProvider>
					</ErrorBoundary>
				)}
			</View>
		</PaperProvider>
	)
}

/** Root component that installs application-wide providers. */
export default function App () {
	return (
		<SafeAreaProvider>
			<ThemeProvider>
				<I18nProvider>
					<Root />
				</I18nProvider>
			</ThemeProvider>
		</SafeAreaProvider>
	)
}

const styles = StyleSheet.create({
	root: { flex: 1 },
})
