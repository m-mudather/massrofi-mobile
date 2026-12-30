import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	type ReactNode,
} from 'react'
import { AppState } from 'react-native'
import NetInfo from '@react-native-community/netinfo'
import {
	api,
	ApiError,
	clearSession,
	getSession,
	loadSession,
	onSessionExpired,
	saveSession,
	type Tokens,
	type User,
} from '../api/client'
import { deleteUserStore, openUserStore } from '../sync/database'
import type { SyncStore } from '../sync/store'
import {
	ENTITIES,
	type Data,
	type Entity,
	type MutationType,
	type ViewState,
} from '../sync/types'

export interface Route {
	name: string
	params?: Record<string, any>
}

interface AppContextValue {
	isReady: boolean
	startupError: string | null
	user: User | null
	store: SyncStore | null
	view: ViewState
	isOnline: boolean
	isSyncing: boolean
	syncError: string | null
	isSessionExpired: boolean
	walletId: string | null
	setWalletId: (id: string | null) => void
	route: Route
	navigate: (name: string, params?: Record<string, any>) => void
	goBack: () => void
	canGoBack: boolean
	acceptAuth: (result: any) => Promise<boolean>
	refreshUser: () => Promise<void>
	logout: () => Promise<void>
	syncNow: () => Promise<void>
	mutate: (
		entity: Entity,
		type: MutationType,
		id: string | null,
		changes?: Record<string, any>,
	) => Promise<string>
}

function emptyView (): ViewState {
	const records = {} as Record<Entity, Data[]>
	for (const entity of ENTITIES) records[entity] = []
	return { records, queue: [], lastSyncedAt: null }
}

const AppContext = createContext<AppContextValue | null>(null)

type Cleanup = () => Promise<void>
const logoutCleanups = new Set<Cleanup>()

/** Registers device cleanup that runs before an account is signed out. */
export function registerLogoutCleanup (cleanup: Cleanup): () => void {
	logoutCleanups.add(cleanup)
	return () => {
		logoutCleanups.delete(cleanup)
	}
}

