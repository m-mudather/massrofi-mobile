export class FieldError extends Error {
	constructor (public readonly field: string, message: string) {
		super(message)
	}
}

export function fieldMessages (err: unknown, keys: string[]): Record<string, string> {
	if (err instanceof FieldError) return keys.includes(err.field) ? { [err.field]: err.message } : {}
	const fields = (err as { body?: { details?: { fieldErrors?: Record<string, unknown> } } })?.body?.details?.fieldErrors
	const result: Record<string, string> = {}
	for (const key of keys) {
		const messages = fields?.[key]
		if (!Array.isArray(messages)) continue
		const message = messages.find(m => typeof m === 'string' && m.trim())
		if (message) result[key] = message
	}
	return result
}

// Issue a distinct request for each submission, in visual order rather than API order.
export function firstInvalid (order: string[], messages: Record<string, string>) {
	const key = order.find(key => messages[key])
	return key ? { key } : undefined
}
