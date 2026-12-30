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
import { Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { getLocales } from 'expo-localization'
import {
	getDirection,
	resolveLocale,
	translations,
	type Direction,
	type Locale,
	type TranslationKey,
} from './translations'

const LOCALE_KEY = 'masareefi.locale'

export interface I18nContextValue {
	locale: Locale
	direction: Direction
	isRtl: boolean
	isReady: boolean
	hasStorageError: boolean
	setLocale: (locale: Locale) => void
	t: (key: TranslationKey) => string
}

const I18nContext = createContext<I18nContextValue | null>(null)

interface I18nProviderProps {
	children: ReactNode
}

/** Provides persisted language selection and immediate direction changes. */
export function I18nProvider ({ children }: I18nProviderProps) {
	const [locale, setCurrentLocale] = useState<Locale>('ar')
	const [isReady, setIsReady] = useState(false)
	const [hasStorageError, setHasStorageError] = useState(false)
	const writes = useRef<Promise<void>>(Promise.resolve())

	useEffect(() => {
		let isActive = true
		async function load () {
			let saved: string | null = null
			try {
				saved = await AsyncStorage.getItem(LOCALE_KEY)
			} catch (err) {
				console.warn('Could not load language preference', err)
				if (isActive) {
					setHasStorageError(true)
				}
			}
			if (isActive) {
				const device = getLocales()[0]?.languageCode
				setCurrentLocale(resolveLocale(saved, device))
				setIsReady(true)
			}
		}
		void load()
		return () => {
			isActive = false
		}
	}, [])

	const direction = getDirection(locale)

	useEffect(() => {
		if (Platform.OS === 'web' && typeof document !== 'undefined') {
			document.documentElement.lang = locale
			document.documentElement.dir = direction
		}
	}, [locale, direction])

	const setLocale = useCallback((next: Locale) => {
		setCurrentLocale(next)
		writes.current = writes.current
			.then(() => AsyncStorage.setItem(LOCALE_KEY, next))
			.then(() => setHasStorageError(false))
			.catch((err: unknown) => {
				console.warn('Could not save language preference', err)
				setHasStorageError(true)
			})
	}, [])

	const value = useMemo<I18nContextValue>(() => ({
		locale,
		direction,
		isRtl: direction === 'rtl',
		isReady,
		hasStorageError,
		setLocale,
		t: (key) => translations[locale][key],
	}), [locale, direction, isReady, hasStorageError, setLocale])

	return (
		<I18nContext.Provider value={value}>{children}</I18nContext.Provider>
	)
}

/** Returns the current language context. */
export function useI18n (): I18nContextValue {
	const context = useContext(I18nContext)
	if (!context) {
		throw new Error('useI18n must be used within I18nProvider')
	}
	return context
}
