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
import { useColorScheme } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import {
	darkColors,
	lightColors,
	paperThemes,
	type AppColors,
} from './theme'
import type { MD3Theme } from 'react-native-paper'

export type ThemePreference = 'light' | 'dark' | 'system'

const THEME_KEY = 'masareefi.theme'

interface ThemeContextValue {
	colors: AppColors
	isDark: boolean
	isReady: boolean
	hasStorageError: boolean
	paperTheme: MD3Theme
	preference: ThemePreference
	setPreference: (preference: ThemePreference) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

interface ThemeProviderProps {
	children: ReactNode
}

/** Provides persisted light, dark, and system appearance preferences. */
export function ThemeProvider ({ children }: ThemeProviderProps) {
	const system = useColorScheme()
	const [preference, setCurrent] = useState<ThemePreference>('system')
	const [isReady, setIsReady] = useState(false)
	const [hasStorageError, setHasStorageError] = useState(false)
	const writes = useRef<Promise<void>>(Promise.resolve())

	useEffect(() => {
		let isActive = true
		AsyncStorage.getItem(THEME_KEY)
			.then((saved) => {
				if (
					isActive &&
					(saved === 'light' || saved === 'dark' || saved === 'system')
				) {
					setCurrent(saved)
				}
			})
			.catch((err: unknown) => {
				console.warn('Could not load theme preference', err)
				if (isActive) {
					setHasStorageError(true)
				}
			})
			.finally(() => {
				if (isActive) {
					setIsReady(true)
				}
			})
		return () => {
			isActive = false
		}
	}, [])

	const setPreference = useCallback((next: ThemePreference) => {
		setCurrent(next)
		writes.current = writes.current
			.then(() => AsyncStorage.setItem(THEME_KEY, next))
			.then(() => setHasStorageError(false))
			.catch((err: unknown) => {
				console.warn('Could not save theme preference', err)
				setHasStorageError(true)
			})
	}, [])

	const isDark = preference === 'dark' ||
		(preference === 'system' && system === 'dark')

	const value = useMemo(() => ({
		colors: isDark ? darkColors : lightColors,
		isDark,
		isReady,
		hasStorageError,
		paperTheme: isDark ? paperThemes.dark : paperThemes.light,
		preference,
		setPreference,
	}), [isDark, isReady, hasStorageError, preference, setPreference])

	return (
		<ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
	)
}

/** Returns the current appearance context. */
export function useAppTheme (): ThemeContextValue {
	const context = useContext(ThemeContext)
	if (!context) {
		throw new Error('useAppTheme must be used within ThemeProvider')
	}
	return context
}
