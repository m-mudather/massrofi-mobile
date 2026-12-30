import { TurboModuleRegistry } from 'react-native'
import { api } from '../api/client'
import { isExpoGo } from '../lib/runtime'

// Metro can report a fatal getEnforcing error during module evaluation.
// Probe the running binary before requiring the SDK, including older dev builds.
export function hasAndroidGoogleSignIn () {
	return !isExpoGo() && TurboModuleRegistry.get('RNGoogleSignin') != null
}

export async function selectGoogleAccount (tr: (en: string, ar: string) => string) {
	if (!hasAndroidGoogleSignIn()) throw new Error(tr(
		'Google sign-in requires an updated Android build. Use email in this version.',
		'الدخول بجوجل يحتاج نسخة أندرويد محدّثة. استخدم البريد الإلكتروني في هذه النسخة.',
	))
	const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ||
		(await api<{ webClientId: string | null }>('/auth/google/config', { auth: false })).webClientId
	if (!webClientId) throw new Error(tr(
		'Google sign-in is unavailable. Please use email.',
		'تسجيل الدخول بجوجل غير متاح حاليًا. استخدم البريد الإلكتروني.',
	))
	const { GoogleSignin, statusCodes } = require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin')
	try {
		GoogleSignin.configure({ webClientId })
		await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true })
		if (GoogleSignin.hasPreviousSignIn()) await GoogleSignin.signOut()
		const result = await GoogleSignin.signIn()
		if (result.type === 'cancelled') return null
		if (result.data.idToken) return result.data.idToken
	} catch (error) {
		const code = (error as { code?: string }).code
		if (code === statusCodes.SIGN_IN_CANCELLED) return null
		if (code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
			throw new Error(tr('Update Google Play services and retry.', 'حدّث خدمات Google Play وحاول مرة أخرى.'))
		}
		if (__DEV__) console.warn('Google sign-in error code', code)
	}
	throw new Error(tr('Could not verify your Google account. Try again or use email.', 'تعذّر التحقق من حساب جوجل. حاول مجددًا أو استخدم البريد الإلكتروني.'))
}
