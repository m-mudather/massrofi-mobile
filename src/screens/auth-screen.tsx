import { fieldMessages, firstInvalid } from '../lib/field-errors'
import { LinearGradient } from 'expo-linear-gradient'
import { storageMode, storageMessage } from '../sync/storage-mode'
import { isExpoGo } from '../lib/runtime'
import { Pressable, ActivityIndicator } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { hasAndroidGoogleSignIn, selectGoogleAccount } from '../auth/google-android'
import { fonts } from '../ui/theme'
import { useEffect, useState } from 'react'
import { Image, Linking, Platform, View } from 'react-native'
import * as Google from 'expo-auth-session/providers/google'
import * as WebBrowser from 'expo-web-browser'
import { api } from '../api/client'
import { useApp } from '../auth/app-context'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { env } from '../lib/env'
import { normalizeNumber } from '../lib/money'
import { errorMessage } from '../ui/forms'
import { AppText, Button, Card, Field, Screen } from '../ui/primitives'
import { useAppTheme } from '../ui/theme-context'

WebBrowser.maybeCompleteAuthSession()

type Mode = 'login' | 'register' | 'forgot' | 'reset' | 'verify' | '2fa'

interface AuthScreenProps {
	initialResetToken?: string
	onResetDone?: () => void
}

const GOOGLE_WEB = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || ''
const GOOGLE_ANDROID = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || ''
const GOOGLE_IOS = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || ''

