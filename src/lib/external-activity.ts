let activeUntil = 0
let depth = 0

/** Marks a system picker or sharing flow initiated by the app. */
export async function withExternalActivity<T> (action: () => Promise<T>): Promise<T> {
	depth += 1
	try {
		return await action()
	} finally {
		depth -= 1
		activeUntil = Date.now() + 1000
	}
}

/** Returns whether the app itself opened a temporary system activity. */
export function isExternalActivity (): boolean {
	return depth > 0 || Date.now() < activeUntil
}
