import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useRef,
	useState,
	type ReactNode,
} from 'react'
import { AppState, Platform, View } from 'react-native'
import * as LocalAuthentication from 'expo-local-authentication'
import * as Notifications from 'expo-notifications'
import { widgets } from '../../../modules/masareefi-widgets'
import { api } from '../../api/client'
import { registerLogoutCleanup, useApp } from '../../auth/app-context'
import { useI18n } from '../../i18n/i18n-context'
import { useText } from '../../i18n/use-text'
import { budgetProgress } from '../../lib/finance'
import { addMoney, formatMoney } from '../../lib/money'
import { secureDelete, secureGet, secureSet } from '../../lib/secure-storage'
import { isExternalActivity } from '../../lib/external-activity'
import {
	AppText,
	Button,
	Field,
	Loading,
	PrivacyContext,
	Screen,
} from '../../ui/primitives'

interface DevicePreferences {
	lock: boolean
	reminders: boolean
	showWidgetAmounts: boolean
}

interface DeviceContextValue {
	preferences: DevicePreferences
	isLocked: boolean
	setLock: (enabled: boolean) => Promise<void>
	setReminders: (enabled: boolean) => Promise<boolean>
	setShowWidgetAmounts: (enabled: boolean) => Promise<void>
}

const DEFAULTS: DevicePreferences = {
	lock: false,
	reminders: false,
	showWidgetAmounts: false,
}

const DeviceContext = createContext<DeviceContextValue | null>(null)

/** Clears notifications and home-screen widget data from this device. */
export async function clearDeviceData (): Promise<void> {
	widgets?.clear()
	widgets?.setSecureScreen(false)
	if (Platform.OS !== 'web') {
		await Notifications.cancelAllScheduledNotificationsAsync().catch(() => undefined)
		await Notifications.dismissAllNotificationsAsync().catch(() => undefined)
	}
}

