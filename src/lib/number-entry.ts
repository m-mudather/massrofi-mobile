import { currencyDigits, normalizeNumber } from './money'

export function numberEntry (kind: 'money' | 'number' | 'date', currency: string, integer = false) {
	const decimal = kind === 'money' ? currencyDigits(currency) > 0 : kind === 'number' && !integer
	return decimal
		? { inputMode: 'decimal', keyboardType: 'decimal-pad' } as const
		: { inputMode: 'numeric', keyboardType: 'number-pad' } as const
}

export function dateEntry (text: string) {
	const value = normalizeNumber(text)
	if (!/^[\d-]*$/.test(value)) return text
	const digits = value.replace(/-/g, '')
	if (digits.length > 8) return value
	return [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6)].filter(Boolean).join('-')
}
