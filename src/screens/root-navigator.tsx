import { LaunchScreen } from '../ui/launch-screen'
import { storageMessage } from '../sync/storage-mode'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useI18n } from '../i18n/i18n-context'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, BackHandler, Platform, Pressable, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Linking from 'expo-linking'
import * as Notifications from 'expo-notifications'
import { useApp } from '../auth/app-context'
import { TransactionUndo } from '../features/transaction-undo'
import { useDevice } from '../features/device/device-context'
import { useText } from '../i18n/use-text'
import { parseDeepLink, type DeepLink } from '../lib/deep-links'
import { AppText, Screen, StateMessage } from '../ui/primitives'
import { useAppTheme } from '../ui/theme-context'
import { AuthScreen } from './auth-screen'
import { DashboardScreen } from './dashboard-screen'
import { EntitiesScreen } from './entities-screen'
import { HistoryScreen, TransactionScreen, TransferScreen } from './transactions-screen'
import { SyncScreen } from './sync-screen'
import { MoreScreen, SettingsScreen } from './settings-screen'
import { ProScreen } from './pro-screen'
import { InviteScreen, SharingScreen } from './sharing-screen'
import { FeedbackScreen, NotificationsScreen, ReferralsScreen } from './community-screen'
import { ProfileScreen } from './profile-screen'
import { OnboardingScreen } from './onboarding-screen'
import { AnalyticsScreen } from './analytics-screen'
import { DataScreen } from './data-screen'
import { AssistantScreen } from './assistant-screen'

/** Routes authenticated users and preserves links received before sign-in. */
export function RootNavigator () {
	const { isReady } = useApp()
	return <LaunchScreen ready={isReady}><Routes /></LaunchScreen>
}

