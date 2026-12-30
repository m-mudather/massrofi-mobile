import { env } from '../lib/env'
import { secureDelete, secureGet, secureSet } from '../lib/secure-storage'

export interface Tokens {
	accessToken: string
	refreshToken: string
}

export interface User {
	id: string
	email: string
	name?: string | null
	image?: string | null
	locale?: 'ar' | 'en' | string
	onboardingDone?: boolean
	[key: string]: any
}

export interface Session {
	user: Pick<User, 'id' | 'email'>
	tokens: Tokens
}

export class ApiError extends Error {
	constructor (
		message: string,
		public readonly status: number,
		public readonly code?: string,
		public readonly body?: any,
	) {
		super(message)
		this.name = 'ApiError'
	}
}

export interface RequestOptions {
	method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
	json?: unknown
	auth?: boolean
	response?: 'json' | 'base64' | 'text'
	timeoutMs?: number
}

const SESSION_KEY = 'masareefi.session'

let session: Session | null = null
let generation = 0
let refreshing: Promise<void> | null = null
let writes: Promise<unknown> = Promise.resolve()
const expiredListeners = new Set<() => void>()

function persist (value: Session | null): Promise<void> {
	const next = writes.then(async () => {
		if (value) await secureSet(SESSION_KEY, JSON.stringify(value))
		else await secureDelete(SESSION_KEY)
	})
	writes = next.catch(() => undefined)
	return next
}

/** Restores the saved session without requiring a network connection. */
export async function loadSession (): Promise<Session | null> {
	const raw = await secureGet(SESSION_KEY)
	if (!raw) {
		session = null
		return null
	}
	try {
		const parsed = JSON.parse(raw) as Session & { apiUrl?: string }
		if (
			!parsed.user?.id ||
			!parsed.tokens?.accessToken ||
			!parsed.tokens?.refreshToken ||
			(parsed.apiUrl && parsed.apiUrl !== env.apiUrl)
		) {
			await persist(null)
			session = null
			return null
		}
		session = { user: parsed.user, tokens: parsed.tokens }
	} catch {
		await persist(null)
		session = null
	}
	return session
}

/** Starts a new session and invalidates requests from any previous session. */
export async function saveSession (value: Session): Promise<void> {
	generation += 1
	refreshing = null
	session = {
		user: { id: value.user.id, email: value.user.email },
		tokens: value.tokens,
	}
	await persist({ ...session, apiUrl: env.apiUrl } as Session)
}

/** Updates the saved access token after an authenticated profile change. */
export async function updateTokens (tokens: Partial<Tokens>): Promise<void> {
	if (!session) return
	session = {
		...session,
		tokens: { ...session.tokens, ...tokens },
	}
	await persist({ ...session, apiUrl: env.apiUrl } as Session)
}

/** Returns the current session. */
export function getSession (): Session | null {
	return session
}

/** Clears local credentials and invalidates in-flight requests. */
export async function clearSession (): Promise<void> {
	generation += 1
	refreshing = null
	session = null
	await persist(null)
}

/** Subscribes to session expiration events. */
export function onSessionExpired (listener: () => void): () => void {
	expiredListeners.add(listener)
	return () => {
		expiredListeners.delete(listener)
	}
}

async function rawRequest<T> (
	path: string,
	options: RequestOptions,
	accessToken?: string,
): Promise<T> {
	const controller = new AbortController()
	const timer = setTimeout(
		() => controller.abort(),
		options.timeoutMs ?? 45000,
	)
	try {
		const headers: Record<string, string> = {
			Accept: 'application/json',
			'X-Masareefi-Client': 'mobile',
		}
		if (options.json !== undefined) headers['Content-Type'] = 'application/json'
		if (accessToken) headers.Authorization = `Bearer ${accessToken}`
		let response: Response
		try {
			response = await fetch(`${env.apiUrl}${path}`, {
				method: options.method || 'GET',
				headers,
				credentials: 'omit',
				body: options.json === undefined ? undefined : JSON.stringify(options.json),
				signal: controller.signal,
			})
		} catch {
			throw new ApiError(
				controller.signal.aborted ? 'Request timed out' : 'Network unavailable',
				0,
				controller.signal.aborted ? 'TIMEOUT' : 'NETWORK',
			)
		}
		if (!response.ok) {
			let body: any = null
			try {
				body = await response.json()
			} catch {
				// The status code still describes the failure.
			}
			throw new ApiError(
				body?.error || body?.message || `Request failed (${response.status})`,
				response.status,
				body?.code,
				body,
			)
		}
		if (response.status === 204) return undefined as T
		if (options.response === 'base64') {
			const blob = await response.blob()
			return await new Promise<T>((resolve, reject) => {
				const reader = new FileReader()
				reader.onerror = () => reject(new Error('Could not read downloaded file'))
				reader.onload = () => {
					const result = String(reader.result || '')
					resolve(result.slice(result.indexOf(',') + 1) as T)
				}
				reader.readAsDataURL(blob)
			})
		}
		if (options.response === 'text') return (await response.text()) as T
		const text = await response.text()
		if (!text) return undefined as T
		return JSON.parse(text) as T
	} finally {
		clearTimeout(timer)
	}
}

async function refresh (expectedGeneration: number): Promise<void> {
	if (refreshing) return refreshing
	const current = session
	if (!current) throw new ApiError('Unauthorized', 401)
	const task = (async () => {
		try {
			const result = await rawRequest<{ tokens: Tokens }>(
				'/auth/mobile/refresh',
				{
					method: 'POST',
					json: { refreshToken: current.tokens.refreshToken },
				},
			)
			if (generation !== expectedGeneration || !session) {
				throw new ApiError('Session changed', 401, 'SESSION_CHANGED')
			}
			await updateTokens(result.tokens)
		} catch (err) {
			if (
				err instanceof ApiError &&
				(err.status === 401 || err.status === 403) &&
				generation === expectedGeneration
			) {
				for (const listener of expiredListeners) listener()
			}
			throw err
		}
	})()
	refreshing = task
	try {
		await task
	} finally {
		if (refreshing === task) refreshing = null
	}
}

/** Sends an API request, refreshing an expired access token once. */
export async function api<T = any> (
	path: string,
	options: RequestOptions = {},
): Promise<T> {
	const startGeneration = generation
	const authenticated = options.auth !== false
	const token = authenticated ? session?.tokens.accessToken : undefined
	if (authenticated && !token) throw new ApiError('Unauthorized', 401)

	const check = () => {
		if (authenticated && generation !== startGeneration) {
			throw new ApiError('Session changed', 401, 'SESSION_CHANGED')
		}
	}
	try {
		const result = await rawRequest<T>(path, options, token)
		check()
		return result
	} catch (err) {
		check()
		if (
			!authenticated ||
			!(err instanceof ApiError) ||
			err.status !== 401
		) {
			throw err
		}
		if (session?.tokens.accessToken === token) {
			await refresh(startGeneration)
		}
		check()
		const result = await rawRequest<T>(
			path,
			options,
			session?.tokens.accessToken,
		)
		check()
		return result
	}
}

/** Builds a query string, omitting empty filter values. */
export function queryString (params: Record<string, unknown>): string {
	const search = new URLSearchParams()
	for (const [key, value] of Object.entries(params)) {
		if (value !== undefined && value !== null && value !== '') {
			search.set(key, String(value))
		}
	}
	const text = search.toString()
	return text ? `?${text}` : ''
}
