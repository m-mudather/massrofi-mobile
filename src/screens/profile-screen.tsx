import { FieldError } from '../lib/field-errors'
import { useCallback, useEffect, useState } from 'react'
import { Image, Linking, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { api, getSession, updateTokens, type Tokens, type User } from '../api/client'
import { useApp } from '../auth/app-context'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { isolateLtr } from '../i18n/translations'
import { pickImage } from '../lib/images'
import { normalizeNumber } from '../lib/money'
import { RemoteState, Row, Select, useRemote } from '../ui/forms'
import {
	AppText,
	Button,
	Card,
	Field,
	StateMessage,
} from '../ui/primitives'
import { useAppTheme } from '../ui/theme-context'
import {
	AccountFrame,
	ActionNotice,
	imageBytes,
	isValidEmail,
	Toggle,
	useAccountActions,
	useDateText,
	useLocalizedError,
} from './sharing-screen'

interface ProfileProps {
	user: User
	onUser: (user: User) => Promise<void>
}

interface EmailChallenge {
	newEmail: string
	challengeToken: string
}

function codeDigits (value: string): string {
	return normalizeNumber(value).replace(/\D/g, '').slice(0, 6)
}

async function saveReturnedTokens (result: any, userId: string): Promise<void> {
	if (!result || getSession()?.user.id !== userId) return
	const tokens: Partial<Tokens> = {}
	const accessToken = result.tokens?.accessToken || result.accessToken
	const refreshToken = result.tokens?.refreshToken || result.refreshToken
	if (typeof accessToken === 'string' && accessToken) tokens.accessToken = accessToken
	if (typeof refreshToken === 'string' && refreshToken) tokens.refreshToken = refreshToken
	if (Object.keys(tokens).length) await updateTokens(tokens)
}

/** Manages the user's profile, security, sessions, and AI preferences. */
export function ProfileScreen () {
	const { user } = useApp()
	const tr = useText()
	if (!user) {
		return (
			<AccountFrame title={tr('Profile', 'الملف الشخصي')}>
				<StateMessage title={tr('Sign in to continue', 'سجّل الدخول للمتابعة')} />
			</AccountFrame>
		)
	}
	return <ProfileContent key={user.id} />
}

function ProfileContent () {
	const app = useApp()
	const tr = useText()
	const localize = useLocalizedError()
	const [tab, setTab] = useState<'profile' | 'password' | 'security' | 'ai'>(
		app.route.params?.tab === 'ai' || app.route.params?.section === 'ai'
			? 'ai'
			: 'profile',
	)
	const [override, setOverride] = useState<Partial<User>>({})
	const [isLoading, setIsLoading] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const { refreshUser, isOnline } = app

	const load = useCallback(async () => {
		if (!isOnline) return
		setIsLoading(true)
		setError(null)
		try {
			await refreshUser()
			setOverride({})
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err))
		} finally {
			setIsLoading(false)
		}
	}, [refreshUser, isOnline])

	useEffect(() => {
		void load()
	}, [load])

	const onUser = async (next: User) => {
		if (!next || next.id !== app.user?.id) return
		const { emailChange: _emailChange, ...safe } = next
		setOverride((current) => ({ ...current, ...safe }))
		try {
			await refreshUser()
			setOverride({})
		} catch {
			// The change was saved; retain the returned profile until the next refresh.
		}
	}

	const user = { ...app.user!, ...override } as User
	const tabs = [
		{ id: 'profile' as const, label: tr('Profile', 'الملف الشخصي') },
		{ id: 'password' as const, label: tr('Password', 'كلمة المرور') },
		{ id: 'security' as const, label: tr('Security', 'الأمان') },
		{ id: 'ai' as const, label: tr('AI settings', 'إعدادات الذكاء الاصطناعي') },
	]

	return (
		<AccountFrame title={tr('Profile', 'الملف الشخصي')}>
			<RemoteState
				isLoading={isLoading}
				error={error ? localize(error) : null}
				hasData
				onRetry={() => void load()}
			/>
			{isLoading ? (
				<AppText variant="caption" isMuted>
					{tr('Refreshing profile…', 'جارٍ تحديث الملف الشخصي…')}
				</AppText>
			) : null}
			<Row>
				{tabs.map((item) => (
					<Button
						key={item.id}
						label={item.label}
						variant={tab === item.id ? 'secondary' : 'ghost'}
						isSelected={tab === item.id}
						onPress={() => setTab(item.id)}
					/>
				))}
			</Row>
			<View style={{ display: tab === 'profile' ? 'flex' : 'none', gap: 16 }}>
				<PersonalDetails user={user} onUser={onUser} />
			</View>
			<View style={{ display: tab === 'password' ? 'flex' : 'none', gap: 16 }}>
				<PasswordSettings user={user} onUser={onUser} />
			</View>
			<View style={{ display: tab === 'security' ? 'flex' : 'none', gap: 16 }}>
				<TwoFactorSettings user={user} onUser={onUser} />
				<Sessions />
			</View>
			<View style={{ display: tab === 'ai' ? 'flex' : 'none', gap: 16 }}>
				<AiSettings user={user} onUser={onUser} />
			</View>
			<DeleteAccount user={user} onUser={onUser} />
			<Button
				label={tr('Refresh profile', 'تحديث الملف الشخصي')}
				variant="ghost"
				isDisabled={!isOnline || isLoading}
				onPress={() => void load()}
			/>
		</AccountFrame>
	)
}

