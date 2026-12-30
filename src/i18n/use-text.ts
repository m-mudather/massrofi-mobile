import { useCallback } from 'react'
import { useI18n } from './i18n-context'

/** Returns a translator for paired English and Arabic interface text. */
export function useText () {
	const { locale } = useI18n()
	return useCallback(
		(en: string, ar: string) => (locale === 'ar' ? ar : en),
		[locale],
	)
}
