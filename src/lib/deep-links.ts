export interface DeepLink {
	name: string
	params: Record<string, any>
}

const ALLOWED = new Set([
	'dashboard', 'history', 'accounts', 'more', 'transaction', 'transfer',
	'sync', 'categories', 'debts', 'budgets', 'goals', 'recurring', 'lists',
	'sharing', 'referrals', 'notifications', 'feedback', 'profile',
	'onboarding', 'analytics', 'data', 'assistant', 'pro', 'settings',
])

/** Parses Masareefi custom-scheme and website links into application routes. */
export function parseDeepLink (url: string): DeepLink | null {
	try {
		const parsed = new URL(url)
		let segments: string[]
		if (parsed.protocol === 'masareefi:') {
			segments = [parsed.hostname, ...parsed.pathname.split('/')].filter(Boolean)
		} else if (
			parsed.protocol === 'https:' &&
			['massrofi.nami-lab.com', 'staging.massrofi.nami-lab.com'].includes(parsed.hostname)
		) {
			segments = parsed.pathname.split('/').filter(Boolean)
			if (segments[0] === 'ar' || segments[0] === 'en') segments.shift()
		} else {
			return null
		}
		segments = segments.map(decodeURIComponent)
		const params: Record<string, any> = {}
		parsed.searchParams.forEach((value, key) => {
			if (['type', 'userId', 'id', 'accountId', 'bankAccountId', 'notificationId'].includes(key)) {
				params[key] = value
			}
		})
		const [first, second] = segments
		if (first === 'add') return { name: 'transaction', params }
		if (first === 'invite' && second) {
			return { name: 'invite', params: { token: second, kind: 'invite' } }
		}
		if (first === 'referral' && second) {
			return { name: 'invite', params: { token: second, kind: 'referral' } }
		}
		if (first === 'auth' && second === 'reset') {
			const token = parsed.searchParams.get('token')
			return token ? { name: 'reset', params: { token } } : null
		}
		if (first === 'lists' && second) return { name: 'list', params: { id: second } }
		if (first === 'accounts' && second === 'bank' && segments[2]) {
			return { name: 'bank-accounts', params: { id: segments[2] } }
		}
		if (first && ALLOWED.has(first)) return { name: first, params }
		return null
	} catch {
		return null
	}
}
