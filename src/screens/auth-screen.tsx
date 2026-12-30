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
import { errorMessage, Row } from '../ui/forms'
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
		setError(null)
		setMessage(null)
		try {
			await action()
		} catch (err) {
			setError(errorMessage(err))
		} finally {
			setIsBusy(false)
		}
	}

	const post = (path: string, json: unknown) =>
		api(path, { method: 'POST', auth: false, json })

	const handleSubmit = () => run(async () => {
		const address = email.trim().toLowerCase()
		if (['login', 'register', 'forgot'].includes(mode)) {
			if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
				throw new Error(tr('Enter a valid email address', 'أدخل بريدًا إلكترونيًا صحيحًا'))
			}
		}
		if (['register', 'reset'].includes(mode) && password.length < 8) {
			throw new Error(tr('Password must contain at least 8 characters', 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل'))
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

	const googleEnabled = Platform.OS === 'android'
		? Boolean(GOOGLE_ANDROID)
		: Platform.OS === 'ios'
			? Boolean(GOOGLE_IOS)
			: Boolean(GOOGLE_WEB)

	return (
		<Screen>
			<Row>
				<Button
					label="العربية"
					variant={locale === 'ar' ? 'secondary' : 'ghost'}
					isSelected={locale === 'ar'}
					onPress={() => setLocale('ar')}
				/>
				<Button
					label="English"
					variant={locale === 'en' ? 'secondary' : 'ghost'}
					isSelected={locale === 'en'}
					onPress={() => setLocale('en')}
				/>
			</Row>
			<View style={{ alignItems: 'center', gap: 8, paddingVertical: 12 }}>
				<Image
					source={require('../../assets/icon.png')}
					style={{ width: 76, height: 76, borderRadius: 20 }}
					accessibilityLabel="Masareefi"
				/>
				<AppText variant="title" isCentered>
					{tr('Masareefi', 'مصاريفي')}
				</AppText>
				<AppText isMuted isCentered>
					{tr('Manage your money, online and offline', 'أدر أموالك مع الاتصال ودونه')}
				</AppText>
			</View>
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
				<AppText variant="heading">{titles[mode]}</AppText>
				{mode === 'register' ? (
					<Field label={tr('Name', 'الاسم')} value={name} onChangeText={setName} autoComplete="name" />
				) : null}
				{['login', 'register', 'forgot'].includes(mode) ? (
					<Field
						label={tr('Email', 'البريد الإلكتروني')}
						value={email}
						onChangeText={setEmail}
						keyboardType="email-address"
						autoCapitalize="none"
						autoComplete="email"
						isLtr
					/>
				) : null}
				{mode === 'reset' ? (
					<Field
						label={tr('Reset link or token', 'رابط أو رمز إعادة التعيين')}
						value={resetToken}
						onChangeText={setResetToken}
						autoCapitalize="none"
						isLtr
					/>
				) : null}
				{['login', 'register', 'reset'].includes(mode) ? (
					<Field
						label={mode === 'reset' ? tr('New password', 'كلمة المرور الجديدة') : tr('Password', 'كلمة المرور')}
						value={password}
						onChangeText={setPassword}
						secureTextEntry
						autoCapitalize="none"
						autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
						isLtr
					/>
				) : null}
				{mode === 'verify' || mode === '2fa' ? (
					<Field
						label={tr('Verification code', 'رمز التحقق')}
						value={code}
						onChangeText={setCode}
						keyboardType="number-pad"
						autoComplete="one-time-code"
						isLtr
					/>
				) : null}
				{error ? (
					<AppText accessibilityRole="alert" style={{ color: colors.danger }}>{error}</AppText>
				) : null}
				{message ? <AppText accessibilityLiveRegion="polite">{message}</AppText> : null}
				<Button label={titles[mode]} onPress={handleSubmit} isLoading={isBusy} />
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
						<Button label={tr('Forgot password?', 'نسيت كلمة المرور؟')} variant="ghost" onPress={() => changeMode('forgot')} />
						<Button label={tr('Create a new account', 'إنشاء حساب جديد')} variant="secondary" onPress={() => changeMode('register')} />
					</>
				) : (
					<Button label={tr('Back to sign in', 'العودة إلى تسجيل الدخول')} variant="ghost" onPress={() => changeMode('login')} />
				)}
				{(mode === 'login' || mode === 'register') && googleEnabled ? (
					<GoogleSignIn onResult={handleResult} onError={setError} />
				) : null}
			</Card>
			{isSessionExpired ? (
				<Button
					label={tr('Sign out and remove local data', 'تسجيل الخروج وحذف البيانات المحلية')}
					variant="danger"
					onPress={() => void run(logout)}
				/>
			) : null}
			<Row>
				<Button label={tr('Privacy', 'الخصوصية')} variant="ghost" onPress={() => void Linking.openURL(`${env.webUrl}/${locale}/privacy`)} />
				<Button label={tr('Terms', 'الشروط')} variant="ghost" onPress={() => void Linking.openURL(`${env.webUrl}/${locale}/terms`)} />
			</Row>
		</Screen>
	)
}
