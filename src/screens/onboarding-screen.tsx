import { FieldError } from '../lib/field-errors'
import { WalletAppearance, walletDefaults } from '../ui/wallet-appearance'
import { View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useAppTheme } from '../ui/theme-context'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, getSession, type User } from '../api/client'
import { useApp } from '../auth/app-context'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { CURRENCIES, labelFor } from '../lib/finance'
import { RemoteState, Select } from '../ui/forms'
import {
	AppText,
	Button,
	Card,
	Field,
	StateMessage,
} from '../ui/primitives'
import {
	AccountFrame,
	ActionNotice,
	useAccountActions,
	useLocalizedError,
} from './sharing-screen'

interface Currency {
	code: string
	nameAr?: string
	nameEn?: string
}

interface Wallet {
	id: string
	name: string
	currency: string
}

interface MeResponse {
	user: User
	currencies?: Currency[]
}

const BANK_TYPES = ['CASH', 'CHECKING', 'SAVINGS', 'CREDIT', 'INVESTMENT', 'PREPAID']

/** Creates the user's first wallet and bank account, resuming interrupted setup. */
export function OnboardingScreen () {
	const { user } = useApp()
	const tr = useText()
	if (!user) {
		return (
			<AccountFrame title={tr('Get started', 'ابدأ الآن')}>
				<StateMessage title={tr('Sign in to continue', 'سجّل الدخول للمتابعة')} />
			</AccountFrame>
		)
	}
	return <OnboardingContent key={user.id} />
}

function SetupStep ({ step }: { step: 1 | 2 }) {
	const { colors } = useAppTheme()
	const tr = useText()
	return (
		<View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
			<View style={{ padding: 14, borderRadius: 18, backgroundColor: colors.primarySoft }}>
				<Ionicons name={step === 1 ? 'wallet-outline' : 'card-outline'} size={28} color={colors.primary} />
			</View>
			<View style={{ flex: 1, gap: 8 }}>
				<AppText variant="caption" isMuted>
					{step === 1 ? tr('Step 1 of 2', 'الخطوة ١ من ٢') : tr('Step 2 of 2', 'الخطوة ٢ من ٢')}
				</AppText>
				<View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 2, now: step }}
					style={{ flexDirection: 'row', gap: 6 }}>
					{[1, 2].map(index => (
						<View key={index} style={{ height: 6, flex: 1, borderRadius: 4, backgroundColor: index <= step ? colors.primary : colors.border }} />
					))}
				</View>
			</View>
		</View>
	)
}