function Routes () {
	const app = useApp()
	const device = useDevice()
	const tr = useText()
	const { colors } = useAppTheme()
	const { direction } = useI18n()
	const [pending, setPending] = useState<DeepLink | null>(null)
	const [resetToken, setResetToken] = useState<string | undefined>()
	const handledNotifications = useRef(new Set<string>())
	const onboardingSent = useRef<string | null>(null)

	useEffect(() => {
		const receive = (url: string | null) => {
			if (!url) return
			const link = parseDeepLink(url)
			if (link) setPending(link)
		}
		void Linking.getInitialURL().then(receive).catch(() => undefined)
		const subscription = Linking.addEventListener('url', (event) => receive(event.url))

		const receiveNotification = (response: Notifications.NotificationResponse | null) => {
			if (!response) return
			const id = response.notification.request.identifier
			const key = `${id}:${response.notification.date}`
			if (handledNotifications.current.has(key)) return
			handledNotifications.current.add(key)
			const data = response.notification.request.content.data || {}
			const route = typeof data.route === 'string' ? data.route : 'notifications'
			const link = parseDeepLink(`masareefi://${route}`) || {
				name: 'notifications',
				params: {},
			}
			setPending({
				name: link.name,
				params: {
					...link.params,
					userId: typeof data.userId === 'string' ? data.userId : '',
					...(typeof data.notificationId === 'string'
						? { notificationId: data.notificationId }
						: {}),
					fromNotification: true,
				},
			})
		}
		let notificationSubscription: { remove: () => void } | undefined
		if (Platform.OS !== 'web') {
			void Notifications.getLastNotificationResponseAsync()
				.then(receiveNotification)
				.catch(() => undefined)
			notificationSubscription =
				Notifications.addNotificationResponseReceivedListener(receiveNotification)
		}
		return () => {
			subscription.remove()
			notificationSubscription?.remove()
		}
	}, [])

	useEffect(() => {
		if (!pending || !app.isReady) return
		if (pending.name === 'reset') {
			setResetToken(pending.params.token)
			setPending(null)
			return
		}
		if (!app.user || app.isSessionExpired || device.isLocked) return
		setPending(null)
		const owner = pending.params.userId
		if (
			(owner !== undefined && owner !== app.user.id) ||
			(pending.params.fromNotification && !owner)
		) {
			const title = tr('Unavailable', 'غير متاح')
			const message = tr(
				'This item belongs to a different account.',
				'هذا العنصر يخص حسابًا آخر.',
			)
			if (Platform.OS === 'web') globalThis.alert?.(`${title}\n${message}`)
			else Alert.alert(title, message)
			return
		}
		if (pending.params.bankAccountId) {
			const bank = app.view.records.BankAccount.find(
				(b) => b.id === pending.params.bankAccountId,
			)
			if (!bank) return
		}
		app.navigate(pending.name, pending.params)
	}, [pending, app, device.isLocked, tr])

	useEffect(() => {
		if (!app.user || app.isSyncing || !app.view.lastSyncedAt) return
		if (
			app.user.onboardingDone === false &&
			app.view.records.BankAccount.length === 0 &&
			onboardingSent.current !== app.user.id
		) {
			onboardingSent.current = app.user.id
			app.navigate('onboarding')
		}
	}, [app])

	useEffect(() => {
		const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
			if (device.isLocked) return true
			if (app.canGoBack) {
				app.goBack()
				return true
			}
			return false
		})
		return () => subscription.remove()
	}, [app, device.isLocked])

	if (!app.isReady) return null
	if (app.startupError) {
		return (
			<Screen>
				<StateMessage
					title={tr('Could not open local data', 'تعذر فتح البيانات المحلية')}
					description={storageMessage(app.startupError, tr)}
				/>
			</Screen>
		)
	}
	if (!app.user || app.isSessionExpired || resetToken) {
		return (
			<View style={{ flex: 1 }}>
				<AuthScreen
						initialResetToken={resetToken}
						onResetDone={() => setResetToken(undefined)}
					/>
			</View>
		)
	}

	let content: ReactNode
	switch (app.route.name) {
		case 'dashboard': content = <DashboardScreen />; break
		case 'history':
		case 'bank-history': content = <HistoryScreen />; break
		case 'accounts': content = <EntitiesScreen entity="Account" />; break
		case 'bank-accounts': content = <EntitiesScreen entity="BankAccount" />; break
		case 'categories': content = <EntitiesScreen entity="Category" />; break
		case 'category-items': content = <EntitiesScreen entity="CategoryItem" />; break
		case 'contacts': content = <EntitiesScreen entity="Contact" />; break
		case 'debts': content = <EntitiesScreen entity="Debt" />; break
		case 'budgets': content = <EntitiesScreen entity="Budget" />; break
		case 'goals': content = <EntitiesScreen entity="SavingsGoal" />; break
		case 'recurring': content = <EntitiesScreen entity="RecurringRule" />; break
		case 'lists': content = <EntitiesScreen entity="ShoppingList" />; break
		case 'list': content = <EntitiesScreen entity="ListItem" />; break
		case 'transaction': content = <TransactionScreen />; break
		case 'transfer': content = <TransferScreen />; break
		case 'sync': content = <SyncScreen />; break
		case 'more': content = <MoreScreen />; break
		case 'settings': content = <SettingsScreen />; break
		case 'pro': content = <ProScreen />; break
		case 'sharing': content = <SharingScreen />; break
		case 'invite': content = <InviteScreen />; break
		case 'referrals': content = <ReferralsScreen />; break
		case 'notifications': content = <NotificationsScreen />; break
		case 'feedback': content = <FeedbackScreen />; break
		case 'profile': content = <ProfileScreen />; break
		case 'onboarding': content = <OnboardingScreen />; break
		case 'analytics': content = <AnalyticsScreen />; break
		case 'data': content = <DataScreen />; break
		case 'assistant': content = <AssistantScreen />; break
		default:
			content = (
				<Screen onBack={app.goBack}>
					<StateMessage title={tr('Screen not found', 'الشاشة غير موجودة')} />
				</Screen>
			)
	}

	const icons = ['home', 'receipt', 'wallet', 'pie-chart', 'grid'] as const
	const tabs = [
		['dashboard', tr('Home', 'الرئيسية')],
		['history', tr('Activity', 'العمليات')],
		['accounts', tr('Wallets', 'المحافظ')],
		['analytics', tr('Reports', 'التقارير')],
		['more', tr('More', 'المزيد')],
	]

	return (
		<View style={{ flex: 1, backgroundColor: colors.background }}>
			<View
				key={`${app.user.id}:${app.route.name}:${JSON.stringify(app.route.params || {})}`}
				style={{ flex: 1 }}
			>
				{content}
			</View>
			<TransactionUndo />
			<SafeAreaView
				edges={['bottom']}
				style={{
					flexDirection: 'row',
					direction,
					borderTopWidth: 1,
					borderColor: colors.border,
					backgroundColor: colors.surface,
				}}
			>
				{tabs.map(([name, label], index) => {
					const isSelected = app.route.name === name
					return (
						<Pressable
							key={name}
							accessibilityRole="tab"
							accessibilityState={{ selected: isSelected }}
							accessibilityLabel={label}
							onPress={() => app.navigate(name)}
							style={{
								flex: 1,
								minHeight: 68,
								alignItems: 'center',
								justifyContent: 'center',
								paddingHorizontal: 2,
								paddingVertical: 5,
							}}
						>
							<View style={{ paddingVertical: 4, paddingHorizontal: 14, borderRadius: 24, backgroundColor: isSelected ? colors.primarySoft : 'transparent' }}>
								<Ionicons name={isSelected ? icons[index] : `${icons[index]}-outline`} size={21} color={isSelected ? colors.primary : colors.muted} />
							</View>
							<AppText
								variant="caption"
								isCentered
								style={{ color: isSelected ? colors.primaryInk : colors.muted }}
							>
								{label}
							</AppText>
						</Pressable>
					)
				})}
			</SafeAreaView>
		</View>
	)
}
