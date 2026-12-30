import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'

interface WidgetsModule {
	update (userId: string, locale: string, summary: string, showAmounts: boolean): void
	clear (): void
	setSecureScreen (enabled: boolean): void
}

export const widgets: WidgetsModule | null = Platform.OS === 'android'
	? requireOptionalNativeModule<WidgetsModule>('MasareefiWidgets')
	: null
