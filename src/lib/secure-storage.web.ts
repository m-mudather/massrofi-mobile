// Browser builds are used only for local interface verification.
// Development sessions survive reloads within the same tab.
// Other browser builds keep credentials in memory only.
const values = new Map<string, string>()

function useTabStorage (): boolean {
	return typeof __DEV__ !== 'undefined' && __DEV__ &&
		typeof sessionStorage !== 'undefined'
}

/** Reads a browser verification credential. */
export async function secureGet (key: string): Promise<string | null> {
	if (useTabStorage()) return sessionStorage.getItem(key)
	return values.get(key) ?? null
}

/** Saves a browser verification credential. */
export async function secureSet (key: string, value: string): Promise<void> {
	if (useTabStorage()) sessionStorage.setItem(key, value)
	else values.set(key, value)
}

/** Removes a browser verification credential. */
export async function secureDelete (key: string): Promise<void> {
	if (useTabStorage()) sessionStorage.removeItem(key)
	values.delete(key)
}