/** Provides authentication, account-isolated data, synchronization, and navigation. */
export function AppProvider ({ children }: { children: ReactNode }) {
	const [isReady, setIsReady] = useState(false)
	const [startupError, setStartupError] = useState<string | null>(null)
	const [user, setUser] = useState<User | null>(null)
	const [store, setStore] = useState<SyncStore | null>(null)
	const [view, setView] = useState<ViewState>(emptyView)
	const [isOnline, setIsOnline] = useState(true)
	const [isSyncing, setIsSyncing] = useState(false)
	const [syncError, setSyncError] = useState<string | null>(null)
	const [isSessionExpired, setIsSessionExpired] = useState(false)
	const [walletId, setWalletId] = useState<string | null>(null)
	const [routes, setRoutes] = useState<Route[]>([{ name: 'dashboard' }])
	const storeRef = useRef<SyncStore | null>(null)
	const unsubscribeRef = useRef<(() => void) | null>(null)
	const expiredRef = useRef(false)
	const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const failuresRef = useRef(0)
	const syncRef = useRef<() => Promise<void>>(async () => undefined)
	const transitionRef = useRef<Promise<unknown>>(Promise.resolve())

	const closeStore = useCallback(async () => {
		if (retryRef.current) clearTimeout(retryRef.current)
		retryRef.current = null
		unsubscribeRef.current?.()
		unsubscribeRef.current = null
		const previous = storeRef.current
		storeRef.current = null
		setStore(null)
		setView(emptyView())
		setWalletId(null)
		setIsSyncing(false)
		setSyncError(null)
		if (previous) await previous.close()
	}, [])

	const activate = useCallback(async (nextUser: User) => {
		if (storeRef.current?.userId === nextUser.id) {
			setUser((current) => ({ ...current, ...nextUser }))
			return
		}
		await closeStore()
		const next = await openUserStore(nextUser.id)
		storeRef.current = next
		let revision = 0
		const reload = () => {
			const current = ++revision
			void next.read().then((state) => {
				if (storeRef.current === next && current === revision) setView(state)
			}).catch((err: unknown) => {
				if (storeRef.current === next) {
					setSyncError(err instanceof Error ? err.message : String(err))
				}
			})
		}
		unsubscribeRef.current = next.subscribe(reload)
		const cached = await next.getCache<User>('user')
		const initial = await next.read()
		setView(initial)
		setUser({ ...cached, ...nextUser })
		setStore(next)
		setRoutes([{ name: 'dashboard' }])
	}, [closeStore])

	const refreshUser = useCallback(async () => {
		const active = storeRef.current
		if (!active) return
		const result = await api<{ user: User }>('/auth/me')
		if (storeRef.current !== active || result.user.id !== active.userId) return
		await active.setCache('user', result.user)
		setUser(result.user)
	}, [])

	const syncNow = useCallback(async () => {
		const active = storeRef.current
		if (!active || expiredRef.current) return
		if (retryRef.current) clearTimeout(retryRef.current)
		retryRef.current = null
		setIsSyncing(true)
		try {
			await active.sync({
				push: (mutations) => {
					if (getSession()?.user.id !== active.userId) {
						throw new ApiError('Session changed', 401)
					}
					return api('/api/sync/push', {
						method: 'POST',
						json: { mutations },
					})
				},
				pull: (cursor, limit = 200) => {
					if (getSession()?.user.id !== active.userId) {
						throw new ApiError('Session changed', 401)
					}
					const params = new URLSearchParams({ limit: String(limit) })
					if (cursor !== null) params.set('cursor', cursor)
					return api(`/api/sync/pull?${params.toString()}`)
				},
			})
			if (storeRef.current !== active) return
			failuresRef.current = 0
			setSyncError(null)
			await refreshUser().catch(() => undefined)
			try {
				const billing = await api('/billing/subscription')
				if (storeRef.current === active) {
					await active.setCache('billing', {
						...billing,
						cachedAt: new Date().toISOString(),
					})
				}
			} catch {
				// Preserve the last verified subscription when billing is unavailable.
			}
		} catch (err) {
			if (storeRef.current !== active) return
			const message = err instanceof Error ? err.message : String(err)
			setSyncError(message)
			const status = err instanceof ApiError ? err.status : 0
			if (
				!expiredRef.current &&
				status !== 401 &&
				status !== 403
			) {
				failuresRef.current += 1
				const delay = Math.min(
					120000,
					2000 * 2 ** Math.min(failuresRef.current - 1, 6),
				)
				retryRef.current = setTimeout(() => {
					void syncRef.current()
				}, delay)
			}
		} finally {
			if (storeRef.current === active) setIsSyncing(false)
		}
	}, [refreshUser])

	syncRef.current = syncNow

	useEffect(() => {
		let active = true
		void (async () => {
			try {
				const saved = await loadSession()
				if (saved && active) await activate(saved.user)
			} catch (err) {
				if (active) {
					setStartupError(err instanceof Error ? err.message : String(err))
				}
			} finally {
				if (active) setIsReady(true)
			}
		})()
		return () => {
			active = false
		}
	}, [activate])

	useEffect(() => onSessionExpired(() => {
		expiredRef.current = true
		setIsSessionExpired(true)
		if (retryRef.current) clearTimeout(retryRef.current)
	}), [])

	useEffect(() => {
		if (!store) return
		void syncRef.current()
		let wasOnline = true
		const unsubscribe = NetInfo.addEventListener((state) => {
			const online =
				state.isConnected !== false && state.isInternetReachable !== false
			setIsOnline(online)
			if (online && !wasOnline) void syncRef.current()
			wasOnline = online
		})
		const appState = AppState.addEventListener('change', (state) => {
			if (state === 'active') void syncRef.current()
		})
		const interval = setInterval(() => {
			if (AppState.currentState === 'active' && wasOnline) {
				void syncRef.current()
			}
		}, 60000)
		return () => {
			unsubscribe()
			appState.remove()
			clearInterval(interval)
		}
	}, [store])

	const acceptAuth = useCallback(async (result: any): Promise<boolean> => {
		if (!result?.user || !result?.tokens) return false
		const task = transitionRef.current.then(async () => {
			const previous = storeRef.current
			if (previous && previous.userId !== result.user.id) {
				for (const cleanup of logoutCleanups) {
					await cleanup().catch(() => undefined)
				}
				await clearSession()
				await closeStore()
			}
			await saveSession({ user: result.user, tokens: result.tokens as Tokens })
			expiredRef.current = false
			setIsSessionExpired(false)
			await activate(result.user)
			await storeRef.current?.setCache('user', result.user)
		})
		transitionRef.current = task.catch(() => undefined)
		await task
		void syncRef.current()
		return true
	}, [activate, closeStore])

	const logout = useCallback(async () => {
		const task = transitionRef.current.then(async () => {
			const current = getSession()
			const userId = current?.user.id || storeRef.current?.userId
			for (const cleanup of logoutCleanups) {
				await cleanup().catch(() => undefined)
			}
			await clearSession()
			setUser(null)
			await closeStore()
			if (userId) await deleteUserStore(userId)
			expiredRef.current = false
			setIsSessionExpired(false)
			setRoutes([{ name: 'dashboard' }])
			if (current) {
				void api('/auth/mobile/logout', {
					method: 'POST',
					auth: false,
					json: { refreshToken: current.tokens.refreshToken },
					timeoutMs: 10000,
				}).catch(() => undefined)
			}
		})
		transitionRef.current = task.catch(() => undefined)
		await task
	}, [closeStore])

	const mutate = useCallback<AppContextValue['mutate']>(
		async (entity, type, id, changes = {}) => {
			const active = storeRef.current
			if (!active) throw new Error('Sign in to continue')
			const result = await active.mutate(entity, type, id, changes)
			if (isOnline && !expiredRef.current) {
				// A running sync may have already pushed its queue; run again afterwards.
				void syncRef.current().then(async () => {
					if (storeRef.current !== active) return
					const state = await active.read()
					if (state.queue.some((q) => q.status === 'pending' && !q.attempted)) {
						await syncRef.current()
					}
				}).catch(() => undefined)
			}
			return result
		},
		[isOnline],
	)

	const navigate = useCallback((name: string, params?: Record<string, any>) => {
		setRoutes((current) => {
			if (['dashboard', 'history', 'accounts', 'more'].includes(name)) {
				return name === 'dashboard'
					? [{ name, params }]
					: [{ name: 'dashboard' }, { name, params }]
			}
			return [...current, { name, params }]
		})
	}, [])

	const goBack = useCallback(() => {
		setRoutes((current) =>
			current.length > 1 ? current.slice(0, -1) : current,
		)
	}, [])

	const value = useMemo<AppContextValue>(() => ({
		isReady,
		startupError,
		user,
		store,
		view,
		isOnline,
		isSyncing,
		syncError,
		isSessionExpired,
		walletId,
		setWalletId,
		route: routes[routes.length - 1],
		navigate,
		goBack,
		canGoBack: routes.length > 1,
		acceptAuth,
		refreshUser,
		logout,
		syncNow,
		mutate,
	}), [
		isReady, startupError, user, store, view, isOnline, isSyncing, syncError,
		isSessionExpired, walletId, routes, navigate, goBack, acceptAuth,
		refreshUser, logout, syncNow, mutate,
	])

	return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

/** Returns the current application state and actions. */
export function useApp (): AppContextValue {
	const context = useContext(AppContext)
	if (!context) throw new Error('useApp must be used within AppProvider')
	return context
}
