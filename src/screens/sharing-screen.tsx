import { ValidationGroup } from '../ui/validation-focus'
import { FieldError } from '../lib/field-errors'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Switch, View } from 'react-native'
import { api, getSession } from '../api/client'
import { useApp } from '../auth/app-context'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { isolateLtr } from '../i18n/translations'
import { labelFor } from '../lib/finance'
import {
	confirmAction,
	displayDate,
	errorMessage,
	parseList,
	RemoteState,
	Row,
	Select,
	useFinance,
	useRemote,
} from '../ui/forms'
import {
	AppText,
	Button,
	Card,
	Field,
	Screen,
	StateMessage,
} from '../ui/primitives'
import { useAppTheme } from '../ui/theme-context'
import { AuthScreen } from './auth-screen'

/** Checks whether a string is a valid email address. */
export function isValidEmail (value: string): boolean {
	return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

/** Translates common API and connection errors. */
export function useLocalizedError () {
	const tr = useText()
	return (err: unknown): string => {
		const message = typeof err === 'string' ? err : errorMessage(err)
		const known: Record<string, [string, string]> = {
			'Network unavailable': [
				'Network unavailable. Check your connection and try again.',
				'الشبكة غير متاحة. تحقق من الاتصال وحاول مرة أخرى.',
			],
			'Request timed out': [
				'The request timed out. Please try again.',
				'انتهت مهلة الطلب. حاول مرة أخرى.',
			],
			'You cannot invite yourself': [
				'You cannot invite yourself',
				'لا يمكنك دعوة نفسك',
			],
			'Invite already used': [
				'This invitation has already been used',
				'تم استخدام هذه الدعوة من قبل',
			],
			'Referral invite already used': [
				'This invitation has already been used',
				'تم استخدام هذه الدعوة من قبل',
			],
			'Invite expired': ['This invitation has expired', 'انتهت صلاحية هذه الدعوة'],
			'Referral invite expired': [
				'This invitation has expired',
				'انتهت صلاحية هذه الدعوة',
			],
			'Invite not found': [
				'This invitation is invalid or was cancelled',
				'هذه الدعوة غير صالحة أو تم إلغاؤها',
			],
			'Referral invite not found': [
				'This invitation is invalid or was cancelled',
				'هذه الدعوة غير صالحة أو تم إلغاؤها',
			],
			'This invite was sent to a different email': [
				'This invitation was sent to a different email address',
				'أُرسلت هذه الدعوة إلى بريد إلكتروني آخر',
			],
			'A pending invite already exists for this email': [
				'A pending invitation already exists for this email',
				'توجد دعوة معلقة لهذا البريد الإلكتروني',
			],
			'You cannot accept your own referral invite': [
				'You cannot accept your own referral invitation',
				'لا يمكنك قبول دعوة الإحالة الخاصة بك',
			],
			'Unsupported currency': ['Unsupported currency', 'العملة غير مدعومة'],
			'Current password is incorrect': [
				'Current password is incorrect',
				'كلمة المرور الحالية غير صحيحة',
			],
			'Incorrect password': ['Incorrect password', 'كلمة المرور غير صحيحة'],
			'Email already in use': [
				'This email address is already in use',
				'هذا البريد الإلكتروني مستخدم بالفعل',
			],
			'Invalid verification code': [
				'Invalid verification code',
				'رمز التحقق غير صحيح',
			],
			'Invalid or expired challenge': [
				'The verification request is invalid or expired. Request a new code.',
				'طلب التحقق غير صالح أو منتهي. اطلب رمزًا جديدًا.',
			],
			'Verification failed': ['Verification failed', 'فشل التحقق'],
			'Camera permission denied': [
				'Camera permission denied',
				'تم رفض إذن الكاميرا',
			],
			'Image is too large': [
				'Image is too large (maximum 500 KB)',
				'الصورة كبيرة جدًا (الحد الأقصى ٥٠٠ كيلوبايت)',
			],
		}
		if (known[message]) return tr(known[message][0], known[message][1])
		if (message.startsWith('User is already a member')) {
			return tr(
				'This person is already a member of the wallet',
				'هذا الشخص عضو بالفعل في المحفظة',
			)
		}
		return message
	}
}

/** Provides connection checks and guarded actions for account screens. */
export function useAccountActions () {
	const app = useApp()
	const tr = useText()
	const localize = useLocalizedError()
	const [isBusy, setIsBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [message, setMessage] = useState<string | null>(null)
	const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
	const clearField = (key: string) => {
		if (fieldErrors[key]) setFieldErrors({})
	}
	const edit = (key: string, change: (value: string) => void) => (value: string) => {
		clearField(key)
		change(value)
	}
	const busyRef = useRef(false)
	const userId = app.user?.id

	const ensureOnline = () => {
		if (!app.isOnline) {
			throw new Error(tr(
				'You are offline. Connect to the internet and try again. Your input is kept.',
				'أنت غير متصل. اتصل بالإنترنت وحاول مرة أخرى. تم الاحتفاظ بمدخلاتك.',
			))
		}
		if (app.isSessionExpired) {
			throw new Error(tr(
				'Your session has expired. Sign in again.',
				'انتهت جلستك. سجّل الدخول مرة أخرى.',
			))
		}
		if (userId && getSession()?.user.id !== userId) {
			throw new Error(tr('The signed-in account changed', 'تغيّر الحساب المسجّل'))
		}
	}

	const run = async (
		action: () => Promise<void>,
		success?: string,
		requiresOnline = true,
	): Promise<boolean> => {
		if (busyRef.current) return false
		setFieldErrors({})
		busyRef.current = true
		setIsBusy(true)
		setError(null)
		setMessage(null)
		try {
			if (requiresOnline) ensureOnline()
			await action()
			if (success) setMessage(success)
			return true
		} catch (err) {
			if (err instanceof FieldError) setFieldErrors({ [err.field]: err.message })
			else setError(localize(err))
			return false
		} finally {
			busyRef.current = false
			setIsBusy(false)
		}
	}

	const confirm = (title: string, description: string) =>
		confirmAction(
			title,
			description,
			tr('Confirm', 'تأكيد'),
			tr('Cancel', 'إلغاء'),
		)

	const synchronize = () => {
		if (!app.isOnline) return
		void (async () => {
			// A sync already in progress may have started before this change.
			await app.syncNow()
			if (userId && getSession()?.user.id === userId) await app.syncNow()
		})().catch(() => undefined)
	}

	return {
		isBusy,
		fieldErrors, clearField, edit,
		error,
		message,
		setError,
		setMessage,
		run,
		ensureOnline,
		confirm,
		synchronize,
	}
}

/** Displays action errors and success messages. */
export function ActionNotice ({
	actions,
}: {
	actions: { error: string | null; message: string | null }
}) {
	const { colors } = useAppTheme()
	return (
		<>
			{actions.error ? (
				<AppText accessibilityRole="alert" style={{ color: colors.danger }}>
					{actions.error}
				</AppText>
			) : null}
			{actions.message ? (
				<AppText accessibilityLiveRegion="polite" style={{ color: colors.income }}>
					{actions.message}
				</AppText>
			) : null}
		</>
	)
}

/** Displays a screen with navigation and an offline notice. */
export function AccountFrame ({
	title,
	children,
	onBack,
}: {
	title: string
	children: ReactNode
	onBack?: () => void
}) {
	const app = useApp()
	const tr = useText()
	return (
		<Screen
			title={title}
			onBack={onBack || (app.canGoBack ? app.goBack : undefined)}
		>
			{!app.isOnline ? (
				<Card>
					<AppText accessibilityLiveRegion="polite">
						{tr(
							'You are offline. Saved data remains available; online actions need a connection.',
							'أنت غير متصل. تبقى البيانات المحفوظة متاحة، وتتطلب الإجراءات المتصلة بالخادم اتصالاً بالإنترنت.',
						)}
					</AppText>
				</Card>
			) : null}
			{children}
		</Screen>
	)
}

/** Displays an accessible labeled switch. */
export function Toggle ({
	label,
	value,
	onChange,
	isDisabled = false,
}: {
	label: string
	value: boolean
	onChange: (value: boolean) => void
	isDisabled?: boolean
}) {
	return (
		<View
			style={{
				flexDirection: 'row',
				alignItems: 'center',
				justifyContent: 'space-between',
				gap: 12,
				minHeight: 48,
			}}
		>
			<AppText style={{ flex: 1 }}>{label}</AppText>
			<Switch
				accessibilityLabel={label}
				value={value}
				onValueChange={onChange}
				disabled={isDisabled}
			/>
		</View>
	)
}

/** Formats a date and time in the current language. */
export function useDateText () {
	const { locale } = useI18n()
	return (value?: string | null): string => {
		if (!value) return ''
		const date = new Date(value)
		if (Number.isNaN(date.getTime())) return displayDate(value)
		try {
			return date.toLocaleString(locale === 'ar' ? 'ar-SA' : 'en-US', {
				year: 'numeric',
				month: 'short',
				day: 'numeric',
				hour: '2-digit',
				minute: '2-digit',
			})
		} catch {
			return displayDate(value)
		}
	}
}

/** Computes the decoded byte size of a base64 image data URL. */
export function imageBytes (data: string): number {
	const index = data.indexOf(',')
	if (index < 0) return Number.POSITIVE_INFINITY
	const base64 = data.slice(index + 1)
	const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
	return Math.floor(base64.length * 3 / 4) - padding
}

interface Wallet {
	id: string
	name: string
	currency: string
	userId?: string
	role?: string
	accessRole?: string
	isOwned?: boolean
	isArchived?: boolean
	_syncStatus?: string
	bankAccounts?: Array<{ id: string; name: string; isArchived?: boolean }>
}

interface Member {
	id: string
	role: string
	isOwner: boolean
	bankAccountIds: string[] | null
	user: { id: string; email: string; name?: string | null }
}

interface PendingInvite {
	id: string
	email: string
	role: string
	expiresAt: string
	bankAccountIds: string[] | null
}

/** Manages wallet members, sharing permissions, and invitations. */
export function SharingScreen () {
	const { user, route } = useApp()
	return (
		<SharingContent
			key={`${user?.id || 'none'}:${route.params?.accountId || ''}`}
		/>
	)
}

function SharingContent () {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const dateText = useDateText()
	const localize = useLocalizedError()
	const actions = useAccountActions()
	const remote = useRemote<{ accounts: Wallet[] }>(
		f.user ? '/api/accounts' : null,
	)
	const requested = f.route.params?.accountId as string | undefined
	const [selected, setSelected] = useState<string | null>(requested || null)
	const [hasLeft, setHasLeft] = useState(false)
	const [email, setEmail] = useState('')
	const [role, setRole] = useState('EDITOR')
	const [isAllWallets, setIsAllWallets] = useState(false)
	const [isAllBanks, setIsAllBanks] = useState(true)
	const { colors } = useAppTheme()
	const [bankIds, setBankIds] = useState<string[]>([])

	const localWallets: Wallet[] = f.records.Account
		.filter((a) => !a.isArchived)
		.map((a) => ({
			...a,
			name: a.name,
			currency: a.currency,
			bankAccounts: f.records.BankAccount
				.filter((b) => b.accountId === a.id && !b.isArchived)
				.map((b) => ({ id: b.id, name: b.name })),
		}))
	const wallets = remote.data?.accounts || localWallets
	const accountId = selected || f.walletId || wallets[0]?.id || ''
	const wallet = wallets.find((w) => w.id === accountId)
	const localWallet = f.find('Account', accountId)
	const isOwner = (w: Wallet) =>
		w.userId === f.user?.id ||
		w.isOwned === true ||
		w.role === 'OWNER' ||
		w.accessRole === 'OWNER'
	const ownsWallet = Boolean(wallet && isOwner(wallet))
	const owned = wallets.filter(isOwner)
	const isUnsynced = Boolean(
		localWallet && f.view.queue.some(
			(q) =>
				q.mutation.entity === 'Account' &&
				q.mutation.type === 'create' &&
				q.mutation.entityId === accountId,
		),
	)
	const base = `/api/accounts/${encodeURIComponent(accountId)}`
	const canLoad = Boolean(f.user && wallet && !isUnsynced && !hasLeft)
	const members = useRemote<{ members: Member[] }>(
		canLoad ? `${base}/members` : null,
	)
	const invites = useRemote<{ invites: PendingInvite[] }>(
		canLoad && ownsWallet ? `${base}/invites` : null,
	)
	const disabled = actions.isBusy || !f.isOnline
	const scopeWallets = isAllWallets ? owned : wallet && ownsWallet ? [wallet] : []
	const scopeBanks = scopeWallets.flatMap((w) =>
		(w.bankAccounts || []).map((b) => ({
			id: b.id,
			label: isAllWallets ? `${b.name} · ${w.name}` : b.name,
		})),
	)
	const roleOptions = [
		{ value: 'EDITOR', label: tr('Editor — can make changes', 'محرر — يمكنه التعديل') },
		{ value: 'VIEWER', label: tr('Viewer — read only', 'مشاهد — للقراءة فقط') },
	]

	const bankScope = (ids: string[] | null | undefined) => {
		const list = parseList(ids)
		if (!list.length) return tr('All bank accounts', 'جميع الحسابات البنكية')
		return list.map((id) =>
			wallet?.bankAccounts?.find((b) => b.id === id)?.name ||
			f.find('BankAccount', id)?.name ||
			tr('Unavailable bank account', 'حساب بنكي غير متاح'),
		).join(locale === 'ar' ? '، ' : ', ')
	}

	const refresh = () => {
		remote.reload()
		members.reload()
		invites.reload()
	}

	const handleSelect = (id: string) => {
		setSelected(id)
		setBankIds([])
		setIsAllWallets(false)
		actions.setError(null)
		actions.setMessage(null)
	}

	const handleInvite = () => {
		void actions.run(async () => {
			const address = email.trim().toLowerCase()
			const chosen = bankIds.filter((id) => scopeBanks.some((b) => b.id === id))
			if (!isAllBanks && chosen.length === 0) {
				throw new FieldError('banks', tr(
					'Select at least one bank account',
					'اختر حسابًا بنكيًا واحدًا على الأقل',
				))
			}
			if (!isValidEmail(address)) {
				throw new FieldError('email', tr('Enter a valid email address', 'أدخل بريدًا إلكترونيًا صحيحًا'))
			}
			if (address === f.user?.email.toLowerCase()) {
				throw new FieldError('email', tr('You cannot invite yourself', 'لا يمكنك دعوة نفسك'))
			}
			const pendingBank = f.view.queue.some((q) =>
				q.mutation.type === 'create' &&
				(
					(q.mutation.entity === 'BankAccount' &&
						(isAllBanks
							? scopeWallets.some((w) => w.id === q.mutation.changes.accountId)
							: chosen.includes(q.mutation.entityId))) ||
					(isAllWallets && q.mutation.entity === 'Account')
				),
			)
			if (pendingBank) {
				throw new Error(tr(
					'Sync your new wallets and bank accounts before sharing them.',
					'زامن المحافظ والحسابات البنكية الجديدة قبل مشاركتها.',
				))
			}
			await api('/api/sharing/invites', {
				method: 'POST',
				json: {
					email: address,
					role,
					allWallets: isAllWallets,
					accountIds: isAllWallets ? undefined : [accountId],
					allBanks: isAllBanks,
					bankAccountIds: isAllBanks ? undefined : chosen,
				},
			})
			setEmail('')
			invites.reload()
		}, tr('Invitation sent', 'تم إرسال الدعوة'))
	}

	const handleMember = (
		member: Member,
		operation: 'remove' | 'role',
	) => {
		void actions.run(async () => {
			const nextRole = member.role === 'EDITOR' ? 'VIEWER' : 'EDITOR'
			const person = member.user.name || member.user.email
			const ok = await actions.confirm(
				operation === 'remove'
					? tr('Remove member', 'إزالة العضو')
					: tr('Change role', 'تغيير الدور'),
				operation === 'remove'
					? tr(
						`Remove ${person} from this wallet?`,
						`هل تريد إزالة ${person} من هذه المحفظة؟`,
					)
					: tr(
						`Change ${person} to ${labelFor(nextRole, locale)}?`,
						`هل تريد تغيير دور ${person} إلى ${labelFor(nextRole, locale)}؟`,
					),
			)
			if (!ok) return
			actions.ensureOnline()
			const path = `${base}/members/${encodeURIComponent(member.user.id)}`
			if (operation === 'remove') {
				await api(path, { method: 'DELETE' })
			} else {
				await api(path, { method: 'PATCH', json: { role: nextRole } })
			}
			members.reload()
			actions.setMessage(tr('Members updated', 'تم تحديث الأعضاء'))
		}, undefined, false)
	}

	const handleCancel = (invite: PendingInvite) => {
		void actions.run(async () => {
			const ok = await actions.confirm(
				tr('Cancel invitation', 'إلغاء الدعوة'),
				tr(
					`Cancel the invitation to ${invite.email}?`,
					`هل تريد إلغاء الدعوة المرسلة إلى ${invite.email}؟`,
				),
			)
			if (!ok) return
			actions.ensureOnline()
			await api(`${base}/invites/${encodeURIComponent(invite.id)}`, {
				method: 'DELETE',
			})
			invites.reload()
			actions.setMessage(tr('Invitation cancelled', 'تم إلغاء الدعوة'))
		}, undefined, false)
	}

	const handleLeave = () => {
		void actions.run(async () => {
			const pending = f.view.queue.length
			const ok = await actions.confirm(
				tr('Leave wallet', 'مغادرة المحفظة'),
				tr(
					'You will lose access to this wallet.',
					'ستفقد إمكانية الوصول إلى هذه المحفظة.',
				) + (pending
					? tr(
						` You have ${pending} unsynchronized changes. Changes to this wallet may be rejected.`,
						` لديك ${pending} تغييرات غير متزامنة. قد تُرفض التغييرات الخاصة بهذه المحفظة.`,
					)
					: ''),
			)
			if (!ok) return
			actions.ensureOnline()
			await api(`${base}/leave`, { method: 'POST' })
			setHasLeft(true)
			if (f.store) {
				await f.store.setCache(`remote:${base}/members`, null).catch(() => undefined)
				await f.store.setCache(`remote:${base}/invites`, null).catch(() => undefined)
				await f.store.setCache('remote:/api/accounts', {
					accounts: wallets.filter((w) => w.id !== accountId),
				}).catch(() => undefined)
			}
			if (f.walletId === accountId) f.setWalletId(null)
			actions.synchronize()
			f.navigate('accounts')
		}, undefined, false)
	}

	const title = tr('Wallet sharing', 'مشاركة المحفظة')
	if (!f.user) {
		return (
			<AccountFrame title={title}>
				<StateMessage title={tr('Sign in to continue', 'سجّل الدخول للمتابعة')} />
			</AccountFrame>
		)
	}

	return (
		<AccountFrame title={title}>
			<RemoteState
				isLoading={remote.isLoading}
				error={remote.error ? localize(remote.error) : null}
				hasData={Boolean(remote.data || localWallets.length)}
				onRetry={remote.reload}
			/>
			{wallets.length > 0 ? (
				<Select
					label={tr('Wallet', 'المحفظة')}
					value={wallet ? accountId : ''}
					required
					options={wallets.map((w) => ({
						value: w.id,
						label: `${w.name} · ${w.currency}`,
					}))}
					onChange={handleSelect}
				/>
			) : null}
			<ActionNotice actions={actions} />
			{hasLeft ? (
				<StateMessage title={tr('You left this wallet', 'لقد غادرت هذه المحفظة')} />
			) : !wallet ? (
				!remote.isLoading ? (
					<StateMessage
						title={wallets.length
							? tr('This wallet is unavailable', 'هذه المحفظة غير متاحة')
							: tr('No wallets yet', 'لا توجد محافظ بعد')}
						actionLabel={tr('Open wallets', 'فتح المحافظ')}
						onAction={() => f.navigate('accounts')}
					/>
				) : null
			) : isUnsynced ? (
				<StateMessage
					title={tr('Sync this wallet first', 'زامن هذه المحفظة أولاً')}
					description={tr(
						'Sharing becomes available after the wallet is saved to the server.',
						'تصبح المشاركة متاحة بعد حفظ المحفظة على الخادم.',
					)}
					actionLabel={tr('Open sync', 'فتح المزامنة')}
					onAction={() => f.navigate('sync')}
				/>
			) : (
				<>
					<AppText variant="heading">{tr('Members', 'الأعضاء')}</AppText>
					<RemoteState
						isLoading={members.isLoading}
						error={members.error ? localize(members.error) : null}
						hasData={Boolean(members.data)}
						onRetry={members.reload}
					/>
					{members.data && members.data.members.length === 0 ? (
						<StateMessage title={tr('No members found', 'لا يوجد أعضاء')} />
					) : null}
					{members.data?.members.map((member) => (
						<Card key={member.id}>
							<AppText>{member.user.name || member.user.email}</AppText>
							{member.user.name ? (
								<AppText variant="caption" isMuted>
									{isolateLtr(member.user.email)}
								</AppText>
							) : null}
							<AppText variant="caption">
								{labelFor(member.isOwner ? 'OWNER' : member.role, locale)}
								{' · '}
								{member.isOwner
									? tr('All bank accounts', 'جميع الحسابات البنكية')
									: bankScope(member.bankAccountIds)}
							</AppText>
							{ownsWallet && !member.isOwner ? (
								<Row>
									<Button
										variant="secondary"
										label={member.role === 'EDITOR'
											? tr('Make viewer', 'تعيين كمشاهد')
											: tr('Make editor', 'تعيين كمحرر')}
										isDisabled={disabled}
										onPress={() => handleMember(member, 'role')}
									/>
									<Button
										variant="danger"
										label={tr('Remove', 'إزالة')}
										isDisabled={disabled}
										onPress={() => handleMember(member, 'remove')}
									/>
								</Row>
							) : null}
						</Card>
					))}

					{ownsWallet ? (
						<>
							<Card>
								<AppText variant="heading">
									{tr('Invite someone', 'دعوة شخص')}
								</AppText>
								<Toggle
									label={tr('Share all my wallets', 'مشاركة جميع محافظي')}
									value={isAllWallets}
									isDisabled={actions.isBusy}
									onChange={(value) => {
										setIsAllWallets(value)
										setBankIds([])
									}}
								/>
								<Toggle
									label={tr('All bank accounts', 'جميع الحسابات البنكية')}
									value={isAllBanks}
									isDisabled={actions.isBusy}
									onChange={(value) => {
										actions.clearField('banks')
										setIsAllBanks(value)
										if (value) setBankIds([])
									}}
								/>
								{!isAllBanks && <ValidationGroup request={actions.fieldErrors.banks ? actions.fieldErrors : undefined}>
									{
										scopeBanks.length ? (
											scopeBanks.map((bank) => (
												<Button
													key={bank.id}
													label={bank.label}
													variant={bankIds.includes(bank.id) ? 'secondary' : 'ghost'}
													isSelected={bankIds.includes(bank.id)}
													isDisabled={actions.isBusy}
													onPress={() => {
														actions.clearField('banks')
														setBankIds((current) =>
															current.includes(bank.id)
																? current.filter((id) => id !== bank.id)
																: [...current, bank.id],
														)
													}}
												/>
											))
										) : (
											<AppText isMuted>
												{tr('No bank accounts', 'لا توجد حسابات بنكية')}
											</AppText>
										)
									}
									{actions.fieldErrors.banks && <AppText accessibilityRole="alert" variant="caption"
										style={{ color: colors.danger }}>{actions.fieldErrors.banks}</AppText>}
								</ValidationGroup>}
								<Field
									label={tr('Email', 'البريد الإلكتروني')}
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
								<Select
									label={tr('Role', 'الدور')}
									value={role}
									options={roleOptions}
									required
									onChange={setRole}
								/>
								<Button
									label={tr('Send invitation', 'إرسال الدعوة')}
									onPress={handleInvite}
									isDisabled={disabled}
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
							{invites.data && invites.data.invites.length === 0 ? (
								<StateMessage
									title={tr('No pending invitations', 'لا توجد دعوات معلقة')}
								/>
							) : null}
							{invites.data?.invites.map((invite) => (
								<Card key={invite.id}>
									<AppText>{isolateLtr(invite.email)}</AppText>
									<AppText variant="caption" isMuted>
										{labelFor(invite.role, locale)} · {bankScope(invite.bankAccountIds)}
									</AppText>
									<AppText variant="caption" isMuted>
										{tr('Expires', 'تنتهي في')} {dateText(invite.expiresAt)}
									</AppText>
									<Button
										label={tr('Cancel invitation', 'إلغاء الدعوة')}
										variant="secondary"
										isDisabled={disabled}
										onPress={() => handleCancel(invite)}
									/>
								</Card>
							))}
						</>
					) : (
						<Button
							label={tr('Leave wallet', 'مغادرة المحفظة')}
							variant="danger"
							isDisabled={disabled}
							onPress={handleLeave}
						/>
					)}
				</>
			)}
			<Button
				label={tr('Refresh', 'تحديث')}
				variant="ghost"
				onPress={refresh}
				isDisabled={actions.isBusy || !f.isOnline}
			/>
		</AccountFrame>
	)
}

interface InviteDetails {
	email: string
	expiresAt?: string
	role?: string
	account?: { id: string; name: string; currency: string }
	invitedBy?: { name?: string | null; email: string }
	inviter?: { name?: string | null; email: string }
	batchAccounts?: Array<{ id: string; name: string; currency: string }>
	sharedBanks?: Array<{ id: string; name: string }>
	bankAccountIds?: string[] | null
}

/** Previews and accepts a wallet invitation or a referral. */
export function InviteScreen () {
	const { user, route } = useApp()
	const token = String(route.params?.token || '')
	const kind = route.params?.kind === 'referral' ? 'referral' : 'invite'
	return (
		<InviteContent
			key={`${user?.id || 'none'}:${kind}:${token}`}
			token={token}
			kind={kind}
		/>
	)
}

function InviteContent ({
	token,
	kind,
}: {
	token: string
	kind: 'invite' | 'referral'
}) {
	const app = useApp()
	const tr = useText()
	const { locale } = useI18n()
	const dateText = useDateText()
	const localize = useLocalizedError()
	const actions = useAccountActions()
	const [invite, setInvite] = useState<InviteDetails | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [isLoading, setIsLoading] = useState(false)
	const [revision, setRevision] = useState(0)
	const [isAccepted, setIsAccepted] = useState(false)
	const [isSigningIn, setIsSigningIn] = useState(false)
	const acceptedRef = useRef(false)
	const userId = app.user?.id
	const isReferral = kind === 'referral'
	const canLoad = Boolean(token && (isReferral || userId))

	useEffect(() => {
		let active = true
		if (!canLoad || acceptedRef.current) return
		setInvite(null)
		setError(null)
		if (!app.isOnline) {
			setIsLoading(false)
			setError(tr(
				'Connect to the internet to view this invitation.',
				'اتصل بالإنترنت لعرض هذه الدعوة.',
			))
			return
		}
		setIsLoading(true)
		const encoded = encodeURIComponent(token)
		const path = isReferral
			? `/api/referrals/preview/${encoded}`
			: `/api/invites/${encoded}`
		void api<{ invite: InviteDetails }>(path, { auth: !isReferral })
			.then((result) => {
				if (active) setInvite(result.invite)
			})
			.catch((err: unknown) => {
				if (active) setError(localize(err))
			})
			.finally(() => {
				if (active) setIsLoading(false)
			})
		return () => {
			active = false
		}
		// Language changes do not require another invitation request.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [token, isReferral, canLoad, userId, app.isOnline, revision])

	const title = isReferral
		? tr('Referral invitation', 'دعوة إحالة')
		: tr('Wallet invitation', 'دعوة لمحفظة')

	const handleAccept = () => {
		void actions.run(async () => {
			if (!app.user) return
			const encoded = encodeURIComponent(token)
			if (isReferral) {
				await api(`/api/referrals/${encoded}/claim`, { method: 'POST' })
			} else {
				const result = await api<{ accountId: string }>(
					`/api/invites/${encoded}/accept`,
					{ method: 'POST' },
				)
				if (getSession()?.user.id !== userId) return
				app.setWalletId(result.accountId)
			}
			acceptedRef.current = true
			setIsAccepted(true)
			actions.synchronize()
			void app.refreshUser().catch(() => undefined)
		})
	}

	if (isSigningIn && !app.user) {
		return (
			<View style={{ flex: 1 }}>
				<AuthScreen />
			</View>
		)
	}

	const inviter = invite?.invitedBy || invite?.inviter
	const wallets = invite?.batchAccounts?.length
		? invite.batchAccounts
		: invite?.account ? [invite.account] : []
	const isMismatch = Boolean(
		invite && app.user &&
		invite.email.toLowerCase() !== app.user.email.toLowerCase(),
	)
	const isOwnReferral = Boolean(
		isReferral && invite && app.user &&
		invite.inviter?.email.toLowerCase() === app.user.email.toLowerCase(),
	)

	return (
		<AccountFrame title={title}>
			{!token ? (
				<StateMessage
					title={tr('Invitation link is missing', 'رابط الدعوة مفقود')}
				/>
			) : isAccepted ? (
				<StateMessage
					title={isReferral
						? tr('Referral accepted', 'تم قبول الإحالة')
						: tr('Invitation accepted', 'تم قبول الدعوة')}
					actionLabel={tr('Go to dashboard', 'الذهاب إلى الرئيسية')}
					onAction={() => app.navigate('dashboard')}
				/>
			) : (
				<>
					{canLoad ? (
						<RemoteState
							isLoading={isLoading}
							error={error}
							hasData={Boolean(invite)}
							onRetry={() => setRevision((r) => r + 1)}
						/>
					) : null}
					{invite ? (
						<Card>
							<AppText variant="caption" isMuted>
								{tr('Invited by', 'دعوة من')}
							</AppText>
							<AppText variant="heading">
								{inviter?.name || inviter?.email || ''}
							</AppText>
							<AppText>
								{tr('Sent to', 'أُرسلت إلى')} {isolateLtr(invite.email)}
							</AppText>
							{!isReferral ? (
								<>
									<AppText variant="caption" isMuted>
										{tr('Wallets', 'المحافظ')}
									</AppText>
									{wallets.map((w) => (
										<AppText key={w.id}>{w.name} · {w.currency}</AppText>
									))}
									<AppText>
										{tr('Role', 'الدور')}: {labelFor(invite.role || '', locale)}
									</AppText>
									<AppText variant="caption" isMuted>
										{tr('Bank accounts', 'الحسابات البنكية')}
									</AppText>
									{invite.bankAccountIds?.length ? (
										invite.sharedBanks?.length ? (
											invite.sharedBanks.map((bank) => (
												<AppText key={bank.id}>{bank.name}</AppText>
											))
										) : (
											<AppText>
												{tr('Selected bank accounts only', 'حسابات بنكية محددة فقط')}
											</AppText>
										)
									) : (
										<AppText>{tr('All bank accounts', 'جميع الحسابات البنكية')}</AppText>
									)}
								</>
							) : null}
							{invite.expiresAt ? (
								<AppText variant="caption" isMuted>
									{tr('Expires', 'تنتهي في')} {dateText(invite.expiresAt)}
								</AppText>
							) : null}
							{app.user ? (
								isMismatch || isOwnReferral ? (
									<AppText accessibilityRole="alert">
										{isOwnReferral
											? tr(
												'You cannot accept your own referral invitation.',
												'لا يمكنك قبول دعوة الإحالة الخاصة بك.',
											)
											: tr(
												'This invitation was sent to a different email address. Sign in with the invited address.',
												'أُرسلت هذه الدعوة إلى بريد إلكتروني آخر. سجّل الدخول بالبريد المدعو.',
											)}
									</AppText>
								) : (
									<Button
										label={isReferral
											? tr('Accept referral', 'قبول الإحالة')
											: tr('Accept invitation', 'قبول الدعوة')}
										onPress={handleAccept}
										isDisabled={!app.isOnline || actions.isBusy}
										isLoading={actions.isBusy}
									/>
								)
							) : null}
						</Card>
					) : canLoad && !isLoading && !error ? (
						<StateMessage
							title={tr('Invitation unavailable', 'الدعوة غير متاحة')}
						/>
					) : null}
					{!app.user ? (
						<Card>
							<AppText>
								{tr(
									'Sign in or create an account to accept this invitation.',
									'سجّل الدخول أو أنشئ حسابًا لقبول هذه الدعوة.',
								)}
							</AppText>
							<Button
								label={tr('Sign in or register', 'تسجيل الدخول أو إنشاء حساب')}
								onPress={() => setIsSigningIn(true)}
							/>
						</Card>
					) : null}
					<ActionNotice actions={actions} />
				</>
			)}
			{!app.canGoBack && app.user ? (
				<Button
					label={tr('Go to dashboard', 'الذهاب إلى الرئيسية')}
					variant="ghost"
					onPress={() => app.navigate('dashboard')}
				/>
			) : null}
		</AccountFrame>
	)
}
