import { I18nManager, Platform } from 'react-native'
import { registerRootComponent } from 'expo'
import App from './App'

// The language context controls layout direction, allowing immediate
// switching between Arabic and English without restarting the app.
if (Platform.OS !== 'web') {
	I18nManager.allowRTL(true)
	I18nManager.forceRTL(false)
}

registerRootComponent(App)
