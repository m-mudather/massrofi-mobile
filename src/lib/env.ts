export interface Environment {
	apiUrl: string
	webUrl: string
}

export const ENVIRONMENTS = {
	staging: {
		apiUrl: 'https://staging-api.massrofi.nami-lab.com',
		webUrl: 'https://staging.massrofi.nami-lab.com',
	},
	production: {
		apiUrl: 'https://api.massrofi.nami-lab.com',
		webUrl: 'https://massrofi.nami-lab.com',
	},
} as const

/** Resolves public service URLs and removes trailing slashes. */
export function resolveEnvironment (
	apiUrl?: string,
	webUrl?: string,
	isDevelopment = false,
): Environment {
	const fallback = isDevelopment
		? ENVIRONMENTS.staging
		: ENVIRONMENTS.production
	return {
		apiUrl: (apiUrl || fallback.apiUrl).replace(/\/+$/, ''),
		webUrl: (webUrl || fallback.webUrl).replace(/\/+$/, ''),
	}
}

export const env = resolveEnvironment(
	process.env.EXPO_PUBLIC_API_URL,
	process.env.EXPO_PUBLIC_WEB_URL,
	typeof __DEV__ !== 'undefined' && __DEV__,
)
