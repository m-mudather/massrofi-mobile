import { FieldError } from '../lib/field-errors'
import { useExpiryClock } from '../lib/use-expiry-clock'
import { useEffect, useRef, useState } from 'react'
import { Image, View } from 'react-native'
import { api, ApiError, getSession } from '../api/client'
import { useApp } from '../auth/app-context'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { isolateLtr } from '../i18n/translations'
import { pickImage } from '../lib/images'
import {
	RemoteState,
	Row,
	Select,
	useRemote,
} from '../ui/forms'
import {
	AppText,
	Button,
	Card,
	Field,
	Loading,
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

interface ReferralStatus {
	sentThisMonth: number
	invitesRemaining: number
	acceptedTotal: number
	progressToNextReward: number
	acceptsUntilReward: number
	pendingInvites: number
	referralBonusEndsAt: string | null
	referralBonusActive: boolean
	invitesPerMonth: number
	acceptsPerReward: number
}

interface ReferralInvite {
	id: string
	email: string
	expiresAt: string
	acceptedAt: string | null
	month: string
}

/** Displays referral rewards and sends referral invitations. */
export function ReferralsScreen () {
	const { user } = useApp()
	return <ReferralsContent key={user?.id || 'none'} />
}

function ReferralsContent () {
	const now = useExpiryClock()
	const app = useApp()
	const tr = useText()
	const { colors } = useAppTheme()
	const localize = useLocalizedError()
	const dateText = useDateText()
	const actions = useAccountActions()
	const status = useRemote<ReferralStatus>(
		app.user ? '/api/referrals/status' : null,
	)
	const invites = useRemote<{ invites: ReferralInvite[] }>(
		app.user ? '/api/referrals/invites' : null,
	)
	const [email, setEmail] = useState('')
	const s = status.data
	const pending = (invites.data?.invites || []).filter((i) => !i.acceptedAt)
	const isLimited = Boolean(s && s.invitesRemaining <= 0)

	const refresh = () => {
		status.reload()
		invites.reload()
	}

	const handleSend = () => {
		void actions.run(async () => {
			const address = email.trim().toLowerCase()
			if (!isValidEmail(address)) {
				throw new FieldError('email', tr('Enter a valid email address', 'أدخل بريدًا إلكترونيًا صحيحًا'))
			}
			if (address === app.user?.email.toLowerCase()) {
				throw new FieldError('email', tr('You cannot invite yourself', 'لا يمكنك دعوة نفسك'))
			}
			if (isLimited) {
				throw new Error(tr(
					'You have reached this month’s invitation limit',
					'لقد وصلت إلى حد الدعوات لهذا الشهر',
				))
			}
			try {
				await api('/api/referrals/invites', {
					method: 'POST',
					json: { email: address },
				})
			} catch (err) {
				if (err instanceof ApiError && err.status === 429) status.reload()
				throw err
			}
			setEmail('')
			refresh()
		}, tr('Invitation sent', 'تم إرسال الدعوة'))
	}

	if (!app.user) {
		return (
			<AccountFrame title={tr('Invite friends', 'ادعُ أصدقاءك')}>
				<StateMessage title={tr('Sign in to continue', 'سجّل الدخول للمتابعة')} />
			</AccountFrame>
		)
	}

	return (
		<AccountFrame title={tr('Invite friends', 'ادعُ أصدقاءك')}>
			<RemoteState
				isLoading={status.isLoading}
				error={status.error ? localize(status.error) : null}
				hasData={Boolean(s)}
				onRetry={status.reload}
			/>
			{s ? (
				<Card>
					<AppText>
						{tr(
							`Send up to ${s.invitesPerMonth} invitations per month. Every ${s.acceptsPerReward} friends who join earn you 30 days of Starter.`,
							`أرسل حتى ${s.invitesPerMonth} دعوات شهريًا. كل ${s.acceptsPerReward} أصدقاء ينضمون يمنحونك ٣٠ يومًا من باقة Starter.`,
						)}
					</AppText>
					<AppText>
						{tr('Remaining invitations this month', 'الدعوات المتبقية هذا الشهر')}: {s.invitesRemaining}
					</AppText>
					<AppText>
						{tr('Friends joined', 'الأصدقاء الذين انضموا')}: {s.acceptedTotal}
					</AppText>
					<AppText>
						{tr('Progress to next reward', 'التقدم نحو المكافأة التالية')}: {s.progressToNextReward} / {s.acceptsPerReward}
					</AppText>
					<View
						accessibilityRole="progressbar"
						accessibilityValue={{
							min: 0,
							max: s.acceptsPerReward,
							now: s.progressToNextReward,
						}}
						style={{
							height: 8,
							borderRadius: 4,
							overflow: 'hidden',
							backgroundColor: colors.border,
						}}
					>
						<View
							style={{
								height: 8,
								backgroundColor: colors.primary,
								width: `${Math.min(
									100,
									Math.max(
										0,
										s.progressToNextReward / Math.max(1, s.acceptsPerReward) * 100,
									),
								)}%`,
							}}
						/>
					</View>
					<AppText>
						{tr('Pending invitations', 'الدعوات المعلقة')}: {s.pendingInvites}
					</AppText>
					{s.referralBonusActive && s.referralBonusEndsAt ? (
						<AppText style={{ color: colors.income }}>
							{tr('Starter bonus active until', 'مكافأة Starter نشطة حتى')} {dateText(s.referralBonusEndsAt)}
						</AppText>
					) : (
						<AppText isMuted>
							{tr('No active referral bonus', 'لا توجد مكافأة إحالة نشطة')}
						</AppText>
					)}
				</Card>
			) : null}
			<Card>
				<AppText variant="heading">{tr('Send a referral', 'إرسال دعوة إحالة')}</AppText>
				{isLimited ? (
					<AppText style={{ color: colors.danger }}>
						{tr(
							'You have used all invitations for this month.',
							'لقد استخدمت جميع دعوات هذا الشهر.',
						)}
					</AppText>
				) : null}
				<Field
					label={tr('Friend’s email', 'بريد الصديق')}
					focusRequest={actions.fieldErrors}
					error={actions.fieldErrors['email']}
					value={email}
					onChangeText={actions.edit('email', setEmail)}
					keyboardType="email-address"
					autoCapitalize="none"
					autoCorrect={false}
					isLtr
					editable={!actions.isBusy}
				/>
				<ActionNotice actions={actions} />
				<Button
					label={tr('Send invitation', 'إرسال الدعوة')}
					onPress={handleSend}
					isDisabled={!app.isOnline || !s || isLimited || actions.isBusy}
					isLoading={actions.isBusy}
				/>
			</Card>
			<AppText variant="heading">
				{tr('Pending invitations', 'الدعوات المعلقة')}
			</AppText>
			<RemoteState
				isLoading={invites.isLoading}
				error={invites.error ? localize(invites.error) : null}
				hasData={Boolean(invites.data)}
				onRetry={invites.reload}
			/>
			{invites.data && pending.length === 0 ? (
				<StateMessage title={tr('No pending invitations', 'لا توجد دعوات معلقة')} />
			) : null}
			{pending.map((invite) => {
				const isExpired = new Date(invite.expiresAt).getTime() < now
				return (
					<Card key={invite.id}>
						<AppText>{isolateLtr(invite.email)}</AppText>
						<AppText variant="caption" isMuted>
							{isExpired ? tr('Expired', 'منتهية') : tr('Expires', 'تنتهي في')} {dateText(invite.expiresAt)}
						</AppText>
					</Card>
				)
			})}
			<Button
				label={tr('Refresh', 'تحديث')}
				variant="ghost"
				onPress={refresh}
				isDisabled={!app.isOnline}
			/>
		</AccountFrame>
	)
}

interface AppNotification {
	id: string
	userId: string
	type: string
	titleAr: string
	titleEn: string
	bodyAr: string
	bodyEn: string
	href?: string | null
	meta?: string | null
	readAt?: string | null
	createdAt: string
	inviteStatus?: 'pending' | 'accepted' | 'expired' | 'cancelled' | null
}

interface NotificationResponse {
	notifications: AppNotification[]
	unread: number
}

type PreferenceKey =
	| 'emailEnabled'
	| 'budgetAlerts'
	| 'recurringAlerts'
	| 'debtAlerts'
	| 'inviteAlerts'

type Preferences = Record<PreferenceKey, boolean>

interface Destination {
	name: string
	params?: Record<string, any>
}

const ALLOWED_ROUTES = new Set([
	'dashboard', 'history', 'accounts', 'more', 'transaction', 'transfer',
	'sync', 'categories', 'debts', 'budgets', 'goals', 'recurring', 'lists',
	'list', 'sharing', 'referrals', 'notifications', 'feedback', 'profile',
	'onboarding', 'analytics', 'data', 'assistant', 'pro', 'settings',
])

function decode (value: string): string | null {
	try {
		return decodeURIComponent(value)
	} catch {
		return null
	}
}

function destinationFor (notification: AppNotification): Destination | null {
	const href = notification.href || ''
	let path = href.split(/[?#]/)[0]
	if (!path.startsWith('/') || path.startsWith('//')) path = ''
	const parts = path.split('/').filter(Boolean)
	if (parts[0] === 'ar' || parts[0] === 'en') parts.shift()

	if (notification.type === 'INVITE') {
		if (notification.inviteStatus !== 'pending') return null
		let token: string | null = null
		if (notification.meta) {
			try {
				const meta = JSON.parse(notification.meta)
				if (typeof meta?.inviteToken === 'string') token = meta.inviteToken
			} catch {
				// Fall back to the notification link when metadata is invalid.
			}
		}
		if (!token && parts[0] === 'invite' && parts[1]) token = decode(parts[1])
		return token ? { name: 'invite', params: { token, kind: 'invite' } } : null
	}
	if (parts[0] === 'invite' && parts[1]) {
		const token = decode(parts[1])
		return token ? { name: 'invite', params: { token, kind: 'invite' } } : null
	}
	if (parts[0] === 'referral' && parts[1]) {
		const token = decode(parts[1])
		return token ? { name: 'invite', params: { token, kind: 'referral' } } : null
	}
	if (parts[0] === 'lists' && parts[1]) {
		const id = decode(parts[1])
		return id ? { name: 'list', params: { id } } : null
	}
	if (parts[0] === 'add') return { name: 'transaction' }
	if (parts[0] && ALLOWED_ROUTES.has(parts[0])) return { name: parts[0] }
	return null
}

function belongsTo (notification: AppNotification, userId?: string): boolean {
	return Boolean(userId && notification.userId === userId)
}

/** Displays notifications, verified notification details, and preferences. */
export function NotificationsScreen () {
	const { user, route } = useApp()
	const tr = useText()
	const params = route.params || {}
	const hasUser = Object.prototype.hasOwnProperty.call(params, 'userId') &&
		params.userId !== undefined
	if (!user || (hasUser && params.userId !== user.id)) {
		return (
			<AccountFrame title={tr('Notifications', 'التنبيهات')}>
				<StateMessage
					title={tr('Notification unavailable', 'التنبيه غير متاح')}
					description={tr(
						'This notification is not available for the current account.',
						'هذا التنبيه غير متاح للحساب الحالي.',
					)}
				/>
			</AccountFrame>
		)
	}
	return (
		<NotificationsContent
			key={`${user.id}:${params.notificationId || ''}`}
			initialId={params.notificationId ? String(params.notificationId) : null}
		/>
	)
}

function NotificationsContent ({ initialId }: { initialId: string | null }) {
	const app = useApp()
	const tr = useText()
	const { locale } = useI18n()
	const { colors } = useAppTheme()
	const localize = useLocalizedError()
	const dateText = useDateText()
	const actions = useAccountActions()
	const [selectedId, setSelectedId] = useState<string | null>(initialId)
	const [isUnreadOnly, setIsUnreadOnly] = useState(false)
	const [limit, setLimit] = useState(40)
	const path = `/api/notifications?limit=${limit}${isUnreadOnly ? '&unreadOnly=true' : ''}`
	const remote = useRemote<NotificationResponse>(path)
	const prefs = useRemote<{ prefs: Preferences }>('/api/notification-preferences')
	const [readIds, setReadIds] = useState<Record<string, string>>({})
	const userId = app.user!.id

	useEffect(() => {
		if (!remote.isLoading && !remote.error && remote.data) {
			setReadIds({})
		}
	}, [remote.data, remote.isLoading, remote.error])

	const items = (remote.data?.notifications || [])
		.filter((n) => belongsTo(n, userId))
		.map((n) => readIds[n.id] ? { ...n, readAt: readIds[n.id] } : n)
	const newlyRead = (remote.data?.notifications || [])
		.filter((n) => belongsTo(n, userId) && !n.readAt && readIds[n.id]).length
	const unread = Math.max(0, (remote.data?.unread || 0) - newlyRead)

	const titleOf = (n: AppNotification) =>
		locale === 'ar' ? n.titleAr || n.titleEn : n.titleEn || n.titleAr
	const bodyOf = (n: AppNotification) =>
		locale === 'ar' ? n.bodyAr || n.bodyEn : n.bodyEn || n.bodyAr
	const inviteLabels = {
		pending: tr('Pending', 'قيد الانتظار'),
		accepted: tr('Accepted', 'تم القبول'),
		expired: tr('Expired', 'منتهية'),
		cancelled: tr('Cancelled', 'ملغاة'),
	}

	const markRead = async (notification: AppNotification) => {
		if (
			!belongsTo(notification, userId) ||
			getSession()?.user.id !== userId
		) {
			throw new Error(tr('Notification unavailable', 'التنبيه غير متاح'))
		}
		actions.ensureOnline()
		const result = await api<{ notification: AppNotification }>(
			`/api/notifications/${encodeURIComponent(notification.id)}/read`,
			{ method: 'PATCH' },
		)
		if (!result?.notification || !belongsTo(result.notification, userId)) {
			throw new Error(tr('Notification unavailable', 'التنبيه غير متاح'))
		}
		const readAt = result.notification.readAt || new Date().toISOString()
		setReadIds((current) => ({ ...current, [notification.id]: readAt }))
		if (app.store) {
			const cached = await app.store.getCache<NotificationResponse>(`remote:${path}`)
			if (cached) {
				const wasUnread = cached.notifications.some(
					(n) => n.id === notification.id && !n.readAt,
				)
				await app.store.setCache(`remote:${path}`, {
					...cached,
					unread: Math.max(0, cached.unread - (wasUnread ? 1 : 0)),
					notifications: cached.notifications.map((n) =>
						n.id === notification.id ? { ...n, readAt } : n,
					),
				})
			}
		}
		return readAt
	}

	const handleMarkAll = () => {
		void actions.run(async () => {
			await api('/api/notifications/read-all', { method: 'POST' })
			const now = new Date().toISOString()
			setReadIds(Object.fromEntries(items.map((n) => [n.id, n.readAt || now])))
			if (app.store && remote.data) {
				await app.store.setCache(`remote:${path}`, {
					unread: 0,
					notifications: isUnreadOnly
						? []
						: remote.data.notifications.map((n) => ({
							...n,
							readAt: n.readAt || now,
						})),
				})
			}
			remote.reload()
		}, tr('All notifications marked as read', 'تم تعليم جميع التنبيهات كمقروءة'))
	}

	const handlePreference = (key: PreferenceKey, value: boolean) => {
		void actions.run(async () => {
			const result = await api<{ prefs: Preferences }>(
				'/api/notification-preferences',
				{ method: 'PATCH', json: { [key]: value } },
			)
			await app.store?.setCache('remote:/api/notification-preferences', result)
			setPreferenceOverride(result.prefs)
		}, tr('Preferences saved', 'تم حفظ الإعدادات'))
	}

	const [preferenceOverride, setPreferenceOverride] = useState<Preferences | null>(null)
	useEffect(() => {
		if (!prefs.isLoading && !prefs.error && prefs.data) {
			setPreferenceOverride(null)
		}
	}, [prefs.data, prefs.isLoading, prefs.error])
	const currentPrefs = preferenceOverride || prefs.data?.prefs

	const closeDetail = () => {
		if (initialId && app.canGoBack) {
			app.goBack()
			return
		}
		setSelectedId(null)
		remote.reload()
	}

	if (selectedId) {
		return (
			<NotificationDetail
				key={selectedId}
				id={selectedId}
				listPath={path}
				onClose={closeDetail}
				onRead={markRead}
				titleOf={titleOf}
				bodyOf={bodyOf}
				inviteLabels={inviteLabels}
			/>
		)
	}

	const preferenceOptions: Array<{ key: PreferenceKey; label: string }> = [
		{ key: 'emailEnabled', label: tr('Email notifications', 'رسائل البريد') },
		{ key: 'budgetAlerts', label: tr('Budget alerts', 'تنبيهات الميزانية') },
		{ key: 'recurringAlerts', label: tr('Recurring payments', 'الدفعات المتكررة') },
		{ key: 'debtAlerts', label: tr('Debt due dates', 'استحقاقات الديون') },
		{ key: 'inviteAlerts', label: tr('Wallet invitations', 'دعوات المحافظ') },
	]

	return (
		<AccountFrame title={tr('Notifications', 'التنبيهات')}>
			<AppText accessibilityLiveRegion="polite">
				{tr('Unread', 'غير مقروء')}: {unread}
			</AppText>
			<Row>
				<Button
					label={tr('All', 'الكل')}
					variant={!isUnreadOnly ? 'secondary' : 'ghost'}
					isSelected={!isUnreadOnly}
					onPress={() => setIsUnreadOnly(false)}
				/>
				<Button
					label={tr('Unread', 'غير مقروء')}
					variant={isUnreadOnly ? 'secondary' : 'ghost'}
					isSelected={isUnreadOnly}
					onPress={() => setIsUnreadOnly(true)}
				/>
				<Button
					label={tr('Mark all as read', 'تعليم الكل كمقروء')}
					variant="secondary"
					isDisabled={!app.isOnline || actions.isBusy || unread === 0}
					onPress={handleMarkAll}
				/>
			</Row>
			<ActionNotice actions={actions} />
			<RemoteState
				isLoading={remote.isLoading}
				error={remote.error ? localize(remote.error) : null}
				hasData={Boolean(remote.data)}
				onRetry={remote.reload}
			/>
			{remote.data && items.length === 0 ? (
				<StateMessage title={isUnreadOnly
					? tr('No unread notifications', 'لا توجد تنبيهات غير مقروءة')
					: tr('No notifications yet', 'لا تنبيهات حالياً')}
				/>
			) : null}
			{items.map((n) => (
				<Card
					key={n.id}
					style={!n.readAt ? { borderColor: colors.primary } : undefined}
				>
					<AppText variant="heading">{titleOf(n)}</AppText>
					<AppText isMuted>{bodyOf(n)}</AppText>
					<AppText variant="caption" isMuted>
						{dateText(n.createdAt)} · {n.readAt
							? tr('Read', 'مقروء')
							: tr('Unread', 'غير مقروء')}
					</AppText>
					{n.type === 'INVITE' && n.inviteStatus ? (
						<AppText variant="caption">
							{tr('Invitation', 'الدعوة')}: {inviteLabels[n.inviteStatus] || n.inviteStatus}
						</AppText>
					) : null}
					<Row>
						<Button
							label={tr('View details', 'عرض التفاصيل')}
							variant="secondary"
							onPress={() => setSelectedId(n.id)}
						/>
						{!n.readAt ? (
							<Button
								label={tr('Mark as read', 'تعليم كمقروء')}
								variant="ghost"
								isDisabled={!app.isOnline || actions.isBusy}
								onPress={() => {
									void actions.run(async () => {
										await markRead(n)
									})
								}}
							/>
						) : null}
					</Row>
				</Card>
			))}
			{remote.data && remote.data.notifications.length >= limit ? (
				<Button
					label={tr('Load more', 'تحميل المزيد')}
					variant="secondary"
					isDisabled={!app.isOnline || remote.isLoading}
					onPress={() => setLimit((value) => value + 40)}
				/>
			) : null}
			<Button
				label={tr('Refresh', 'تحديث')}
				variant="ghost"
				isDisabled={!app.isOnline}
				onPress={() => {
					remote.reload()
					prefs.reload()
				}}
			/>
			<Card>
				<AppText variant="heading">
					{tr('Notification preferences', 'إعدادات التنبيه')}
				</AppText>
				<RemoteState
					isLoading={prefs.isLoading}
					error={prefs.error ? localize(prefs.error) : null}
					hasData={Boolean(currentPrefs)}
					onRetry={prefs.reload}
				/>
				{currentPrefs ? preferenceOptions.map((option) => (
					<Toggle
						key={option.key}
						label={option.label}
						value={Boolean(currentPrefs[option.key])}
						isDisabled={!app.isOnline || actions.isBusy}
						onChange={(value) => handlePreference(option.key, value)}
					/>
				)) : null}
			</Card>
		</AccountFrame>
	)
}

function NotificationDetail ({
	id,
	listPath,
	onClose,
	onRead,
	titleOf,
	bodyOf,
	inviteLabels,
}: {
	id: string
	listPath: string
	onClose: () => void
	onRead: (notification: AppNotification) => Promise<string>
	titleOf: (notification: AppNotification) => string
	bodyOf: (notification: AppNotification) => string
	inviteLabels: Record<string, string>
}) {
	const app = useApp()
	const tr = useText()
	const localize = useLocalizedError()
	const dateText = useDateText()
	const actions = useAccountActions()
	const [notification, setNotification] = useState<AppNotification | null>(null)
	const [isLoading, setIsLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)
	const [revision, setRevision] = useState(0)
	const userId = app.user?.id
	const store = app.store
	const readRef = useRef(onRead)
	readRef.current = onRead

	useEffect(() => {
		let active = true
		setNotification(null)
		setError(null)
		setIsLoading(true)
		void (async () => {
			let found: AppNotification | null = null
			try {
				if (!userId || !store || store.userId !== userId) return
				if (app.isOnline) {
					const first = await api<NotificationResponse>('/api/notifications?limit=100')
					found = first.notifications.find((n) => n.id === id) || null
					let size = 1000
					let hasMore = first.notifications.length >= 100
					while (!found && hasMore && active) {
						const page = await api<NotificationResponse>(
							`/api/notifications?limit=${size}`,
						)
						found = page.notifications.find((n) => n.id === id) || null
						hasMore = page.notifications.length >= size
						size *= 2
					}
				} else {
					const paths = [
						listPath,
						'/api/notifications',
						'/api/notifications?limit=40',
						'/api/notifications?limit=40&unreadOnly=true',
					]
					for (const path of paths) {
						const cached = await store.getCache<NotificationResponse>(`remote:${path}`)
						found = cached?.notifications.find((n) => n.id === id) || null
						if (found) break
					}
				}
				if (!active) return
				if (
					!found ||
					!belongsTo(found, userId) ||
					getSession()?.user.id !== userId
				) {
					setNotification(null)
					return
				}
				setNotification(found)
			} catch (err) {
				if (!active) return
				setError(localize(err))
				if (
					err instanceof ApiError &&
					err.status === 0 &&
					store &&
					userId &&
					store.userId === userId
				) {
					const cached = await store.getCache<NotificationResponse>(
						`remote:${listPath}`,
					).catch(() => null)
					const saved = cached?.notifications.find((n) => n.id === id)
					if (active && saved && belongsTo(saved, userId)) setNotification(saved)
				}
			} finally {
				if (active) setIsLoading(false)
			}
		})()
		return () => {
			active = false
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [id, userId, store, app.isOnline, revision])

	const verified = notification && belongsTo(notification, userId)
		? notification
		: null

	useEffect(() => {
		if (!verified || verified.readAt || !app.isOnline) return
		let active = true
		void readRef.current(verified)
			.then((readAt) => {
				if (active) {
					setNotification((current) =>
						current && current.id === verified.id ? { ...current, readAt } : current,
					)
				}
			})
			.catch((err: unknown) => {
				if (active) actions.setError(localize(err))
			})
		return () => {
			active = false
		}
		// Mark the verified notification once when its details open.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [verified?.id, app.isOnline])

	const destination = verified ? destinationFor(verified) : null

	const handleOpen = () => {
		if (!verified || !destination) return
		void actions.run(async () => {
			const params = app.route.params || {}
			if (
				getSession()?.user.id !== userId ||
				!belongsTo(verified, userId) ||
				(params.userId !== undefined && params.userId !== userId)
			) {
				setNotification(null)
				throw new Error(tr('Notification unavailable', 'التنبيه غير متاح'))
			}
			if (verified.type === 'INVITE') {
				// Recheck invitation status before opening an invitation.
				const token = String(destination.params?.token || '')
				await api(`/api/invites/${encodeURIComponent(token)}`)
			}
			app.navigate(destination.name, destination.params)
		}, undefined, verified.type === 'INVITE')
	}

	return (
		<AccountFrame
			title={tr('Notification details', 'تفاصيل التنبيه')}
			onBack={onClose}
		>
			{isLoading ? <Card><Loading /></Card> : null}
			{!isLoading && error ? (
				<RemoteState
					isLoading={false}
					error={error}
					hasData={Boolean(verified)}
					onRetry={() => setRevision((r) => r + 1)}
				/>
			) : null}
			{!isLoading && !verified && !error ? (
				<StateMessage
					title={tr('Notification unavailable', 'التنبيه غير متاح')}
					description={app.isOnline
						? tr(
							'This notification is not available for the current account.',
							'هذا التنبيه غير متاح للحساب الحالي.',
						)
						: tr(
							'Connect to the internet to check this notification.',
							'اتصل بالإنترنت للتحقق من هذا التنبيه.',
						)}
					actionLabel={tr('Retry', 'إعادة المحاولة')}
					onAction={() => setRevision((r) => r + 1)}
				/>
			) : null}
			{verified ? (
				<Card>
					<AppText variant="heading">{titleOf(verified)}</AppText>
					<AppText>{bodyOf(verified)}</AppText>
					<AppText variant="caption" isMuted>{dateText(verified.createdAt)}</AppText>
					{verified.type === 'INVITE' && verified.inviteStatus ? (
						<AppText>
							{tr('Invitation', 'الدعوة')}: {inviteLabels[verified.inviteStatus] || verified.inviteStatus}
						</AppText>
					) : null}
					{destination ? (
						<Button
							label={verified.type === 'INVITE'
								? tr('Open invitation', 'فتح الدعوة')
								: tr('Open related page', 'فتح الصفحة المرتبطة')}
							onPress={handleOpen}
							isDisabled={
								actions.isBusy ||
								(verified.type === 'INVITE' && !app.isOnline)
							}
						/>
					) : null}
					{!verified.readAt ? (
						<Button
							label={tr('Mark as read', 'تعليم كمقروء')}
							variant="secondary"
							isDisabled={!app.isOnline || actions.isBusy}
							onPress={() => {
								void actions.run(async () => {
									const readAt = await onRead(verified)
									setNotification({ ...verified, readAt })
								})
							}}
						/>
					) : null}
				</Card>
			) : null}
			<ActionNotice actions={actions} />
			<Button
				label={tr('Back to notifications', 'العودة إلى التنبيهات')}
				variant="ghost"
				onPress={onClose}
			/>
		</AccountFrame>
	)
}

type FeedbackType = 'SUGGESTION' | 'PROBLEM'

interface FeedbackDraft {
	type: FeedbackType
	category: string
	subject: string
	message: string
	images: string[]
}

interface FeedbackItem {
	id: string
	userId: string
	type: FeedbackType
	category: string
	subject: string | null
	message: string
	images: string[]
	status: string
	adminReply: string | null
	repliedAt: string | null
	createdAt: string
}

const CATEGORIES: Record<FeedbackType, string[]> = {
	PROBLEM: ['BUG', 'UI', 'PERFORMANCE', 'ACCOUNT', 'OTHER'],
	SUGGESTION: ['FEATURE', 'IMPROVEMENT', 'UX', 'OTHER'],
}

const EMPTY_DRAFT: FeedbackDraft = {
	type: 'SUGGESTION',
	category: 'FEATURE',
	subject: '',
	message: '',
	images: [],
}

const DRAFT_KEY = 'draft:feedback'

/** Sends feedback with images and displays the user's feedback history. */
export function FeedbackScreen () {
	const { user } = useApp()
	return <FeedbackContent key={user?.id || 'none'} />
}

function FeedbackContent () {
	const app = useApp()
	const tr = useText()
	const localize = useLocalizedError()
	const dateText = useDateText()
	const actions = useAccountActions()
	const history = useRemote<{ feedback: FeedbackItem[] }>(
		app.user ? '/api/feedback' : null,
	)
	const [draft, setDraft] = useState<FeedbackDraft>(EMPTY_DRAFT)
	const [isDraftReady, setIsDraftReady] = useState(false)
	const [isPicking, setIsPicking] = useState(false)
	const [detailId, setDetailId] = useState<string | null>(null)
	const [preview, setPreview] = useState<string | null>(null)
	const store = app.store
	const writeQueue = useRef<Promise<void>>(Promise.resolve())
	const isDirty = useRef(false)

	useEffect(() => {
		let active = true
		void (async () => {
			try {
				const saved = store ? await store.getCache<FeedbackDraft>(DRAFT_KEY) : null
				if (active && saved) setDraft({ ...EMPTY_DRAFT, ...saved })
			} catch (err) {
				if (active) actions.setError(localize(err))
			} finally {
				if (active) setIsDraftReady(true)
			}
		})()
		return () => {
			active = false
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [store])

	useEffect(() => {
		if (!isDraftReady || !store || !isDirty.current) return
		writeQueue.current = writeQueue.current
			.then(() => store.setCache(DRAFT_KEY, draft))
			.catch((err: unknown) => {
				actions.setError(localize(err))
			})
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [draft, isDraftReady, store])

	const update = (changes: Partial<FeedbackDraft>) => {
		isDirty.current = true
		setDraft((current) => ({ ...current, ...changes }))
	}

	const categoryLabels: Record<string, string> = {
		BUG: tr('Bug', 'خطأ برمجي'),
		UI: tr('Interface', 'واجهة'),
		PERFORMANCE: tr('Performance', 'أداء'),
		ACCOUNT: tr('Account', 'الحساب'),
		FEATURE: tr('New feature', 'ميزة جديدة'),
		IMPROVEMENT: tr('Improvement', 'تحسين'),
		UX: tr('User experience', 'تجربة الاستخدام'),
		OTHER: tr('Other', 'أخرى'),
	}
	const statusLabels: Record<string, string> = {
		OPEN: tr('Open', 'مفتوحة'),
		IN_PROGRESS: tr('In progress', 'قيد المتابعة'),
		RESOLVED: tr('Resolved', 'تم الحل'),
		CLOSED: tr('Closed', 'مغلقة'),
	}

	const handlePick = async (source: 'camera' | 'library') => {
		if (isPicking || actions.isBusy) return
		setIsPicking(true)
		actions.setError(null)
		try {
			if (draft.images.length >= 3) {
				throw new Error(tr('You can attach up to 3 images', 'يمكنك إرفاق ٣ صور كحد أقصى'))
			}
			const image = await pickImage(source, 666000)
			if (image) {
				if (!image.startsWith('data:image/') || imageBytes(image) > 500000) {
					throw new Error(tr(
						'Image is too large (maximum 500 KB)',
						'الصورة كبيرة جدًا (الحد الأقصى ٥٠٠ كيلوبايت)',
					))
				}
				isDirty.current = true
				setDraft((current) => current.images.length < 3
					? { ...current, images: [...current.images, image] }
					: current)
			}
		} catch (err) {
			actions.setError(localize(err))
		} finally {
			setIsPicking(false)
		}
	}

	const handleSubmit = () => {
		void actions.run(async () => {
			const message = draft.message.trim()
			const subject = draft.subject.trim()
			if (!CATEGORIES[draft.type].includes(draft.category)) {
				throw new FieldError('draft.category', tr('Select a valid category', 'اختر تصنيفًا صحيحًا'))
			}
			if (subject.length > 120) {
				throw new FieldError('draft.subject', tr(
					'Subject must be 120 characters or fewer',
					'يجب ألا يتجاوز الموضوع ١٢٠ حرفًا',
				))
			}
			if (message.length < 5 || message.length > 4000) {
				throw new FieldError('draft.message', tr(
					'Message must contain between 5 and 4,000 characters',
					'يجب أن تحتوي الرسالة على ما بين ٥ و٤٠٠٠ حرف',
				))
			}
			if (
				draft.images.length > 3 ||
				draft.images.some((image) => imageBytes(image) > 500000)
			) {
				throw new Error(tr(
					'Attach up to 3 images, each no larger than 500 KB',
					'أرفق حتى ٣ صور، لا تتجاوز كل منها ٥٠٠ كيلوبايت',
				))
			}
			await api('/api/feedback', {
				method: 'POST',
				json: {
					type: draft.type,
					category: draft.category,
					subject: subject || undefined,
					message,
					images: draft.images.length ? draft.images : undefined,
				},
			})
			update(EMPTY_DRAFT)
			history.reload()
		}, tr('Thank you — we received your message', 'شكراً — استلمنا رسالتك'))
	}

	const handleDiscard = () => {
		void actions.run(async () => {
			const ok = await actions.confirm(
				tr('Discard draft', 'حذف المسودة'),
				tr('Remove this unsent feedback?', 'هل تريد حذف هذه الرسالة غير المرسلة؟'),
			)
			if (ok) update(EMPTY_DRAFT)
		}, undefined, false)
	}

	if (!app.user) {
		return (
			<AccountFrame title={tr('Feedback', 'الاقتراحات والمشاكل')}>
				<StateMessage title={tr('Sign in to continue', 'سجّل الدخول للمتابعة')} />
			</AccountFrame>
		)
	}

	const items = (history.data?.feedback || []).filter(
		(item) => item.userId === app.user?.id,
	)
	const isLocked = actions.isBusy || isPicking
	const hasDraft = Boolean(draft.subject || draft.message || draft.images.length)

	return (
		<AccountFrame title={tr('Feedback', 'الاقتراحات والمشاكل')}>
			<AppText isMuted>
				{tr(
					'Tell us what you would like to improve or report a problem.',
					'أخبرنا بما تريد تحسينه أو أبلغ عن مشكلة.',
				)}
			</AppText>
			<Card>
				{!isDraftReady ? <Loading /> : (
					<>
						<Row>
							{(['SUGGESTION', 'PROBLEM'] as const).map((type) => (
								<Button
									key={type}
									label={type === 'PROBLEM'
										? tr('Problem', 'مشكلة')
										: tr('Suggestion', 'اقتراح')}
									variant={draft.type === type ? 'secondary' : 'ghost'}
									isSelected={draft.type === type}
									isDisabled={isLocked}
									onPress={() => {
										if (draft.type !== type) {
											update({ type, category: CATEGORIES[type][0] })
										}
									}}
								/>
							))}
						</Row>
						<Select
							label={tr('Category', 'التصنيف')}
							focusRequest={actions.fieldErrors}
							error={actions.fieldErrors['draft.category']}
							value={draft.category}
							required
							options={CATEGORIES[draft.type].map((value) => ({
								value,
								label: categoryLabels[value],
							}))}
							onChange={(category) => {
								actions.clearField('draft.category')
								if (!isLocked) update({ category })
							}}
						/>
						<Field
							label={tr('Subject (optional)', 'الموضوع (اختياري)')}
							focusRequest={actions.fieldErrors}
							error={actions.fieldErrors['draft.subject']}
							value={draft.subject}
							onChangeText={actions.edit('draft.subject', (subject) => update({ subject }))}
							maxLength={120}
							editable={!actions.isBusy}
						/>
						<Field
							label={tr('Message', 'التفاصيل')}
							focusRequest={actions.fieldErrors}
							error={actions.fieldErrors['draft.message']}
							value={draft.message}
							onChangeText={actions.edit('draft.message', (message) => update({ message }))}
							multiline
							maxLength={4000}
							style={{ minHeight: 120, textAlignVertical: 'top' }}
							hint={tr(
								`${draft.message.length}/4000 characters; minimum 5`,
								`${draft.message.length}/٤٠٠٠ حرف؛ الحد الأدنى ٥`,
							)}
							editable={!actions.isBusy}
						/>
						<AppText>{tr('Attached images', 'صور مرفقة')}</AppText>
						<AppText variant="caption" isMuted>
							{tr(
								'Up to 3 images, maximum 500 KB each',
								'حتى ٣ صور، كل صورة ٥٠٠ كيلوبايت كحد أقصى',
							)}
						</AppText>
						{draft.images.map((image, index) => (
							<View key={`${index}:${image.length}:${image.slice(-24)}`} style={{ gap: 4 }}>
								<Image
									source={{ uri: image }}
									accessibilityLabel={tr(`Attachment ${index + 1}`, `مرفق ${index + 1}`)}
									style={{ width: 120, height: 120, borderRadius: 8 }}
								/>
								<Button
									label={tr(`Remove image ${index + 1}`, `حذف الصورة ${index + 1}`)}
									variant="ghost"
									isDisabled={isLocked}
									onPress={() => update({
										images: draft.images.filter((_, i) => i !== index),
									})}
								/>
							</View>
						))}
						<Row>
							<Button
								label={tr('Add from library', 'إضافة من المعرض')}
								variant="secondary"
								isDisabled={isLocked || draft.images.length >= 3}
								onPress={() => void handlePick('library')}
							/>
							<Button
								label={tr('Take photo', 'التقاط صورة')}
								variant="secondary"
								isDisabled={isLocked || draft.images.length >= 3}
								onPress={() => void handlePick('camera')}
							/>
						</Row>
						<ActionNotice actions={actions} />
						<Button
							label={tr('Send', 'إرسال')}
							onPress={handleSubmit}
							isDisabled={!app.isOnline || isLocked}
							isLoading={actions.isBusy}
						/>
						{hasDraft ? (
							<Button
								label={tr('Discard draft', 'حذف المسودة')}
								variant="ghost"
								isDisabled={isLocked}
								onPress={handleDiscard}
							/>
						) : null}
					</>
				)}
			</Card>

			<AppText variant="heading">{tr('Your messages', 'رسائلك')}</AppText>
			<RemoteState
				isLoading={history.isLoading}
				error={history.error ? localize(history.error) : null}
				hasData={Boolean(history.data)}
				onRetry={history.reload}
			/>
			{history.data && items.length === 0 ? (
				<StateMessage
					title={tr('No messages yet', 'لا توجد رسائل بعد')}
					description={tr(
						'Your messages and replies will appear here.',
						'ستظهر رسائلك والردود عليها هنا.',
					)}
				/>
			) : null}
			{items.map((item) => (
				<Card key={item.id}>
					<AppText variant="caption" isMuted>
						{item.type === 'PROBLEM'
							? tr('Problem', 'مشكلة')
							: tr('Suggestion', 'اقتراح')}
						{' · '}
						{categoryLabels[item.category] || item.category}
						{' · '}
						{statusLabels[item.status] || item.status}
					</AppText>
					<AppText variant="caption" isMuted>{dateText(item.createdAt)}</AppText>
					{item.subject ? <AppText variant="heading">{item.subject}</AppText> : null}
					<AppText>{item.message}</AppText>
					{item.images?.length ? (
						<Row>
							{item.images.map((image, index) => (
								<Button
									key={`${item.id}:${index}`}
									label={tr(`View image ${index + 1}`, `عرض الصورة ${index + 1}`)}
									variant="ghost"
									onPress={() => setPreview(image)}
								/>
							))}
						</Row>
					) : null}
					{item.adminReply ? (
						<View style={{ gap: 4 }}>
							<AppText>{tr('Support reply', 'رد فريق الدعم')}</AppText>
							{item.repliedAt ? (
								<AppText variant="caption" isMuted>{dateText(item.repliedAt)}</AppText>
							) : null}
							<AppText>{item.adminReply}</AppText>
						</View>
					) : (
						<AppText isMuted>{tr('Awaiting a reply', 'بانتظار رد الفريق')}</AppText>
					)}
					<Button
						label={detailId === item.id
							? tr('Hide refreshed details', 'إخفاء التفاصيل المحدثة')
							: tr('Check latest details', 'التحقق من أحدث التفاصيل')}
						variant="ghost"
						onPress={() => setDetailId(detailId === item.id ? null : item.id)}
					/>
					{detailId === item.id ? (
						<FeedbackDetail
							id={item.id}
							statusLabels={statusLabels}
							onPreview={setPreview}
						/>
					) : null}
				</Card>
			))}
			{preview ? (
				<Card>
					<Image
						source={{ uri: preview }}
						resizeMode="contain"
						accessibilityLabel={tr('Feedback attachment', 'مرفق الرسالة')}
						style={{ width: '100%', height: 360 }}
					/>
					<Button
						label={tr('Close image', 'إغلاق الصورة')}
						variant="ghost"
						onPress={() => setPreview(null)}
					/>
				</Card>
			) : null}
			<Button
				label={tr('Refresh', 'تحديث')}
				variant="ghost"
				onPress={history.reload}
				isDisabled={!app.isOnline}
			/>
		</AccountFrame>
	)
}

function FeedbackDetail ({
	id,
	statusLabels,
	onPreview,
}: {
	id: string
	statusLabels: Record<string, string>
	onPreview: (image: string) => void
}) {
	const { user } = useApp()
	const tr = useText()
	const localize = useLocalizedError()
	const remote = useRemote<{ feedback: FeedbackItem }>(
		`/api/feedback/${encodeURIComponent(id)}`,
	)
	const item = remote.data?.feedback
	const verified = item && item.userId === user?.id ? item : null
	return (
		<View style={{ gap: 8 }}>
			<RemoteState
				isLoading={remote.isLoading}
				error={remote.error ? localize(remote.error) : null}
				hasData={Boolean(verified)}
				onRetry={remote.reload}
			/>
			{verified ? (
				<>
					<AppText>
						{tr('Status', 'الحالة')}: {statusLabels[verified.status] || verified.status}
					</AppText>
					<AppText>
						{verified.adminReply || tr('Awaiting a reply', 'بانتظار رد الفريق')}
					</AppText>
					{verified.images.map((image, index) => (
						<Button
							key={`${verified.id}:detail:${index}`}
							label={tr(`View image ${index + 1}`, `عرض الصورة ${index + 1}`)}
							variant="ghost"
							onPress={() => onPreview(image)}
						/>
					))}
				</>
			) : remote.data ? (
				<AppText>{tr('Feedback unavailable', 'الرسالة غير متاحة')}</AppText>
			) : null}
		</View>
	)
}