/** Provides app locking, optional reminders, and private home-screen widgets. */
export function DeviceProvider ({ children }: { children: ReactNode }) {
	const app = useApp()
	const { locale } = useI18n()
	const tr = useText()
	const userId = app.user?.id || null
	const [preferences, setPreferences] = useState<DevicePreferences>(DEFAULTS)
	const [loadedFor, setLoadedFor] = useState<string | null>(null)
	const [isLocked, setIsLocked] = useState(false)
	const [isObscured, setIsObscured] = useState(false)
	const [password, setPassword] = useState('')
	const [challenge, setChallenge] = useState<string | null>(null)
	const [code, setCode] = useState('')
	const [invalid, setInvalid] = useState<{ message: string }>()
	const [error, setError] = useState<string | null>(null)
	const [isBusy, setIsBusy] = useState(false)
	const prefsRef = useRef(preferences)
	const authenticating = useRef(false)
	const userRef = useRef(userId)
	userRef.current = userId
	const notificationQueue = useRef<Promise<unknown>>(Promise.resolve())

	useEffect(() => {
		let active = true
		setLoadedFor(null)
		if (!userId) {
			prefsRef.current = DEFAULTS
			setPreferences(DEFAULTS)
			setIsLocked(false)
			return
		}
		void secureGet(`masareefi.device.${userId}`)
			.then((raw) => {
				if (!active) return
				const value = raw
					? { ...DEFAULTS, ...JSON.parse(raw) as DevicePreferences }
					: DEFAULTS
				prefsRef.current = value
				setPreferences(value)
				setIsLocked(value.lock)
				widgets?.setSecureScreen(value.lock)
				setLoadedFor(userId)
			})
			.catch(() => {
				if (!active) return
				// Fail closed if the lock preference cannot be read.
				const value = { ...DEFAULTS, lock: true }
				prefsRef.current = value
				setPreferences(value)
				setIsLocked(true)
				setLoadedFor(userId)
			})
		return () => {
			active = false
		}
	}, [userId])

	useEffect(() => registerLogoutCleanup(async () => {
		const id = userRef.current
		prefsRef.current = DEFAULTS
		await notificationQueue.current.catch(() => undefined)
		await clearDeviceData()
		if (id) await secureDelete(`masareefi.device.${id}`)
		setPreferences(DEFAULTS)
		setIsLocked(false)
	}), [])

	useEffect(() => {
		const subscription = AppState.addEventListener('change', (state) => {
			if (!prefsRef.current.lock || authenticating.current) return
			if (state === 'background') {
				if (!isExternalActivity()) setIsLocked(true)
				setIsObscured(true)
			} else if (state === 'inactive') {
				setIsObscured(true)
			} else if (state === 'active') {
				setIsObscured(false)
			}
		})
		return () => subscription.remove()
	}, [])

	const authenticate = useCallback(async (): Promise<boolean> => {
		if (Platform.OS === 'web') return false
		authenticating.current = true
		try {
			const result = await LocalAuthentication.authenticateAsync({
				promptMessage: tr('Unlock Masareefi', 'فتح مصاريفي'),
				cancelLabel: tr('Cancel', 'إلغاء'),
				disableDeviceFallback: false,
			})
			return result.success
		} catch {
			return false
		} finally {
			setTimeout(() => {
				authenticating.current = false
			}, 500)
		}
	}, [tr])

	const save = async (next: DevicePreferences) => {
		if (!userId) return
		await secureSet(`masareefi.device.${userId}`, JSON.stringify(next))
		prefsRef.current = next
		setPreferences(next)
		widgets?.setSecureScreen(next.lock)
	}

	const setLock = async (enabled: boolean) => {
		const ok = await authenticate()
		if (!ok) {
			throw new Error(tr(
				'Authentication failed. Set up a fingerprint or screen lock on your device.',
				'فشل التحقق. فعّل البصمة أو قفل الشاشة على جهازك.',
			))
		}
		await save({ ...prefsRef.current, lock: enabled })
	}

	const setReminders = async (enabled: boolean): Promise<boolean> => {
		if (enabled) {
			if (Platform.OS === 'web') return false
			if (Platform.OS === 'android') {
				await Notifications.setNotificationChannelAsync('masareefi-reminders', {
					name: tr('Financial reminders', 'تذكيرات مالية'),
					importance: Notifications.AndroidImportance.DEFAULT,
					lockscreenVisibility: Notifications.AndroidNotificationVisibility.SECRET,
				})
			}
			const permission = await Notifications.requestPermissionsAsync()
			if (!permission.granted) {
				await save({ ...prefsRef.current, reminders: false })
				return false
			}
		}
		await save({ ...prefsRef.current, reminders: enabled })
		return true
	}

	const setShowWidgetAmounts = async (enabled: boolean) => {
		await save({ ...prefsRef.current, showWidgetAmounts: enabled })
	}

	useEffect(() => {
		if (!userId || loadedFor !== userId) return
		const now = new Date()
		const totals: Record<string, number> = {}
		for (const account of app.view.records.Account) {
			if (!account.isArchived && totals[account.currency] === undefined) {
				totals[account.currency] = 0
			}
		}
		for (const tx of app.view.records.Transaction) {
			if (tx.type !== 'EXPENSE') continue
			const date = new Date(tx.date)
			if (date.getMonth() !== now.getMonth() || date.getFullYear() !== now.getFullYear()) continue
			const currency = app.view.records.Account.find((a) => a.id === tx.accountId)?.currency || 'SAR'
			totals[currency] = addMoney(totals[currency] || 0, tx.amount, currency)
		}
		const summary = Object.entries(totals)
			.map(([currency, amount]) => formatMoney(amount, currency, locale))
			.join('\n')
		widgets?.update(userId, locale, summary, preferences.showWidgetAmounts)
	}, [userId, loadedFor, app.view.records, locale, preferences.showWidgetAmounts])

	useEffect(() => {
		if (!userId || loadedFor !== userId || Platform.OS === 'web') return
		const timer = setTimeout(() => {
			notificationQueue.current = notificationQueue.current
				.catch(() => undefined)
				.then(async () => {
					if (userRef.current !== userId) return
					const scheduled = await Notifications.getAllScheduledNotificationsAsync()
					const pendingBudgets = new Set(
						scheduled
							.filter((n) => n.identifier.startsWith('budget-'))
							.map((n) => n.identifier),
					)
					for (const notification of scheduled) {
						if (
							!prefsRef.current.reminders ||
							!notification.identifier.startsWith('budget-')
						) {
							await Notifications.cancelScheduledNotificationAsync(notification.identifier)
						}
					}
					if (!prefsRef.current.reminders) return
					const permission = await Notifications.getPermissionsAsync()
					if (!permission.granted) return
					const records = app.view.records
					const now = Date.now()
					const reminders: { id: string; date: Date; route: string; body: string }[] = []
					const ar = locale === 'ar'

					for (const rule of records.RecurringRule) {
						if (!rule.isActive) continue
						const date = new Date(rule.nextRunAt)
						if (date.getTime() > now) {
							reminders.push({
								id: `recurring-${rule.id}`,
								date,
								route: 'recurring',
								body: ar ? 'لديك عملية متكررة مستحقة.' : 'You have a recurring transaction due.',
							})
						}
					}
					for (const debt of records.Debt) {
						if (debt.status === 'PAID' || !debt.endDate) continue
						const date = new Date(debt.endDate)
						if (date.getTime() > now) {
							reminders.push({
								id: `debt-${debt.id}`,
								date,
								route: 'debts',
								body: ar ? 'لديك دين يستحق قريبًا.' : 'You have a debt payment due.',
							})
						}
					}
					const month = new Date().toISOString().slice(0, 7)
					for (const budget of records.Budget) {
						const currency = records.Account.find((a) => a.id === budget.accountId)?.currency || 'SAR'
						const progress = budgetProgress(budget, records.Transaction, currency)
						if (progress.progress < 0.8) continue
						const key = `budget-notified:${budget.id}:${budget.period}:${month}:${progress.progress >= 1 ? 100 : 80}`
						if (
							pendingBudgets.has(`budget-${budget.id}`) ||
							await app.store?.getCache(key)
						) continue
						reminders.push({
							id: `budget-${budget.id}`,
							date: new Date(Date.now() + 5000),
							route: 'budgets',
							body: ar ? 'اقتربت من حد إحدى ميزانياتك أو تجاوزته.' : 'You are near or over one of your budgets.',
						})
						await app.store?.setCache(key, true)
					}
					reminders.sort((a, b) => a.date.getTime() - b.date.getTime())
					for (const reminder of reminders.slice(0, 50)) {
						if (userRef.current !== userId) return
						await Notifications.scheduleNotificationAsync({
							identifier: reminder.id,
							content: {
								title: ar ? 'مصاريفي' : 'Masareefi',
								body: reminder.body,
								data: { userId, route: reminder.route },
							},
							trigger: {
								type: Notifications.SchedulableTriggerInputTypes.DATE,
								date: reminder.date,
								channelId: 'masareefi-reminders',
							},
						})
					}
				})
				.catch(() => undefined)
		}, 1000)
		return () => clearTimeout(timer)
	}, [userId, loadedFor, preferences.reminders, app.view.records, app.store, locale])

	useEffect(() => {
		if (Platform.OS === 'web') return
		Notifications.setNotificationHandler({
			handleNotification: async () => ({
				shouldShowBanner: true,
				shouldShowList: true,
				shouldPlaySound: false,
				shouldSetBadge: false,
			}),
		})
	}, [])

	const handleUnlock = async () => {
		setError(null)
		if (await authenticate()) {
			setIsLocked(false)
			setIsObscured(false)
		} else {
			setError(tr(
				'Could not unlock. Try again or use your account password.',
				'تعذر فتح التطبيق. حاول مجددًا أو استخدم كلمة مرور حسابك.',
			))
		}
	}

	const handlePassword = async () => {
		if (!app.user) return
		setError(null)
		if (challenge ? !code.trim() : !password) {
			setInvalid({ message: challenge ? tr('Enter the verification code', 'أدخل رمز التحقق') : tr('Enter your password', 'أدخل كلمة المرور') })
			return
		}
		setInvalid(undefined)
		setIsBusy(true)
		try {
			const result = challenge
				? await api('/auth/2fa/verify', {
						method: 'POST',
						auth: false,
						json: { challengeToken: challenge, code: code.trim() },
					})
				: await api('/auth/login', {
						method: 'POST',
						auth: false,
						json: { email: app.user.email, password },
					})
			setPassword('')
			if (result.requires2fa) {
				setChallenge(result.challengeToken)
				return
			}
			if (result.user?.id !== app.user.id || !result.tokens) {
				throw new Error(tr('Authentication failed', 'فشل التحقق'))
			}
			await app.acceptAuth(result)
			setChallenge(null)
			setCode('')
			setIsLocked(false)
			setIsObscured(false)
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err))
		} finally {
			setIsBusy(false)
		}
	}

	let content: ReactNode = null
	if (userId && loadedFor !== userId) {
		content = <Loading />
	} else if (userId && (isLocked || isObscured)) {
		content = (
			<Screen title={tr('Masareefi is locked', 'مصاريفي مقفل')}>
				<AppText>{tr('Unlock to view your financial data.', 'افتح القفل لعرض بياناتك المالية.')}</AppText>
				<Button label={tr('Unlock', 'فتح القفل')} onPress={() => void handleUnlock()} />
				{challenge ? (
					<Field
						label={tr('Verification code', 'رمز التحقق')}
						value={code}
						focusRequest={invalid} error={invalid?.message}
						onChangeText={value => { setInvalid(undefined); setCode(value) }}
						keyboardType="number-pad"
						isLtr
					/>
				) : (
					<Field
						label={tr('Account password', 'كلمة مرور الحساب')}
						value={password}
						focusRequest={invalid} error={invalid?.message}
						onChangeText={value => { setInvalid(undefined); setPassword(value) }}
						secureTextEntry
						isLtr
					/>
				)}
				<Button
					label={tr('Unlock with password', 'فتح باستخدام كلمة المرور')}
					variant="secondary"
					isLoading={isBusy}
					onPress={() => void handlePassword()}
				/>
				{error ? <AppText accessibilityRole="alert">{error}</AppText> : null}
				<Button
					label={tr('Sign out', 'تسجيل الخروج')}
					variant="ghost"
					onPress={() => void app.logout()}
				/>
			</Screen>
		)
	}

	return (
		<DeviceContext.Provider value={{
			preferences,
			isLocked: isLocked || isObscured,
			setLock,
			setReminders,
			setShowWidgetAmounts,
		}}>
			<View style={{ flex: 1 }}>
				<View
					style={{ flex: 1, display: content ? 'none' : 'flex' }}
					importantForAccessibility={content ? 'no-hide-descendants' : 'auto'}
					accessibilityElementsHidden={Boolean(content)}
				>
					<PrivacyContext.Provider value={Boolean(content)}>
						{children}
					</PrivacyContext.Provider>
				</View>
				{content}
			</View>
		</DeviceContext.Provider>
	)
}

/** Returns device privacy and reminder settings. */
export function useDevice (): DeviceContextValue {
	const context = useContext(DeviceContext)
	if (!context) throw new Error('useDevice must be used within DeviceProvider')
	return context
}