function OnboardingContent () {
	const app = useApp()
	const tr = useText()
	const { locale } = useI18n()
	const localize = useLocalizedError()
	const actions = useAccountActions()
	const [wallet, setWallet] = useState<Wallet | null>(null)
	const [name, setName] = useState('')
	const [icon, setIcon] = useState<string>(walletDefaults.icon)
	const [color, setColor] = useState<string>(walletDefaults.color)
	const [currency, setCurrency] = useState('SAR')
	const [bankIcon, setBankIcon] = useState('card')
	const [bankColor, setBankColor] = useState('#2563CB')
	const [bankName, setBankName] = useState('')
	const [bankType, setBankType] = useState('CHECKING')
	const [currencies, setCurrencies] = useState<Currency[]>(
		CURRENCIES.map((code) => ({ code })),
	)
	const [isLoading, setIsLoading] = useState(true)
	const [loadError, setLoadError] = useState<string | null>(null)
	const [isInitialized, setIsInitialized] = useState(false)
	const [isComplete, setIsComplete] = useState(false)
	const [isPending, setIsPending] = useState(false)
	const walletRef = useRef<Wallet | null>(null)
	const uncertainWallet = useRef(false)
	const uncertainBank = useRef(false)
	const { store, isOnline, user } = app
	const userId = user!.id

	const findExisting = useCallback(async (online: boolean) => {
		if (!store) throw new Error(tr('Sign in to continue', 'سجّل الدخول للمتابعة'))
		let remote: MeResponse | null = null
		let failure: unknown = null
		if (online) {
			try {
				remote = await api<MeResponse>('/auth/me')
				if (remote.user.id !== userId) {
					throw new Error(tr('The signed-in account changed', 'تغيّر الحساب المسجّل'))
				}
			} catch (err) {
				failure = err
			}
		}
		const local = await store.read()
		const rejected = new Set(
			local.queue
				.filter((q) => q.status === 'rejected' && q.mutation.type === 'create')
				.map((q) => `${q.mutation.entity}:${q.mutation.entityId}`),
		)
		const localWallets = local.records.Account.filter(
			(a) =>
				!a.isArchived &&
				(a.accessRole === 'OWNER' || a.userId === userId) &&
				!rejected.has(`Account:${a.id}`),
		)
		const candidates: Wallet[] = []
		for (const a of remote?.user.accounts || []) {
			if (
				(a.isOwned === true || a.userId === userId) &&
				!a.isArchived &&
				(a.bankAccounts?.length ?? 0) === 0
			) {
				const hasLocalBank = local.records.BankAccount.some(
					(b) =>
						b.accountId === a.id &&
						!b.isArchived &&
						!rejected.has(`BankAccount:${b.id}`),
				)
				const isDeleted = local.queue.some(
					(q) =>
						q.mutation.entity === 'Account' &&
						q.mutation.entityId === a.id &&
						q.mutation.type === 'delete',
				)
				if (!hasLocalBank && !isDeleted) {
					candidates.push({ id: a.id, name: a.name, currency: a.currency })
				}
			}
		}
		for (const a of localWallets) {
			if (candidates.some((c) => c.id === a.id)) continue
			const serverWallet = (remote?.user.accounts || []).find(
				(item: Wallet) => item.id === a.id,
			)
			// Prefer the server's view for wallets that have already synchronized.
			if (remote && (serverWallet || !local.queue.some(
				(q) => q.mutation.entity === 'Account' && q.mutation.entityId === a.id,
			))) {
				continue
			}
			const hasBank = local.records.BankAccount.some(
				(b) =>
					b.accountId === a.id &&
					!b.isArchived &&
					!rejected.has(`BankAccount:${b.id}`),
			)
			if (!hasBank) {
				candidates.push({ id: a.id, name: a.name, currency: a.currency })
			}
		}
		return { remote, failure, candidates, local }
	}, [store, userId, tr])

	const initialize = useCallback(async () => {
		setIsLoading(true)
		setLoadError(null)
		try {
			const result = await findExisting(isOnline)
			if (result.remote?.currencies?.length) {
				setCurrencies(result.remote.currencies)
				await store?.setCache('currencies', result.remote.currencies)
			} else {
				const cached = await store?.getCache<Currency[]>('currencies')
				if (cached?.length) setCurrencies(cached)
			}
			if (result.failure) setLoadError(localize(result.failure))
			const existing = result.candidates[0]
			if (existing) {
				walletRef.current = existing
				setWallet(existing)
				setName(existing.name)
				setCurrency(existing.currency)
			} else if (
				result.remote?.user.onboardingDone ??
				user?.onboardingDone
			) {
				setIsComplete(true)
			}
			setIsInitialized(true)
		} catch (err) {
			setLoadError(localize(err))
		} finally {
			setIsLoading(false)
		}
		// Initialization is repeated only through an explicit retry.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [findExisting, isOnline, store])

	const initializedRef = useRef(false)
	useEffect(() => {
		if (initializedRef.current) return
		initializedRef.current = true
		void initialize()
	}, [initialize])

	const selectWallet = (next: Wallet) => {
		walletRef.current = next
		setWallet(next)
		setName(next.name)
		setCurrency(next.currency)
		app.setWalletId(next.id)
	}

	const handleCreateWallet = () => {
		void actions.run(async () => {
			const trimmed = name.trim()
			if (!trimmed) {
				throw new FieldError('name', tr('Enter a wallet name', 'أدخل اسم المحفظة'))
			}
			if (!currencies.some((c) => c.code === currency)) {
				throw new FieldError('currency', tr('Select a supported currency', 'اختر عملة مدعومة'))
			}
			if (getSession()?.user.id !== userId) {
				throw new Error(tr('The signed-in account changed', 'تغيّر الحساب المسجّل'))
			}

			// Recover a wallet if a previous request succeeded but its response was lost.
			if (uncertainWallet.current) {
				const recovered = await findExisting(app.isOnline)
				if (recovered.failure) throw recovered.failure
				if (recovered.candidates[0]) {
					uncertainWallet.current = false
					selectWallet(recovered.candidates[0])
					return
				}
				uncertainWallet.current = false
			}

			if (app.isOnline) {
				actions.ensureOnline()
				try {
					const result = await api<{ account: Wallet }>('/api/accounts', {
						method: 'POST',
						json: { name: trimmed, currency, icon, color },
					})
					selectWallet(result.account)
				} catch (err) {
					if (
						err && typeof err === 'object' &&
						'status' in err &&
						(Number((err as any).status) === 0 || Number((err as any).status) >= 500)
					) {
						uncertainWallet.current = true
					}
					throw err
				}
				actions.synchronize()
			} else {
				const id = await app.mutate('Account', 'create', null, {
					icon, color,
					name: trimmed,
					currency,
				})
				selectWallet({ id, name: trimmed, currency })
			}
		}, undefined, false)
	}

	const finish = (id: string, pending: boolean) => {
		app.setWalletId(id)
		setIsPending(pending)
		setIsComplete(true)
	}

	const handleCreateBank = () => {
		void actions.run(async () => {
			const current = walletRef.current
			if (!current) {
				throw new Error(tr('Create a wallet first', 'أنشئ محفظة أولاً'))
			}
			const trimmed = bankName.trim()
			if (!trimmed) {
				throw new FieldError('bankName', tr('Enter a bank account name', 'أدخل اسم الحساب البنكي'))
			}
			if (getSession()?.user.id !== userId || !store) {
				throw new Error(tr('The signed-in account changed', 'تغيّر الحساب المسجّل'))
			}

			let local = await store.read()
			let isWalletPending = local.queue.some(
				(q) =>
					q.mutation.entity === 'Account' &&
					q.mutation.entityId === current.id &&
					q.mutation.type === 'create',
			)

			if (app.isOnline && isWalletPending) {
				await app.syncNow()
				await app.syncNow()
				local = await store.read()
				isWalletPending = local.queue.some(
					(q) =>
						q.mutation.entity === 'Account' &&
						q.mutation.entityId === current.id &&
						q.mutation.type === 'create',
				)
			}

			if (app.isOnline && !isWalletPending) {
				actions.ensureOnline()
				if (uncertainBank.current) {
					const result = await api<{
						bankAccounts: Array<{ id: string; name: string }>
					}>(`/api/bank-accounts?accountId=${encodeURIComponent(current.id)}`)
					if (result.bankAccounts.length > 0) {
						uncertainBank.current = false
						await app.refreshUser().catch(() => undefined)
						actions.synchronize()
						finish(current.id, false)
						return
					}
					uncertainBank.current = false
				}
				try {
					await api('/api/bank-accounts', {
						method: 'POST',
						json: {
							accountId: current.id,
							name: trimmed,
							type: bankType, icon: bankIcon, color: bankColor,
							initialBalance: 0,
						},
					})
				} catch (err) {
					if (
						err && typeof err === 'object' &&
						'status' in err &&
						(Number((err as any).status) === 0 || Number((err as any).status) >= 500)
					) {
						uncertainBank.current = true
					}
					throw err
				}
				await app.refreshUser().catch(() => undefined)
				actions.synchronize()
				finish(current.id, false)
				return
			}

			// A wallet created online must be present locally before queuing a bank.
			if (!local.records.Account.some((a) => a.id === current.id)) {
				throw new Error(tr(
					'Connect to the internet to finish setting up this wallet.',
					'اتصل بالإنترنت لإكمال إعداد هذه المحفظة.',
				))
			}
			await app.mutate('BankAccount', 'create', null, {
				accountId: current.id,
				name: trimmed,
				type: bankType, icon: bankIcon, color: bankColor,
				initialBalance: 0,
			})
			finish(current.id, true)
		}, undefined, false)
	}

	const title = tr('Get started', 'ابدأ الآن')

	if (isComplete) {
		return (
			<AccountFrame title={title}>
				<StateMessage
					title={tr('Your setup is complete', 'اكتمل الإعداد')}
					description={isPending
						? tr(
							'Your wallet and bank account are saved on this device and will sync when you are online.',
							'تم حفظ محفظتك وحسابك البنكي على هذا الجهاز وستتم مزامنتهما عند الاتصال بالإنترنت.',
						)
						: tr(
							'You can now start managing your finances.',
							'يمكنك الآن البدء في إدارة أموالك.',
						)}
					actionLabel={tr('Go to dashboard', 'الذهاب إلى الرئيسية')}
					onAction={() => app.navigate('dashboard')}
				/>
				{isPending ? (
					<Button
						label={tr('Open sync', 'فتح المزامنة')}
						variant="secondary"
						onPress={() => app.navigate('sync')}
					/>
				) : null}
			</AccountFrame>
		)
	}

	return (
		<AccountFrame title={title}>
			<RemoteState
				isLoading={isLoading}
				error={loadError}
				hasData={isInitialized}
				onRetry={() => {
					if (isInitialized) {
						void actions.run(async () => {
							const result = await findExisting(app.isOnline)
							if (result.failure) throw result.failure
							if (result.remote?.currencies?.length) {
								setCurrencies(result.remote.currencies)
							}
							if (!walletRef.current && result.candidates[0]) {
								selectWallet(result.candidates[0])
							}
							setLoadError(null)
						}, undefined, false)
					} else {
						void initialize()
					}
				}}
			/>
			{isInitialized ? (
				!wallet ? (
					<Card>
						<SetupStep step={1} />
						<AppText variant="heading">
							{tr('Create your first wallet', 'أنشئ محفظتك الأولى')}
						</AppText>
						<AppText isMuted>
							{tr(
								'Choose a name and the currency you use for this wallet.',
								'اختر اسمًا والعملة التي تستخدمها لهذه المحفظة.',
							)}
						</AppText>
						<Field
							label={tr('Wallet name', 'اسم المحفظة')}
							focusRequest={actions.fieldErrors}
							error={actions.fieldErrors['name']}
							value={name}
							onChangeText={actions.edit('name', setName)}
							placeholder={tr('Personal wallet', 'المحفظة الشخصية')}
							editable={!actions.isBusy}
						/>
						<Select
							label={tr('Currency', 'العملة')}
							focusRequest={actions.fieldErrors}
							error={actions.fieldErrors['currency']}
							value={currency}
							required
							options={currencies.map((c) => {
								const translated = locale === 'ar' ? c.nameAr : c.nameEn
								return {
									value: c.code,
									label: translated ? `${c.code} — ${translated}` : c.code,
								}
							})}
							onChange={(value) => {
								actions.clearField('currency')
								if (!actions.isBusy) setCurrency(value)
							}}
						/>
						<WalletAppearance name={name} currency={currency} icon={icon} color={color}
							onIcon={setIcon} onColor={setColor} />
						<ActionNotice actions={actions} />
						<Button
							label={tr('Create wallet and continue', 'إنشاء المحفظة والمتابعة')}
							onPress={handleCreateWallet}
							isDisabled={actions.isBusy}
							isLoading={actions.isBusy}
						/>
					</Card>
				) : (
					<Card>
						<SetupStep step={2} />
						<AppText variant="heading">
							{tr('Add your first bank account', 'أضف حسابك البنكي الأول')}
						</AppText>
						<AppText isMuted>
							{tr(
								`Add an account to ${wallet.name} (${wallet.currency}). It starts with a zero balance.`,
								`أضف حسابًا إلى ${wallet.name} (${wallet.currency}). يبدأ الحساب برصيد صفر.`,
							)}
						</AppText>
						<Field
							label={tr('Bank account name', 'اسم الحساب البنكي')}
							focusRequest={actions.fieldErrors}
							error={actions.fieldErrors['bankName']}
							value={bankName}
							onChangeText={actions.edit('bankName', setBankName)}
							placeholder={tr('Main account', 'الحساب الرئيسي')}
							editable={!actions.isBusy}
						/>
						<Select
							label={tr('Account type', 'نوع الحساب')}
							value={bankType}
							required
							options={BANK_TYPES.map((value) => ({
								value,
								label: labelFor(value, locale),
							}))}
							onChange={(value) => {
								if (!actions.isBusy) setBankType(value)
							}}
						/>
						<WalletAppearance bank name={bankName} currency={wallet.currency} icon={bankIcon} color={bankColor}
							onIcon={setBankIcon} onColor={setBankColor} />
						<ActionNotice actions={actions} />
						<Button
							label={tr('Finish setup', 'إنهاء الإعداد')}
							onPress={handleCreateBank}
							isDisabled={actions.isBusy}
							isLoading={actions.isBusy}
						/>
					</Card>
				)
			) : null}
			{!app.canGoBack && !isLoading ? (
				<Button
					label={tr('Sign out', 'تسجيل الخروج')}
					variant="ghost"
					isDisabled={actions.isBusy}
					onPress={() => {
						void actions.run(async () => {
							const pending = app.view.queue.length
							const ok = await actions.confirm(
								tr('Sign out', 'تسجيل الخروج'),
								pending
									? tr(
										'Signing out removes unsynchronized changes from this device.',
										'يؤدي تسجيل الخروج إلى حذف التغييرات غير المتزامنة من هذا الجهاز.',
									)
									: tr('Sign out of your account?', 'هل تريد تسجيل الخروج من حسابك؟'),
							)
							if (ok) await app.logout()
						}, undefined, false)
					}}
				/>
			) : null}
		</AccountFrame>
	)
}
