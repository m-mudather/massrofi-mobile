import { useExpiryClock } from '../lib/use-expiry-clock'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Linking, Platform } from 'react-native'
import { api, getSession } from '../api/client'
import { useApp } from '../auth/app-context'
import * as play from '../features/billing/play-store'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { withExternalActivity } from '../lib/external-activity'
import { displayDate, errorMessage } from '../ui/forms'
import { AppText, Button, Card, Screen } from '../ui/primitives'

interface PlanOffer {
	productId: string
	basePlanId: string
	offerToken: string
	price: string
	tier: 'starter' | 'pro'
}

function checkoutExpired (expiresAt: string) {
	const expiry = new Date(expiresAt).getTime()
	return !Number.isFinite(expiry) || expiry <= Date.now()
}

/** Displays unified subscription status and Google Play purchase options. */
export function ProScreen () {
	const now = useExpiryClock()
	const { store, user, isOnline, goBack } = useApp()
	const tr = useText()
	const { locale } = useI18n()
	const [subscription, setSubscription] = useState<any>(null)
	const [offers, setOffers] = useState<PlanOffer[]>([])
	const [error, setError] = useState<string | null>(null)
	const [message, setMessage] = useState<string | null>(null)
	const [isBusy, setIsBusy] = useState(false)
	const connected = useRef(false)
	const userId = user?.id

	const save = useCallback(async (result: any) => {
		if (!store || getSession()?.user.id !== userId) return
		setSubscription(result.subscription)
		await store.setCache('billing', {
			...result,
			cachedAt: new Date().toISOString(),
		})
	}, [store, userId])

	const cancelIntent = useCallback(async () => {
		await api('/billing/checkout-intent/cancel', {
			method: 'POST',
			json: { provider: 'google' },
		}).catch(() => undefined)
	}, [])

	useEffect(() => {
		let active = true
		const subscriptions: { remove: () => void }[] = []
		void (async () => {
			try {
				const cached = await store?.getCache<any>('billing')
				if (active && cached) setSubscription(cached.subscription)
				const result = await api('/billing/subscription')
				if (active) await save(result)
			} catch (err) {
				if (active) setError(errorMessage(err))
			}
		})()

		if (Platform.OS === 'android') {
			subscriptions.push(play.purchaseUpdatedListener((purchase) => {
				void (async () => {
					try {
						if (!purchase.purchaseToken) {
							throw new Error(tr('Purchase token is missing', 'رمز الشراء غير موجود'))
						}
						const result = await api('/billing/google/verify', {
							method: 'POST',
							json: {
								purchaseToken: purchase.purchaseToken,
								productId: purchase.productId,
							},
						})
						await save(result)
						if (purchase.purchaseState === 'purchased') {
							await play.finishTransaction({ purchase, isConsumable: false })
							setMessage(tr('Subscription verified', 'تم التحقق من الاشتراك'))
						} else {
							setMessage(tr(
								'Payment is pending. Your subscription will activate after confirmation.',
								'الدفع قيد الانتظار. سيتم تفعيل اشتراكك بعد التأكيد.',
							))
						}
					} catch (err) {
						setError(errorMessage(err))
					} finally {
						setIsBusy(false)
					}
				})()
			}))
			subscriptions.push(play.purchaseErrorListener((err) => {
				void cancelIntent()
				setIsBusy(false)
				if (String(err.code) === 'user-cancelled') {
					setMessage(tr('Purchase cancelled', 'تم إلغاء الشراء'))
				} else {
					setError(err.message)
				}
			}))
			void (async () => {
				try {
					await play.initConnection()
					connected.current = true
					const products = await play.fetchProducts({
						skus: ['masareefi_starter', 'masareefi_pro'],
						type: 'subs',
					}) as any[]
					const next: PlanOffer[] = []
					for (const product of products || []) {
						for (const offer of product.subscriptionOffers || []) {
							const base = offer.basePlanIdAndroid
							if (!base || !offer.offerTokenAndroid) continue
							if (next.some((o) => o.productId === product.id && o.basePlanId === base)) {
								// Prefer the regular base plan when multiple offers exist.
								if (offer.id && offer.id !== base) continue
								next.splice(next.findIndex(
									(o) => o.productId === product.id && o.basePlanId === base,
								), 1)
							}
							next.push({
								productId: product.id,
								basePlanId: base,
								offerToken: offer.offerTokenAndroid,
								price: offer.displayPrice || product.displayPrice,
								tier: product.id === 'masareefi_pro' ? 'pro' : 'starter',
							})
						}
					}
					if (active) setOffers(next)
				} catch (err) {
					if (active) setError(errorMessage(err))
				}
			})()
		}
		return () => {
			active = false
			for (const subscription of subscriptions) subscription.remove()
		}
	}, [store, save, cancelIntent, tr])

	const handleBuy = async (offer: PlanOffer) => {
		setIsBusy(true)
		setError(null)
		setMessage(null)
		let reserved = false
		try {
			const intent = await api('/billing/checkout-intent', {
				method: 'POST',
				json: { provider: 'google' },
			})
			reserved = true
			const allowed = intent.products?.some(
				(p: any) => p.productId === offer.productId && p.basePlanId === offer.basePlanId,
			)
			if (!intent.allowed || !allowed || checkoutExpired(intent.expiresAt)) {
				throw new Error(tr('This subscription is unavailable', 'هذا الاشتراك غير متاح'))
			}
			await withExternalActivity(async () => {
				await play.requestPurchase({
					type: 'subs',
					request: {
						google: {
							skus: [offer.productId],
							obfuscatedAccountId: intent.obfuscatedAccountId,
							subscriptionOffers: [{
								sku: offer.productId,
								offerToken: offer.offerToken,
							}],
						},
					},
				})
			})
		} catch (err) {
			if (reserved) await cancelIntent()
			setError(errorMessage(err))
			setIsBusy(false)
		}
	}

	const handleRestore = async () => {
		setIsBusy(true)
		setError(null)
		setMessage(null)
		try {
			let purchases: any[] = []
			if (Platform.OS === 'android') {
				if (!connected.current) {
					await play.initConnection()
					connected.current = true
				}
				purchases = await play.getAvailablePurchases()
			}
			const valid = purchases.filter((p) => p.purchaseToken)
			const result = await api('/billing/google/restore', {
				method: 'POST',
				json: {
					purchases: valid.slice(0, 20).map((p) => ({
						purchaseToken: p.purchaseToken,
						productId: p.productId,
					})),
				},
			})
			await save(result)
			for (const purchase of valid) {
				if (purchase.purchaseState === 'purchased') {
					await play.finishTransaction({ purchase, isConsumable: false })
				}
			}
			setMessage(tr('Purchases restored', 'تمت استعادة المشتريات'))
		} catch (err) {
			setError(errorMessage(err))
		} finally {
			setIsBusy(false)
		}
	}

	const entitlement = subscription?.entitlement
	const isActive = Boolean(
		entitlement?.active &&
		(!entitlement.expiresAt || new Date(entitlement.expiresAt).getTime() > now),
	)
	const tierName = (tier: string) => {
		if (tier === 'pro') return tr('Pro', 'احترافي')
		if (tier === 'starter') return tr('Starter', 'المبتدئ')
		return tr('Free', 'مجاني')
	}

	return (
			<Screen title={tr('Subscriptions', 'الاشتراكات')} onBack={goBack}>
				<Card>
					<AppText variant="heading">
						{tr('Current plan', 'الخطة الحالية')}: {tierName(isActive ? entitlement.tier : 'free')}
					</AppText>
					{isActive && entitlement.expiresAt ? (
						<AppText>
							{subscription.cancelAtPeriodEnd
								? tr('Access until', 'متاح حتى')
								: tr('Current period ends', 'نهاية الفترة الحالية')}
							{' '}{displayDate(entitlement.expiresAt)}
						</AppText>
					) : null}
					<AppText isMuted>
						{tr(
							'Your subscription applies to your Masareefi account on all devices.',
							'يسري اشتراكك على حساب مصاريفي في جميع أجهزتك.',
						)}
					</AppText>
					{!isOnline ? (
						<AppText>{tr('Showing the last verified subscription.', 'يتم عرض آخر اشتراك تم التحقق منه.')}</AppText>
					) : null}
					{subscription?.provider === 'google' ? (
						<Button
							label={tr('Manage in Google Play', 'الإدارة في Google Play')}
							variant="secondary"
							onPress={() => void Linking.openURL(
								subscription.managementUrl ||
								'https://play.google.com/store/account/subscriptions?package=com.namilab.masareefi',
							)}
						/>
					) : null}
					{subscription?.provider === 'paddle' ? (
						<AppText>
							{tr(
								'Your existing subscription is managed outside Google Play.',
								'تتم إدارة اشتراكك الحالي خارج Google Play.',
							)}
						</AppText>
					) : null}
				</Card>
				<Card>
					<AppText variant="heading">{tr('More with a subscription', 'مزايا إضافية مع الاشتراك')}</AppText>
					<AppText>
						{tr(
							'Get higher limits for the assistant, receipt scanning, and insights.',
							'احصل على حدود أعلى للمساعد وتحليل الإيصالات والرؤى المالية.',
						)}
					</AppText>
					<AppText isMuted>
						{tr(
							'Your financial data remains available if your subscription ends.',
							'تبقى بياناتك المالية متاحة عند انتهاء اشتراكك.',
						)}
					</AppText>
				</Card>
				{error ? <AppText accessibilityRole="alert">{error}</AppText> : null}
				{message ? <AppText accessibilityLiveRegion="polite">{message}</AppText> : null}
				{(!subscription || subscription.canCheckout !== false) && !isActive ? (
					offers.length ? offers.map((offer) => (
						<Card key={`${offer.productId}:${offer.basePlanId}`}>
							<AppText variant="heading">
								{tierName(offer.tier)} · {
									offer.basePlanId === 'yearly'
										? tr('Yearly', 'سنوي')
										: tr('Monthly', 'شهري')
								}
							</AppText>
							<AppText>{`\u2068${offer.price}\u2069`}</AppText>
							<Button
								label={tr('Subscribe with Google Play', 'الاشتراك عبر Google Play')}
								isDisabled={isBusy || !isOnline}
								onPress={() => void handleBuy(offer)}
							/>
						</Card>
					)) : (
						<Card>
							<AppText isMuted>
								{locale === 'ar'
									? 'لا تتوفر خطط Google Play حاليًا على هذا الجهاز.'
									: 'Google Play plans are currently unavailable on this device.'}
							</AppText>
						</Card>
					)
				) : null}
				<Button
					label={tr('Restore purchases', 'استعادة المشتريات')}
					variant="secondary"
					isLoading={isBusy}
					isDisabled={!isOnline}
					onPress={() => void handleRestore()}
				/>
			</Screen>
		)
}
