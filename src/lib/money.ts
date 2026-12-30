const THREE_DECIMALS = new Set(['KWD', 'BHD', 'OMR', 'JOD', 'TND'])
const ZERO_DECIMALS = new Set(['JPY', 'KRW'])

/** Returns the number of fractional digits used by a currency. */
export function currencyDigits (currency = 'SAR'): number {
	if (THREE_DECIMALS.has(currency)) return 3
	if (ZERO_DECIMALS.has(currency)) return 0
	return 2
}

/** Converts Arabic and Persian digits and decimal separators to ASCII. */
export function normalizeNumber (value: string): string {
	return value
		.trim()
		.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
		.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
		.replace(/٫/g, '.')
		.replace(/٬/g, '')
}

/** Converts a numeric amount to integer minor units, including legacy floats. */
export function toMinor (value: number | string, currency = 'SAR'): number {
	const digits = currencyDigits(currency)
	const text = typeof value === 'number' ? String(value) : normalizeNumber(value)
	if (!text) throw new Error('Invalid amount')
	const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text)
	if (!match || (!match[2] && !match[3])) throw new Error('Invalid amount')
	if (match[4]) {
		const numeric = Number(text)
		if (!Number.isFinite(numeric)) throw new Error('Invalid amount')
		return toMinor(numeric.toFixed(digits + 3), currency)
	}
	const fraction = match[3] || ''
	const kept = fraction.slice(0, digits).padEnd(digits, '0')
	let minor = Number((match[2] || '0') + kept)
	if (fraction.length > digits && Number(fraction[digits]) >= 5) minor += 1
	if (!Number.isSafeInteger(minor)) throw new Error('Amount is too large')
	return match[1] === '-' && minor !== 0 ? -minor : minor
}

/** Converts integer minor units back to the API's numeric representation. */
export function fromMinor (minor: number, currency = 'SAR'): number {
	return minor / 10 ** currencyDigits(currency)
}

/** Rounds an amount to the precision of its currency. */
export function roundMoney (value: number, currency = 'SAR'): number {
	return fromMinor(toMinor(value || 0, currency), currency)
}

/** Adds amounts using integer minor units. */
export function addMoney (a: number, b: number, currency = 'SAR'): number {
	return fromMinor(
		toMinor(a || 0, currency) + toMinor(b || 0, currency),
		currency,
	)
}

/** Parses user input and rejects precision beyond the currency's minor unit. */
export function parseAmount (
	input: string,
	currency = 'SAR',
	options: { allowZero?: boolean; allowNegative?: boolean } = {},
): number {
	const text = normalizeNumber(input)
	if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) {
		throw new Error('Invalid amount')
	}
	const fraction = text.split('.')[1] || ''
	if (fraction.length > currencyDigits(currency)) {
		throw new Error('Too many decimal places')
	}
	const value = fromMinor(toMinor(text, currency), currency)
	if (value < 0 && !options.allowNegative) throw new Error('Invalid amount')
	if (value === 0 && !options.allowZero) throw new Error('Invalid amount')
	return value
}

/** Formats money inside a bidirectional isolate for mixed Arabic and English text. */
export function formatMoney (
	amount: number,
	currency = 'SAR',
	locale: 'ar' | 'en' = 'ar',
): string {
	const digits = currencyDigits(currency)
	const value = roundMoney(Number(amount) || 0, currency)
	let formatted: string
	try {
		formatted = new Intl.NumberFormat(
			locale === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US',
			{
				style: 'currency',
				currency,
				minimumFractionDigits: digits,
				maximumFractionDigits: digits,
			},
		).format(value)
	} catch {
		formatted = `${value.toFixed(digits)} ${currency}`
	}
	return `\u2068${formatted}\u2069`
}

/** Returns the signed balance effect of a transaction type. */
export function balanceDelta (type: string, amount: number): number {
	switch (type) {
		case 'INCOME':
		case 'DEBT_RECEIVE':
		case 'TRANSFER_IN':
			return amount
		case 'EXPENSE':
		case 'DEBT_PAY':
		case 'TRANSFER_OUT':
			return -amount
		default:
			return 0
	}
}