/** Signs in with Google using an authorization code and PKCE. */
function GoogleSignIn ({
	onResult,
	onError,
}: {
	onResult: (result: any) => Promise<void>
	onError: (message: string) => void
}) {
	const tr = useText()
	const clientId = Platform.OS === 'android'
		? GOOGLE_ANDROID
		: Platform.OS === 'ios'
			? GOOGLE_IOS
			: GOOGLE_WEB
	const reversed = clientId.split('.').reverse().join('.')
	const [request, response, prompt] = Google.useAuthRequest({
		clientId,
		androidClientId: GOOGLE_ANDROID || undefined,
		iosClientId: GOOGLE_IOS || undefined,
		webClientId: GOOGLE_WEB || undefined,
		...(Platform.OS !== 'web'
			? { redirectUri: `${reversed}:/oauthredirect` }
			: {}),
	})

	useEffect(() => {
		if (!response) return
		if (response.type === 'error') {
			onError(response.error?.message || tr('Google sign-in failed', 'فشل تسجيل الدخول عبر Google'))
			return
		}
		if (response.type !== 'success') return
		const idToken = response.authentication?.idToken || response.params.id_token
		if (!idToken) {
			onError(tr('Google did not return an identity token', 'لم تُرجع Google رمز الهوية'))
			return
		}
		void api('/auth/google', {
			method: 'POST',
			auth: false,
			json: { idToken },
		}).then(onResult).catch((err: unknown) => onError(errorMessage(err)))
		// Only a new OAuth response should trigger another sign-in.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [response])

	return (
		<Button
			label={tr('Continue with Google', 'المتابعة باستخدام Google')}
			variant="secondary"
			isDisabled={!request}
			onPress={() => {
				void prompt().catch((err: unknown) => onError(errorMessage(err)))
			}}
		/>
	)
}

/** Handles login, registration, verification, and password recovery. */
export function AuthScreen ({ initialResetToken, onResetDone }: AuthScreenProps) {
	const tr = useText()
	const { locale, setLocale } = useI18n()
	const { colors } = useAppTheme()
	const { acceptAuth, isSessionExpired, user, logout } = useApp()
	const [mode, setMode] = useState<Mode>(initialResetToken ? 'reset' : 'login')
	const [email, setEmail] = useState(user?.email || '')
	const [password, setPassword] = useState('')
	const [name, setName] = useState('')
	const [code, setCode] = useState('')
	const [resetToken, setResetToken] = useState(initialResetToken || '')
	const [challenge, setChallenge] = useState('')
	const [error, setError] = useState<string | null>(null)
	const [errors, setErrors] = useState<Record<string, string>>({})
	const [focus, setFocus] = useState<{ key: string }>()
	const showErrors = (messages: Record<string, string>) => {
		setFocus(firstInvalid(['name', 'email', 'token', 'password', 'code'], messages))
		setErrors(messages)
	}
	const bind = (key: string, change: (text: string) => void) => ({
		error: errors[key],
		focusRequest: focus?.key === key ? focus : undefined,
		onChangeText: (text: string) => {
			if (errors[key]) setErrors(current => ({ ...current, [key]: '' }))
			change(text)
		},
	})
	const [message, setMessage] = useState<string | null>(null)
	const [isBusy, setIsBusy] = useState(false)

	useEffect(() => {
		if (initialResetToken) {
			setResetToken(initialResetToken)
			setMode('reset')
		}
	}, [initialResetToken])

	const changeMode = (next: Mode) => {
		setMode(next)
		setErrors({})
		setError(null)
		setMessage(null)
		setCode('')
	}

	const handleResult = async (result: any) => {
		if (result?.requires2fa || result?.requiresEmailVerification) {
			setChallenge(result.challengeToken)
			setMode(result.requires2fa ? '2fa' : 'verify')
			setCode('')
			return
		}
		if (!(await acceptAuth(result))) {
			throw new Error(tr('The server did not return a mobile session', 'لم يُرجع الخادم جلسة للجوال'))
		}
		setPassword('')
		onResetDone?.()
	}

	const run = async (action: () => Promise<void>) => {
		if (isBusy) return
		setIsBusy(true)
		setErrors({})
		setError(null)
		setMessage(null)
		try {
			await action()
		} catch (err) {
			const keys = {
				register: ['name', 'email', 'password'], login: ['email', 'password'],
				reset: ['token', 'password'], forgot: ['email'], verify: ['code'], '2fa': ['code'],
			}
			const messages = fieldMessages(err, keys[mode])
			if (Object.keys(messages).length) showErrors(messages)
			else setError(storageMessage(errorMessage(err), tr))
		} finally {
			setIsBusy(false)
		}
	}

	const post = (path: string, json: unknown) =>
		api(path, { method: 'POST', auth: false, json })

	const handleSubmit = () => run(async () => {
		const address = email.trim().toLowerCase()
		const invalid: Record<string, string> = {}
		if (['login', 'register', 'forgot'].includes(mode) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
			invalid.email = tr('Enter a valid email address', 'أدخل بريدًا إلكترونيًا صحيحًا')
		}
		if (mode === 'login' && !password) invalid.password = tr('Enter your password', 'أدخل كلمة المرور')
		if (['register', 'reset'].includes(mode) && password.length < 8) {
			invalid.password = tr('Password must contain at least 8 characters', 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل')
		}
		if (mode === 'reset' && !resetToken.trim()) invalid.token = tr('Enter the reset link or token', 'أدخل رابط أو رمز إعادة التعيين')
		if ((mode === 'verify' || mode === '2fa') && !code.trim()) invalid.code = tr('Enter the verification code', 'أدخل رمز التحقق')
		if (Object.keys(invalid).length) {
			showErrors(invalid)
			return
		}
		if (mode === 'login') {
			await handleResult(await post('/auth/login', { email: address, password }))
		} else if (mode === 'register') {
			await handleResult(await post('/auth/register', {
				email: address,
				password,
				...(name.trim() ? { name: name.trim() } : {}),
			}))
		} else if (mode === 'forgot') {
			await post('/auth/forgot-password', { email: address })
			setMode('reset')
			setPassword('')
			setMessage(tr(
				'If the account exists, a password reset email has been sent.',
				'إذا كان الحساب موجودًا، فقد أُرسل بريد لإعادة تعيين كلمة المرور.',
			))
		} else if (mode === 'reset') {
			const match = /[?&]token=([^&#]+)/.exec(resetToken)
			const token = match ? decodeURIComponent(match[1]) : resetToken.trim()
			await handleResult(await post('/auth/reset-password', { token, password }))
		} else {
			await handleResult(await post(
				mode === '2fa' ? '/auth/2fa/verify' : '/auth/verify-email',
				{ challengeToken: challenge, code: normalizeNumber(code) },
			))
		}
	})

	const titles: Record<Mode, string> = {
		login: tr('Sign in', 'تسجيل الدخول'),
		register: tr('Create account', 'إنشاء حساب'),
		forgot: tr('Forgot password', 'نسيت كلمة المرور'),
		reset: tr('Reset password', 'إعادة تعيين كلمة المرور'),
		verify: tr('Verify email', 'تأكيد البريد الإلكتروني'),
		'2fa': tr('Two-step verification', 'التحقق بخطوتين'),
	}

	const isEntry = mode === 'login' || mode === 'register'
	const [googleBusy, setGoogleBusy] = useState(false)
	const signInAndroid = () => run(async () => {
		setGoogleBusy(true)
		try {
			const idToken = await selectGoogleAccount(tr)
			if (idToken) await handleResult(await post('/auth/google', { idToken }))
		} finally {
			setGoogleBusy(false)
		}
	})

	return (
		<Screen>
			<LinearGradient colors={['#0C655B', '#093B40', '#0A2635']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
				style={{ borderRadius: 26, padding: 20, overflow: 'hidden', gap: 16 }}>
				{[136, 200, 264, 328].map(size => (
					<View key={size} pointerEvents="none" style={{ position: 'absolute', width: size, height: size,
						borderRadius: size, bottom: 16 - size / 2, end: -size / 2, borderWidth: 1, borderColor: '#8CEFD53B' }} />
				))}
				<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
					<Image source={require('../../assets/logo.png')} style={{ width: 40, height: 40, borderRadius: 12 }} />
					<AppText variant="heading" style={{ flex: 1, color: 'white' }}>{tr('Masareefi', 'مصاريفي')}</AppText>
					<Pressable accessibilityRole="button" onPress={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
						style={{ backgroundColor: '#ffffff18', borderRadius: 22, paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' }}>
						<AppText style={{ color: 'white', fontFamily: fonts.medium }}>{locale === 'ar' ? 'English' : 'العربية'}</AppText>
					</Pressable>
				</View>
				<View>
					<AppText variant="title" style={{ color: '#fff' }}>{mode === 'login' ? tr('Welcome back', 'أهلًا بعودتك') : titles[mode]}</AppText>
					{isEntry && <AppText style={{ color: '#D2EFE8', fontSize: 15 }}>{tr('Your wallets and daily spending, together.', 'محافظك ومصروفاتك اليومية في مكان واحد.')}</AppText>}
				</View>
			</LinearGradient>
			{isSessionExpired ? (
				<Card>
					<AppText>
						{tr(
							'Your session expired. Sign in again to synchronize your saved changes.',
							'انتهت جلستك. سجّل الدخول مجددًا لمزامنة تغييراتك المحفوظة.',
						)}
					</AppText>
				</Card>
			) : null}
			<Card>
				{isEntry && (Platform.OS !== 'android' || hasAndroidGoogleSignIn()) && (Platform.OS === 'android' || (Platform.OS === 'ios' ? GOOGLE_IOS : GOOGLE_WEB)) ? (
					<>
						{Platform.OS === 'android' ? (
							<Pressable accessibilityRole="button" disabled={isBusy} onPress={signInAndroid}
								accessibilityState={{ busy: googleBusy, disabled: isBusy }}
								style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
									minHeight: 52, gap: 12, borderWidth: 1, borderRadius: 26, borderColor: '#747775',
									backgroundColor: '#fff', opacity: pressed ? 0.75 : 1 })}>
								{googleBusy ? <ActivityIndicator color="#1967d2" /> : (
									<Svg width={20} height={20} viewBox="0 0 24 24">
										<Path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09z"/>
										<Path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.29-2.66l-3.57-2.76c-.99.66-2.25 1.05-3.72 1.05-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84A11 11 0 0 0 12 23z"/>
										<Path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.15a11 11 0 0 0 0 9.88z"/>
										<Path fill="#EA4335" d="M12 5.37c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.56 10.56 0 0 0 12 1a11 11 0 0 0-9.85 6.06L5.84 9.9C6.71 7.3 9.14 5.37 12 5.37z"/>
									</Svg>
								)}
								<AppText style={{ color: '#1f1f1f', fontFamily: fonts.medium, flexShrink: 1 }}>{tr('Continue with Google', 'المتابعة باستخدام Google')}</AppText>
							</Pressable>
						) : <GoogleSignIn onResult={handleResult} onError={setError} />}
						<View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
							<View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
							<AppText variant="caption" isMuted>{tr('or use email', 'أو بالبريد الإلكتروني')}</AppText>
							<View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
						</View>
					</>
				) : null}
				{mode === 'register' ? (
					<Field label={tr('Name', 'الاسم')} value={name} {...bind('name', setName)} autoComplete="name" />
				) : null}
				{['login', 'register', 'forgot'].includes(mode) ? (
					<Field
						label={tr('Email', 'البريد الإلكتروني')}
						value={email}
						{...bind('email', setEmail)}
						keyboardType="email-address"
						placeholder="name@example.com"
						autoCapitalize="none"
						autoComplete="email"
						isLtr
					/>
				) : null}
				{mode === 'reset' ? (
					<Field
						label={tr('Reset link or token', 'رابط أو رمز إعادة التعيين')}
						value={resetToken}
						{...bind('token', setResetToken)}
						autoCapitalize="none"
						isLtr
					/>
				) : null}
				{['login', 'register', 'reset'].includes(mode) ? (
					<Field
						label={mode === 'reset' ? tr('New password', 'كلمة المرور الجديدة') : tr('Password', 'كلمة المرور')}
						value={password}
						{...bind('password', setPassword)}
						secureTextEntry
						autoCapitalize="none"
						onSubmitEditing={handleSubmit}
						returnKeyType="done"
						autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
						isLtr
					/>
				) : null}
				{mode === 'verify' || mode === '2fa' ? (
					<Field
						label={tr('Verification code', 'رمز التحقق')}
						value={code}
						{...bind('code', setCode)}
						keyboardType="number-pad"
						autoComplete="one-time-code"
						isLtr
					/>
				) : null}
				{error ? (
					<AppText accessibilityRole="alert" style={{ color: colors.danger }}>{error}</AppText>
				) : null}
				{message ? <AppText accessibilityLiveRegion="polite">{message}</AppText> : null}
				<Button label={titles[mode]} onPress={handleSubmit} isDisabled={isBusy} isLoading={isBusy && !googleBusy} />
				{mode === 'verify' || mode === '2fa' ? (
					<Button
						variant="ghost"
						label={tr('Resend email code', 'إعادة إرسال رمز البريد')}
						onPress={() => run(async () => {
							await post(
								mode === '2fa' ? '/auth/2fa/resend-email' : '/auth/verify-email/resend',
								{ challengeToken: challenge },
							)
							setMessage(tr('Code sent', 'تم إرسال الرمز'))
						})}
					/>
				) : null}
				{mode === 'login' ? (
					<>
						<Button label={tr('Forgot password?', 'نسيت كلمة المرور؟')} variant="ghost" isDisabled={isBusy} onPress={() => changeMode('forgot')} />
						<Button label={tr('Create a new account', 'إنشاء حساب جديد')} variant="secondary" isDisabled={isBusy} onPress={() => changeMode('register')} />
					</>
				) : (
					<Button label={tr('Back to sign in', 'العودة إلى تسجيل الدخول')} variant="ghost" isDisabled={isBusy} onPress={() => changeMode('login')} />
				)}
			</Card>
			{isSessionExpired ? (
				<Button
					label={tr('Sign out and remove local data', 'تسجيل الخروج وحذف البيانات المحلية')}
					variant="danger"
					onPress={() => void run(logout)}
				/>
			) : null}
			{isEntry && Platform.OS === 'android' && !hasAndroidGoogleSignIn() ? (
					<AppText variant="caption" isMuted>
						{storageMode(isExpoGo(), __DEV__, env.apiUrl) === 'memory'
							? tr('Expo Go uses temporary storage. Sync changes before closing the app.', 'التخزين في Expo Go مؤقت. تأكّد من المزامنة قبل إغلاق التطبيق.')
							: storageMode(isExpoGo(), __DEV__, env.apiUrl) === 'staging'
							? tr('Expo Go preview · Local data is not encrypted. Use a test account only.', 'معاينة Expo Go · التخزين المحلي غير مشفّر. استخدم حسابًا تجريبيًا فقط.')
							: tr('Google sign-in requires an updated Android build. Use email in this version.', 'الدخول بجوجل يحتاج نسخة أندرويد محدّثة. استخدم البريد الإلكتروني في هذه النسخة.')}
					</AppText>
				) : null}
			<View style={{ flexDirection: 'row', justifyContent: 'center', gap: 16 }}>
				<Button label={tr('Privacy', 'الخصوصية')} variant="ghost" onPress={() => void Linking.openURL(`${env.webUrl}/${locale}/privacy`)} />
				<Button label={tr('Terms', 'الشروط')} variant="ghost" onPress={() => void Linking.openURL(`${env.webUrl}/${locale}/terms`)} />
			</View>
		</Screen>
	)
}