function PersonalDetails ({ user, onUser }: ProfileProps) {
	const app = useApp()
	const tr = useText()
	const { locale, setLocale } = useI18n()
	const localize = useLocalizedError()
	const actions = useAccountActions()
	const [name, setName] = useState(user.name || '')
	const [email, setEmail] = useState(user.email)
	const [image, setImage] = useState<string | null>(user.image || null)
	const [preferred, setPreferred] = useState<'ar' | 'en'>(
		user.locale === 'en' ? 'en' : user.locale === 'ar' ? 'ar' : locale,
	)
	const [isDirty, setIsDirty] = useState(false)
	const [isPicking, setIsPicking] = useState(false)
	const [challenge, setChallenge] = useState<EmailChallenge | null>(null)
	const [code, setCode] = useState('')

	useEffect(() => {
		if (isDirty) return
		setName(user.name || '')
		setEmail(user.email)
		setImage(user.image || null)
		setPreferred(user.locale === 'en' ? 'en' : user.locale === 'ar' ? 'ar' : locale)
		// Synchronize untouched fields when the saved profile changes.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [user.name, user.email, user.image, user.locale, isDirty])

	const store = app.store
	useEffect(() => {
		let active = true
		void store?.getCache<EmailChallenge>('profile:email-change')
			.then((saved) => {
				if (active && saved) {
					setChallenge((current) => current || saved)
				}
			})
			.catch(() => undefined)
		return () => {
			active = false
		}
	}, [store])

	const handlePick = async (source: 'camera' | 'library') => {
		setIsPicking(true)
		actions.setError(null)
		actions.setMessage(null)
		try {
			const selected = await pickImage(source, 666000)
			if (selected) {
				if (imageBytes(selected) > 500000) {
					throw new Error('Image is too large')
				}
				setIsDirty(true)
				setImage(selected)
			}
		} catch (err) {
			actions.setError(localize(err))
		} finally {
			setIsPicking(false)
		}
	}

	const rememberChallenge = async (next: EmailChallenge | null) => {
		setChallenge(next)
		await store?.setCache('profile:email-change', next).catch(() => undefined)
	}

	const handleSave = () => {
		void actions.run(async () => {
			const address = email.trim().toLowerCase()
			if (name.trim().length > 80) {
				throw new FieldError('name', tr(
					'Name must be 80 characters or fewer',
					'يجب ألا يتجاوز الاسم ٨٠ حرفًا',
				))
			}
			if (!isValidEmail(address)) {
				throw new FieldError('email', tr('Enter a valid email address', 'أدخل بريدًا إلكترونيًا صحيحًا'))
			}
			if (
				image &&
				image !== user.image &&
				image.startsWith('data:image/') &&
				imageBytes(image) > 500000
			) {
				throw new Error('Image is too large')
			}
			const changes: Record<string, unknown> = {
				name: name.trim() || null,
				locale: preferred,
			}
			if (address !== user.email.toLowerCase()) changes.email = address
			if (image !== (user.image || null)) changes.image = image
			const result = await api<{ user: User }>('/auth/me', {
				method: 'PATCH',
				json: changes,
			})
			await saveReturnedTokens(result, user.id)
			const pending = result.user.emailChange as EmailChallenge | undefined
			if (pending?.challengeToken) {
				await rememberChallenge({
					newEmail: pending.newEmail,
					challengeToken: pending.challengeToken,
				})
				setCode('')
			}
			setIsDirty(false)
			setLocale(preferred)
			await onUser(result.user)
			actions.setMessage(pending
				? tr(
					'Profile saved. Enter the code sent to your new email address.',
					'تم حفظ الملف الشخصي. أدخل الرمز المرسل إلى بريدك الإلكتروني الجديد.',
				)
				: tr('Profile saved', 'تم حفظ الملف الشخصي'))
		})
	}

	const handleConfirm = () => {
		void actions.run(async () => {
			if (!challenge) return
			const cleaned = codeDigits(code)
			if (cleaned.length !== 6) {
				throw new FieldError('code', tr(
					'Enter the 6-digit verification code',
					'أدخل رمز التحقق المكوّن من ٦ أرقام',
				))
			}
			const result = await api<{ user: User; accessToken?: string; tokens?: Tokens }>(
				'/auth/me/email/confirm',
				{
					method: 'POST',
					json: { challengeToken: challenge.challengeToken, code: cleaned },
				},
			)
			await saveReturnedTokens(result, user.id)
			await rememberChallenge(null)
			setCode('')
			setEmail(result.user.email)
			await onUser(result.user)
		}, tr('Email address confirmed', 'تم تأكيد البريد الإلكتروني'))
	}

	const handleResend = () => {
		void actions.run(async () => {
			if (!challenge) return
			const result = await api<{ user: User }>('/auth/me', {
				method: 'PATCH',
				json: { email: challenge.newEmail },
			})
			const pending = result.user.emailChange as EmailChallenge | undefined
			if (!pending?.challengeToken) {
				throw new Error(tr(
					'Could not request a new verification code',
					'تعذر طلب رمز تحقق جديد',
				))
			}
			await rememberChallenge({
				newEmail: pending.newEmail,
				challengeToken: pending.challengeToken,
			})
			setCode('')
		}, tr('A new verification code was sent', 'تم إرسال رمز تحقق جديد'))
	}

	const disabled = !app.isOnline || actions.isBusy || isPicking

	return (
		<>
			<Card>
				<AppText variant="heading">{tr('Personal details', 'البيانات الشخصية')}</AppText>
				{image ? (
					<Image
						source={{ uri: image }}
						accessibilityLabel={tr('Profile photo', 'صورة الملف الشخصي')}
						style={{ width: 96, height: 96, borderRadius: 48 }}
					/>
				) : (
					<AppText isMuted>{tr('No profile photo', 'لا توجد صورة للملف الشخصي')}</AppText>
				)}
				<Row>
					<Button
						label={tr('Choose photo', 'اختيار صورة')}
						variant="secondary"
						isDisabled={actions.isBusy || isPicking}
						onPress={() => void handlePick('library')}
					/>
					<Button
						label={tr('Take photo', 'التقاط صورة')}
						variant="secondary"
						isDisabled={actions.isBusy || isPicking}
						onPress={() => void handlePick('camera')}
					/>
					{image ? (
						<Button
							label={tr('Remove photo', 'حذف الصورة')}
							variant="ghost"
							isDisabled={actions.isBusy || isPicking}
							onPress={() => {
								setIsDirty(true)
								setImage(null)
							}}
						/>
					) : null}
				</Row>
				<Field
					label={tr('Name', 'الاسم')}
					focusRequest={actions.fieldErrors}
					error={actions.fieldErrors['name']}
					value={name}
					maxLength={80}
					editable={!actions.isBusy}
					onChangeText={(value) => {
						actions.clearField('name')
						setIsDirty(true)
						setName(value)
					}}
				/>
				<Field
					label={tr('Email', 'البريد الإلكتروني')}
					focusRequest={actions.fieldErrors}
					error={actions.fieldErrors['email']}
					value={email}
					keyboardType="email-address"
					autoCapitalize="none"
					autoCorrect={false}
					isLtr
					editable={!actions.isBusy}
					hint={tr(
						'Changing your email requires a code sent to the new address.',
						'يتطلب تغيير بريدك الإلكتروني رمزًا يُرسل إلى العنوان الجديد.',
					)}
					onChangeText={(value) => {
						actions.clearField('email')
						setIsDirty(true)
						setEmail(value)
					}}
				/>
				<Select
					label={tr('Preferred language', 'اللغة المفضلة')}
					value={preferred}
					required
					options={[
						{ value: 'ar', label: 'العربية' },
						{ value: 'en', label: 'English' },
					]}
					onChange={(value) => {
						if (value === 'ar' || value === 'en') {
							setIsDirty(true)
							setPreferred(value)
						}
					}}
				/>
				<ActionNotice actions={actions} />
				<Button
					label={tr('Save profile', 'حفظ الملف الشخصي')}
					onPress={handleSave}
					isDisabled={disabled}
					isLoading={actions.isBusy}
				/>
			</Card>
			{challenge ? (
				<Card>
					<AppText variant="heading">
						{tr('Confirm new email', 'تأكيد البريد الإلكتروني الجديد')}
					</AppText>
					<AppText>
						{tr('Enter the code sent to', 'أدخل الرمز المرسل إلى')} {isolateLtr(challenge.newEmail)}
					</AppText>
					<Field
						label={tr('Verification code', 'رمز التحقق')}
						focusRequest={actions.fieldErrors}
						error={actions.fieldErrors['code']}
						value={code}
						onChangeText={actions.edit('code', (value) => setCode(codeDigits(value)))}
						keyboardType="number-pad"
						autoComplete="one-time-code"
						maxLength={6}
						isLtr
						editable={!actions.isBusy}
					/>
					<Button
						label={tr('Confirm email', 'تأكيد البريد الإلكتروني')}
						onPress={handleConfirm}
						isDisabled={disabled}
					/>
					<Button
						label={tr('Resend code', 'إعادة إرسال الرمز')}
						variant="secondary"
						onPress={handleResend}
						isDisabled={disabled}
					/>
					<Button
						label={tr('Dismiss', 'إغلاق')}
						variant="ghost"
						isDisabled={actions.isBusy}
						onPress={() => {
							setCode('')
							void rememberChallenge(null)
						}}
					/>
				</Card>
			) : null}
		</>
	)
}

function PasswordSettings ({ user, onUser }: ProfileProps) {
	const app = useApp()
	const tr = useText()
	const actions = useAccountActions()
	const [currentPassword, setCurrentPassword] = useState('')
	const [newPassword, setNewPassword] = useState('')
	const [confirmation, setConfirmation] = useState('')
	const hasPassword = Boolean(user.hasPassword)

	const handleSave = () => {
		void actions.run(async () => {
			if (hasPassword && !currentPassword) {
				throw new FieldError('currentPassword', tr('Enter your current password', 'أدخل كلمة المرور الحالية'))
			}
			if (newPassword.length < 8) {
				throw new FieldError('newPassword', tr(
					'Password must contain at least 8 characters',
					'يجب أن تتكون كلمة المرور من ٨ أحرف على الأقل',
				))
			}
			if (newPassword !== confirmation) {
				throw new FieldError('confirmation', tr('Passwords do not match', 'كلمتا المرور غير متطابقتين'))
			}
			const result = await api<{ user: User }>('/auth/me/password', {
				method: 'POST',
				json: {
					currentPassword: hasPassword ? currentPassword : undefined,
					newPassword,
				},
			})
			await saveReturnedTokens(result, user.id)
			setCurrentPassword('')
			setNewPassword('')
			setConfirmation('')
			await onUser(result.user)
		}, tr('Password saved', 'تم حفظ كلمة المرور'))
	}

	return (
		<Card>
			<AppText variant="heading">
				{hasPassword
					? tr('Change password', 'تغيير كلمة المرور')
					: tr('Set a password', 'تعيين كلمة مرور')}
			</AppText>
			{!hasPassword ? (
				<AppText isMuted>
					{tr(
						'Add a password to sign in with your email as well as Google.',
						'أضف كلمة مرور لتسجيل الدخول ببريدك الإلكتروني بالإضافة إلى Google.',
					)}
				</AppText>
			) : (
				<Field
					label={tr('Current password', 'كلمة المرور الحالية')}
					focusRequest={actions.fieldErrors}
					error={actions.fieldErrors['currentPassword']}
					value={currentPassword}
					onChangeText={actions.edit('currentPassword', setCurrentPassword)}
					secureTextEntry
					autoCapitalize="none"
					autoComplete="current-password"
					isLtr
					editable={!actions.isBusy}
				/>
			)}
			<Field
				label={tr('New password', 'كلمة المرور الجديدة')}
				focusRequest={actions.fieldErrors}
				error={actions.fieldErrors['newPassword']}
				value={newPassword}
				onChangeText={actions.edit('newPassword', setNewPassword)}
				secureTextEntry
				autoCapitalize="none"
				autoComplete="new-password"
				isLtr
				editable={!actions.isBusy}
			/>
			<Field
				label={tr('Confirm new password', 'تأكيد كلمة المرور الجديدة')}
				focusRequest={actions.fieldErrors}
				error={actions.fieldErrors['confirmation']}
				value={confirmation}
				onChangeText={actions.edit('confirmation', setConfirmation)}
				secureTextEntry
				autoCapitalize="none"
				autoComplete="new-password"
				isLtr
				editable={!actions.isBusy}
			/>
			<ActionNotice actions={actions} />
			<Button
				label={tr('Save password', 'حفظ كلمة المرور')}
				onPress={handleSave}
				isDisabled={!app.isOnline || actions.isBusy}
				isLoading={actions.isBusy}
			/>
		</Card>
	)
}

function TwoFactorSettings ({ user, onUser }: ProfileProps) {
	const app = useApp()
	const tr = useText()
	const actions = useAccountActions()
	const [setup, setSetup] = useState<{
		secret: string
		qrDataUrl: string
		otpauthUrl?: string
	} | null>(null)
	const [code, setCode] = useState('')
	const [password, setPassword] = useState('')

	const handleStart = () => {
		void actions.run(async () => {
			const result = await api<{
				secret: string
				qrDataUrl: string
				otpauthUrl?: string
			}>('/auth/2fa/setup', { method: 'POST' })
			setSetup(result)
			setCode('')
		})
	}

	const handleEnable = () => {
		void actions.run(async () => {
			if (code.length !== 6) {
				throw new FieldError('code', tr(
					'Enter the 6-digit authenticator code',
					'أدخل رمز تطبيق المصادقة المكوّن من ٦ أرقام',
				))
			}
			const result = await api<{ user: User }>('/auth/2fa/enable', {
				method: 'POST',
				json: { code },
			})
			setSetup(null)
			setCode('')
			await onUser(result.user)
		}, tr('Two-step verification enabled', 'تم تفعيل التحقق بخطوتين'))
	}

	const handleDisable = () => {
		void actions.run(async () => {
			if (!code && !password) {
				throw new FieldError('code', tr(
					'Enter an authenticator code or your password',
					'أدخل رمز تطبيق المصادقة أو كلمة المرور',
				))
			}
			if (code && code.length !== 6) {
				throw new FieldError('code', tr(
					'Enter the 6-digit authenticator code',
					'أدخل رمز تطبيق المصادقة المكوّن من ٦ أرقام',
				))
			}
			const result = await api<{ user: User }>('/auth/2fa/disable', {
				method: 'POST',
				json: {
					code: code || undefined,
					password: password || undefined,
				},
			})
			setCode('')
			setPassword('')
			await onUser(result.user)
		}, tr('Two-step verification disabled', 'تم إيقاف التحقق بخطوتين'))
	}

	const disabled = !app.isOnline || actions.isBusy

	return (
		<Card>
			<AppText variant="heading">
				{tr('Two-step verification', 'التحقق بخطوتين')}
			</AppText>
			<AppText>
				{user.totpEnabled ? tr('Enabled', 'مفعّل') : tr('Disabled', 'غير مفعّل')}
			</AppText>
			{!user.totpEnabled && !setup ? (
				<Button
					label={tr('Set up authenticator', 'إعداد تطبيق المصادقة')}
					onPress={handleStart}
					isDisabled={disabled}
				/>
			) : null}
			{setup && !user.totpEnabled ? (
				<>
					<AppText>
						{tr(
							'Scan this QR code with your authenticator app or enter the secret manually.',
							'امسح رمز QR باستخدام تطبيق المصادقة أو أدخل المفتاح السري يدويًا.',
						)}
					</AppText>
					<Image
						source={{ uri: setup.qrDataUrl }}
						accessibilityLabel={tr(
							'Authenticator setup QR code',
							'رمز QR لإعداد تطبيق المصادقة',
						)}
						style={{
							width: 200,
							height: 200,
							alignSelf: 'center',
							backgroundColor: '#ffffff',
						}}
					/>
					<AppText selectable isCentered style={{ writingDirection: 'ltr' }}>
						{setup.secret}
					</AppText>
					<Button
						label={tr('Copy secret', 'نسخ المفتاح السري')}
						variant="secondary"
						onPress={() => {
							void actions.run(async () => {
								await Clipboard.setStringAsync(setup.secret)
							}, tr('Secret copied', 'تم نسخ المفتاح السري'), false)
						}}
					/>
					{setup.otpauthUrl ? (
						<Button
							label={tr('Open authenticator app', 'فتح تطبيق المصادقة')}
							variant="secondary"
							onPress={() => {
								void actions.run(async () => {
									try {
										await Linking.openURL(setup.otpauthUrl!)
									} catch {
										throw new Error(tr(
											'Could not open an authenticator app. Enter the secret manually.',
											'تعذر فتح تطبيق المصادقة. أدخل المفتاح السري يدويًا.',
										))
									}
								}, undefined, false)
							}}
						/>
					) : null}
					<Field
						label={tr('Authenticator code', 'رمز تطبيق المصادقة')}
						focusRequest={actions.fieldErrors}
						error={actions.fieldErrors['code']}
						value={code}
						onChangeText={actions.edit('code', (value) => setCode(codeDigits(value)))}
						keyboardType="number-pad"
						maxLength={6}
						isLtr
						editable={!actions.isBusy}
					/>
					<Button
						label={tr('Enable two-step verification', 'تفعيل التحقق بخطوتين')}
						onPress={handleEnable}
						isDisabled={disabled}
					/>
					<Button
						label={tr('Cancel setup', 'إلغاء الإعداد')}
						variant="ghost"
						isDisabled={actions.isBusy}
						onPress={() => {
							setSetup(null)
							setCode('')
							actions.setError(null)
						}}
					/>
				</>
			) : null}
			{user.totpEnabled ? (
				<>
					<AppText isMuted>
						{tr(
							'Enter an authenticator code or your current password to disable it.',
							'أدخل رمز تطبيق المصادقة أو كلمة المرور الحالية لإيقافه.',
						)}
					</AppText>
					<Field
						label={tr('Authenticator code', 'رمز تطبيق المصادقة')}
						focusRequest={actions.fieldErrors}
						error={actions.fieldErrors['code']}
						value={code}
						onChangeText={actions.edit('code', (value) => setCode(codeDigits(value)))}
						keyboardType="number-pad"
						maxLength={6}
						isLtr
						editable={!actions.isBusy}
					/>
					{user.hasPassword ? (
						<Field
							label={tr('Current password', 'كلمة المرور الحالية')}
							value={password}
							onChangeText={actions.edit('code', setPassword)}
							secureTextEntry
							autoCapitalize="none"
							isLtr
							editable={!actions.isBusy}
						/>
					) : null}
					<Button
						label={tr('Disable two-step verification', 'إيقاف التحقق بخطوتين')}
						variant="danger"
						onPress={handleDisable}
						isDisabled={disabled}
					/>
				</>
			) : null}
			<ActionNotice actions={actions} />
		</Card>
	)
}

interface SessionRow {
	id: string
	userAgent: string | null
	ip: string | null
	createdAt: string
	lastSeenAt: string
	current: boolean
}

function Sessions () {
	const app = useApp()
	const tr = useText()
	const localize = useLocalizedError()
	const dateText = useDateText()
	const actions = useAccountActions()
	const [sessions, setSessions] = useState<SessionRow[] | null>(null)
	const [isLoading, setIsLoading] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [revision, setRevision] = useState(0)
	const reload = useCallback(() => setRevision((r) => r + 1), [])

	useEffect(() => {
		let active = true
		setSessions(null)
		setError(null)
		if (!app.isOnline) {
			setIsLoading(false)
			return
		}
		setIsLoading(true)
		void api<{ sessions: SessionRow[] }>('/auth/sessions')
			.then((result) => {
				if (active) setSessions(result.sessions)
			})
			.catch((err: unknown) => {
				if (active) setError(err instanceof Error ? err.message : String(err))
			})
			.finally(() => {
				if (active) setIsLoading(false)
			})
		return () => {
			active = false
		}
	}, [app.isOnline, revision])

	const device = (ua: string | null) => {
		if (!ua) return tr('Unknown device', 'جهاز غير معروف')
		if (/iPhone|iPad/i.test(ua)) return 'iOS'
		if (/Android|okhttp/i.test(ua)) return 'Android'
		if (/Mac OS/i.test(ua)) return 'macOS'
		if (/Windows/i.test(ua)) return 'Windows'
		if (/Linux/i.test(ua)) return 'Linux'
		return ua.slice(0, 48)
	}

	const handleRevoke = (session: SessionRow) => {
		void actions.run(async () => {
			const ok = await actions.confirm(
				tr('Sign out session', 'إنهاء الجلسة'),
				tr(
					`Sign out ${device(session.userAgent)}?`,
					`هل تريد تسجيل الخروج من ${device(session.userAgent)}؟`,
				),
			)
			if (!ok) return
			actions.ensureOnline()
			await api(`/auth/sessions/${encodeURIComponent(session.id)}`, {
				method: 'DELETE',
			})
			setSessions((current) => current?.filter((s) => s.id !== session.id) || null)
			reload()
			actions.setMessage(tr('Session signed out', 'تم إنهاء الجلسة'))
		})
	}

	const handleRevokeOthers = () => {
		void actions.run(async () => {
			const ok = await actions.confirm(
				tr('Sign out other sessions', 'إنهاء الجلسات الأخرى'),
				tr(
					'All other devices will be signed out. This device will remain signed in.',
					'سيتم تسجيل الخروج من جميع الأجهزة الأخرى، وسيبقى هذا الجهاز مسجّل الدخول.',
				),
			)
			if (!ok) return
			actions.ensureOnline()
			await api('/auth/sessions/revoke-others', { method: 'POST' })
			setSessions((current) => current?.filter((s) => s.current) || null)
			reload()
			actions.setMessage(tr('Other sessions signed out', 'تم إنهاء الجلسات الأخرى'))
		})
	}

	return (
		<Card>
			<AppText variant="heading">{tr('Active sessions', 'الجلسات النشطة')}</AppText>
			{!app.isOnline ? (
				<AppText isMuted>
					{tr(
						'Connect to the internet to view and manage sessions.',
						'اتصل بالإنترنت لعرض الجلسات وإدارتها.',
					)}
				</AppText>
			) : null}
			<RemoteState
				isLoading={isLoading}
				error={error ? localize(error) : null}
				hasData={Boolean(sessions)}
				onRetry={reload}
			/>
			{sessions && sessions.length === 0 ? (
				<AppText isMuted>{tr('No active sessions', 'لا توجد جلسات نشطة')}</AppText>
			) : null}
			{sessions?.map((session) => (
				<Card key={session.id}>
					<AppText>
						{device(session.userAgent)}
						{session.current ? ` · ${tr('This device', 'هذا الجهاز')}` : ''}
					</AppText>
					<AppText variant="caption" isMuted>
						{tr('Last active', 'آخر نشاط')}: {dateText(session.lastSeenAt)}
					</AppText>
					{session.ip ? (
						<AppText variant="caption" isMuted>{isolateLtr(session.ip)}</AppText>
					) : null}
					{!session.current ? (
						<Button
							label={tr('Sign out', 'تسجيل الخروج')}
							variant="danger"
							isDisabled={!app.isOnline || actions.isBusy}
							onPress={() => handleRevoke(session)}
						/>
					) : null}
				</Card>
			))}
			<ActionNotice actions={actions} />
			{sessions?.some((s) => !s.current) ? (
				<Button
					label={tr('Sign out all other sessions', 'إنهاء جميع الجلسات الأخرى')}
					variant="secondary"
					isDisabled={!app.isOnline || actions.isBusy}
					onPress={handleRevokeOthers}
				/>
			) : null}
			<Button
				label={tr('Refresh sessions', 'تحديث الجلسات')}
				variant="ghost"
				isDisabled={!app.isOnline || isLoading}
				onPress={reload}
			/>
		</Card>
	)
}

interface AiUsage {
	userPays: boolean
	month: string
	features: Array<{ feature: string; calls: number; cap: number }>
}

function AiSettings ({ user, onUser }: ProfileProps) {
	const app = useApp()
	const tr = useText()
	const localize = useLocalizedError()
	const actions = useAccountActions()
	const usage = useRemote<AiUsage>('/auth/me/ai-usage')
	const [keyDraft, setKeyDraft] = useState('')
	const [isEditingKey, setIsEditingKey] = useState(false)
	const isEnabled = user.aiFeaturesEnabled ?? true
	const hasKey = Boolean(user.hasAiApiKey)
	const disabled = !app.isOnline || actions.isBusy

	const handleToggle = (value: boolean) => {
		void actions.run(async () => {
			const result = await api<{ user: User }>('/auth/me/ai-preferences', {
				method: 'PATCH',
				json: { aiFeaturesEnabled: value },
			})
			await onUser(result.user)
		}, tr('AI preferences saved', 'تم حفظ إعدادات الذكاء الاصطناعي'))
	}

	const handleSaveKey = () => {
		void actions.run(async () => {
			const apiKey = keyDraft.trim()
			if (apiKey.length < 10 || !apiKey.startsWith('sk-')) {
				throw new FieldError('keyDraft', tr(
					'Enter a valid Anthropic API key',
					'أدخل مفتاح Anthropic API صحيحًا',
				))
			}
			const result = await api<{ user: User }>('/auth/me/ai-key', {
				method: 'POST',
				json: { apiKey },
			})
			setKeyDraft('')
			setIsEditingKey(false)
			await onUser(result.user)
			usage.reload()
		}, tr('API key saved', 'تم حفظ مفتاح API'))
	}

	const handleClearKey = () => {
		void actions.run(async () => {
			const ok = await actions.confirm(
				tr('Remove API key', 'حذف مفتاح API'),
				tr(
					'Remove your personal AI key? Your plan’s usage limits will apply.',
					'هل تريد حذف مفتاح الذكاء الاصطناعي الشخصي؟ ستُطبّق حدود استخدام باقتك.',
				),
			)
			if (!ok) return
			actions.ensureOnline()
			const result = await api<{ user: User }>('/auth/me/ai-key', {
				method: 'DELETE',
			})
			setKeyDraft('')
			setIsEditingKey(false)
			await onUser(result.user)
			usage.reload()
			actions.setMessage(tr('API key removed', 'تم حذف مفتاح API'))
		})
	}

	const labels: Record<string, string> = {
		categorize: tr('Categorization', 'التصنيف'),
		insights: tr('Insights', 'التحليلات'),
		receipt_scan: tr('Receipt scanning', 'مسح الإيصالات'),
		chat: tr('Assistant chat', 'محادثة المساعد'),
	}
	const data = usage.data
	const isNearLimit = Boolean(
		data && !data.userPays &&
		data.features.some((f) => f.cap > 0 && f.calls / f.cap >= 0.7),
	)

	return (
		<Card>
			<AppText variant="heading">{tr('AI settings', 'إعدادات الذكاء الاصطناعي')}</AppText>
			<Toggle
				label={tr('Enable AI features', 'تفعيل ميزات الذكاء الاصطناعي')}
				value={isEnabled}
				onChange={handleToggle}
				isDisabled={disabled}
			/>
			<RemoteState
				isLoading={usage.isLoading}
				error={usage.error ? localize(usage.error) : null}
				hasData={Boolean(data)}
				onRetry={usage.reload}
			/>
			{data ? (
				<>
					<AppText>
						{tr('Usage for', 'الاستخدام خلال')} {isolateLtr(data.month)}
					</AppText>
					{data.userPays ? (
						<AppText isMuted>
							{tr(
								'Your personal key is used, so plan quotas do not apply.',
								'يُستخدم مفتاحك الشخصي، لذلك لا تُطبّق حدود الباقة.',
							)}
						</AppText>
					) : null}
					{data.features.length === 0 ? (
						<AppText isMuted>{tr('No usage recorded', 'لا يوجد استخدام مسجّل')}</AppText>
					) : null}
					{data.features.map((feature) => (
						<AppText key={feature.feature}>
							{labels[feature.feature] || feature.feature}: {data.userPays
								? String(feature.calls)
								: `${feature.calls} / ${feature.cap}`}
						</AppText>
					))}
				</>
			) : null}
			{isNearLimit && !user.isPro ? (
				<Button
					label={tr('View Pro plans', 'عرض باقات Pro')}
					variant="secondary"
					onPress={() => app.navigate('pro')}
				/>
			) : null}
			<AppText variant="heading">{tr('Personal AI key', 'مفتاح الذكاء الاصطناعي الشخصي')}</AppText>
			<AppText isMuted>
				{hasKey
					? tr('A personal Anthropic API key is saved.', 'تم حفظ مفتاح Anthropic API شخصي.')
					: tr('No personal API key is saved.', 'لا يوجد مفتاح API شخصي محفوظ.')}
			</AppText>
			{isEditingKey ? (
				<>
					<Field
						label={tr('Anthropic API key', 'مفتاح Anthropic API')}
						focusRequest={actions.fieldErrors}
						error={actions.fieldErrors['keyDraft']}
						value={keyDraft}
						onChangeText={actions.edit('keyDraft', setKeyDraft)}
						secureTextEntry
						autoCapitalize="none"
						autoCorrect={false}
						autoComplete="off"
						isLtr
						editable={!actions.isBusy}
					/>
					<Button
						label={tr('Save API key', 'حفظ مفتاح API')}
						onPress={handleSaveKey}
						isDisabled={disabled}
						isLoading={actions.isBusy}
					/>
					<Button
						label={tr('Cancel', 'إلغاء')}
						variant="ghost"
						isDisabled={actions.isBusy}
						onPress={() => {
							setKeyDraft('')
							setIsEditingKey(false)
						}}
					/>
				</>
			) : (
				<Button
					label={hasKey
						? tr('Replace API key', 'استبدال مفتاح API')
						: tr('Add API key', 'إضافة مفتاح API')}
					variant="secondary"
					isDisabled={actions.isBusy}
					onPress={() => setIsEditingKey(true)}
				/>
			)}
			{hasKey ? (
				<Button
					label={tr('Remove API key', 'حذف مفتاح API')}
					variant="danger"
					isDisabled={disabled}
					onPress={handleClearKey}
				/>
			) : null}
			<ActionNotice actions={actions} />
		</Card>
	)
}

function DeleteAccount ({ user }: ProfileProps) {
	const app = useApp()
	const tr = useText()
	const { colors } = useAppTheme()
	const actions = useAccountActions()
	const [isOpen, setIsOpen] = useState(false)
	const [confirmation, setConfirmation] = useState('')
	const [isDeleted, setIsDeleted] = useState(false)
	const hasPassword = Boolean(user.hasPassword)

	const handleDelete = () => {
		void actions.run(async () => {
			if (isDeleted) {
				await app.logout()
				return
			}
			if (hasPassword && !confirmation) {
				throw new FieldError('confirmation', tr('Enter your password', 'أدخل كلمة المرور'))
			}
			if (!hasPassword && confirmation.trim().toUpperCase() !== 'DELETE') {
				throw new FieldError('confirmation', tr('Type DELETE to confirm', 'اكتب DELETE للتأكيد'))
			}
			const ok = await actions.confirm(
				tr('Delete account permanently?', 'حذف الحساب نهائيًا؟'),
				tr(
					'Your account and all owned wallets will be deleted. This cannot be undone.',
					'سيتم حذف حسابك وجميع المحافظ التي تملكها. لا يمكن التراجع عن هذا.',
				),
			)
			if (!ok) return
			actions.ensureOnline()
			await api('/auth/me', {
				method: 'DELETE',
				json: hasPassword
					? { password: confirmation }
					: { confirmText: confirmation.trim() },
			})
			setIsDeleted(true)
			setConfirmation('')
			await app.logout()
		})
	}

	return (
		<Card style={{ borderColor: colors.danger }}>
			<AppText variant="heading" style={{ color: colors.danger }}>
				{tr('Delete account', 'حذف الحساب')}
			</AppText>
			<AppText>
				{tr(
					'Permanently deletes your account, wallets, transactions, budgets, and receipts. This cannot be undone.',
					'يحذف حسابك نهائيًا مع كل محافظك ومعاملاتك وميزانياتك وإيصالاتك. لا يمكن التراجع عن هذا.',
				)}
			</AppText>
			{isDeleted ? (
				<Button
					label={tr('Clear this device and sign out', 'مسح بيانات الجهاز وتسجيل الخروج')}
					onPress={handleDelete}
					isDisabled={actions.isBusy}
				/>
			) : !isOpen ? (
				<Button
					label={tr('Delete account', 'حذف الحساب')}
					variant="danger"
					onPress={() => setIsOpen(true)}
				/>
			) : (
				<>
					<AppText>
						{tr(
							'People you shared your wallets with will lose access to them.',
							'سيفقد من شاركتهم محافظك إمكانية الوصول إليها.',
						)}
					</AppText>
					<AppText>
						{tr(
							'Deleting your account stops future subscription renewals.',
							'يؤدي حذف حسابك إلى إيقاف التجديدات المستقبلية لاشتراكاتك.',
						)}
					</AppText>
					{app.view.queue.length > 0 ? (
						<AppText style={{ color: colors.danger }}>
							{tr(
								`${app.view.queue.length} unsynchronized changes on this device will also be deleted.`,
								`سيتم أيضًا حذف ${app.view.queue.length} من التغييرات غير المتزامنة على هذا الجهاز.`,
							)}
						</AppText>
					) : null}
					<Field
						label={hasPassword
							? tr('Enter your password to confirm', 'أدخل كلمة المرور للتأكيد')
							: tr('Type DELETE to confirm', 'اكتب DELETE للتأكيد')}
						focusRequest={actions.fieldErrors}
						error={actions.fieldErrors['confirmation']}
						value={confirmation}
						onChangeText={actions.edit('confirmation', setConfirmation)}
						secureTextEntry={hasPassword}
						autoCapitalize={hasPassword ? 'none' : 'characters'}
						autoCorrect={false}
						isLtr
						editable={!actions.isBusy}
					/>
					<Button
						label={tr('Delete permanently', 'حذف نهائي')}
						variant="danger"
						onPress={handleDelete}
						isDisabled={!app.isOnline || actions.isBusy}
						isLoading={actions.isBusy}
					/>
					<Button
						label={tr('Cancel', 'إلغاء')}
						variant="ghost"
						isDisabled={actions.isBusy}
						onPress={() => {
							setIsOpen(false)
							setConfirmation('')
							actions.setError(null)
						}}
					/>
				</>
			)}
			<ActionNotice actions={actions} />
		</Card>
	)
}
