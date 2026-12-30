import { fetch as expoFetch } from 'expo/fetch'
import { api, ApiError, getSession } from '../../api/client'
import { env } from '../../lib/env'

export interface ChatTurn {
	role: 'user' | 'assistant'
	content: string
}

export type ChatEvent =
	| { type: 'text'; text: string }
	| { type: 'tool'; name: string }
	| { type: 'done' }
	| { type: 'error'; message: string }

export interface ChatRequest {
	messages: ChatTurn[]
	accountId?: string
	currency?: string
	locale: 'ar' | 'en'
}

/** Incrementally parses server-sent events across arbitrary text chunks. */
export function createSseParser (onData: (data: string) => void) {
	let buffer = ''
	let data: string[] = []

	const line = (value: string) => {
		if (value === '') {
			if (data.length) {
				const payload = data.join('\n')
				data = []
				onData(payload)
			}
			return
		}
		if (value.startsWith(':')) return
		const colon = value.indexOf(':')
		const field = colon === -1 ? value : value.slice(0, colon)
		if (field !== 'data') return
		let content = colon === -1 ? '' : value.slice(colon + 1)
		if (content.startsWith(' ')) content = content.slice(1)
		data.push(content)
	}

	const process = (isFinal: boolean) => {
		let start = 0
		for (let i = 0; i < buffer.length; i++) {
			const char = buffer[i]
			if (char !== '\n' && char !== '\r') continue
			if (char === '\r' && i === buffer.length - 1 && !isFinal) break
			line(buffer.slice(start, i))
			if (char === '\r' && buffer[i + 1] === '\n') i += 1
			start = i + 1
		}
		buffer = buffer.slice(start)
	}

	return {
		push (chunk: string) {
			buffer += chunk
			process(false)
		},
		end () {
			process(true)
			if (buffer) {
				line(buffer)
				buffer = ''
			}
			if (data.length) line('')
		},
	}
}

/** Decodes UTF-8 while preserving characters split between network chunks. */
export function createUtf8Decoder () {
	let pending: number[] = []
	return {
		decode (bytes: Uint8Array, isFinal = false): string {
			const input = new Uint8Array(pending.length + bytes.length)
			input.set(pending)
			input.set(bytes, pending.length)
			pending = []
			let output = ''
			let i = 0
			while (i < input.length) {
				const first = input[i]
				let length = 1
				let code = first
				if (first >= 0xc2 && first <= 0xdf) {
					length = 2
					code = first & 0x1f
				} else if (first >= 0xe0 && first <= 0xef) {
					length = 3
					code = first & 0x0f
				} else if (first >= 0xf0 && first <= 0xf4) {
					length = 4
					code = first & 0x07
				} else if (first >= 0x80) {
					output += '\uFFFD'
					i += 1
					continue
				}
				if (i + length > input.length && !isFinal) {
					pending = Array.from(input.slice(i))
					break
				}
				let isValid = i + length <= input.length
				for (let j = 1; j < length && isValid; j++) {
					const next = input[i + j]
					if ((next & 0xc0) !== 0x80) isValid = false
					else code = (code << 6) | (next & 0x3f)
				}
				if (!isValid) {
					output += '\uFFFD'
					i += 1
					continue
				}
				output += String.fromCodePoint(code)
				i += length
			}
			return output
		},
	}
}

function abortError (): Error {
	const error = new Error('Aborted')
	error.name = 'AbortError'
	return error
}

/** Rejects when the supplied signal is aborted, without waiting for another operation. */
function abortable<T> (promise: Promise<T>, signal: AbortSignal): Promise<T> {
	if (signal.aborted) return Promise.reject(abortError())
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => {
			signal.removeEventListener('abort', onAbort)
			reject(abortError())
		}
		signal.addEventListener('abort', onAbort)
		promise.then(
			(value) => {
				signal.removeEventListener('abort', onAbort)
				resolve(value)
			},
			(err: unknown) => {
				signal.removeEventListener('abort', onAbort)
				reject(err)
			},
		)
	})
}

/** Streams an authenticated assistant response and refreshes an expired token once. */
export async function streamChat (
	request: ChatRequest,
	userId: string,
	signal: AbortSignal,
	onEvent: (event: ChatEvent) => void,
): Promise<void> {
	const check = () => {
		if (signal.aborted) throw abortError()
		if (getSession()?.user.id !== userId) {
			throw new ApiError('Session changed', 401, 'SESSION_CHANGED')
		}
	}
	const open = async () => {
		check()
		const token = getSession()!.tokens.accessToken
		const response = await abortable(expoFetch(`${env.apiUrl}/api/ai/chat`, {
			method: 'POST',
			credentials: 'omit',
			headers: {
				Accept: 'text/event-stream',
				'Content-Type': 'application/json',
				'X-Masareefi-Client': 'mobile',
				Authorization: `Bearer ${token}`,
			},
			body: JSON.stringify(request),
			signal,
		}), signal)
		check()
		return { response, token }
	}

	let { response, token } = await open()
	if (response.status === 401) {
		check()
		if (getSession()?.tokens.accessToken === token) {
			await abortable(api('/auth/me'), signal)
		}
		check()
		;({ response, token } = await open())
	}
	if (!response.ok) {
		let body: any = null
		try {
			body = await abortable(response.json(), signal)
		} catch (err) {
			if (signal.aborted) throw err
		}
		const message = typeof body?.error === 'string'
			? body.error
			: typeof body?.message === 'string'
				? body.message
				: `Request failed (${response.status})`
		throw new ApiError(message, response.status, body?.code, body)
	}
	if (!response.body) {
		throw new Error('Streaming response is unavailable')
	}
	const contentType = response.headers.get('content-type') || ''
	if (!contentType.toLowerCase().includes('text/event-stream')) {
		throw new Error('Unexpected assistant response')
	}

	let isDone = false
	let streamError: string | null = null
	const parser = createSseParser((payload) => {
		if (signal.aborted || isDone || streamError !== null) return
		if (payload.trim() === '[DONE]') {
			isDone = true
			return
		}
		let event: ChatEvent
		try {
			event = JSON.parse(payload) as ChatEvent
		} catch {
			return
		}
		if (!event || typeof event !== 'object') return
		if (event.type === 'text' && typeof event.text === 'string') {
			onEvent(event)
		} else if (event.type === 'tool' && typeof event.name === 'string') {
			onEvent(event)
		} else if (event.type === 'error') {
			streamError = event.message || 'Assistant error'
		} else if (event.type === 'done') {
			isDone = true
			onEvent(event)
		}
	})
	const reader = response.body.getReader()
	const decoder = createUtf8Decoder()
	try {
		while (!isDone && streamError === null) {
			const { done, value } = await abortable(reader.read(), signal)
			check()
			if (done) {
				parser.push(decoder.decode(new Uint8Array(), true))
				parser.end()
				break
			}
			if (value) parser.push(decoder.decode(value))
		}
		if (streamError !== null) throw new Error(streamError)
		if (!isDone) throw new ApiError('The response was interrupted', 0, 'INTERRUPTED')
	} finally {
		void reader.cancel().catch(() => undefined)
	}
}
