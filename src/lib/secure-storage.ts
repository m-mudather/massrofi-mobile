import * as SecureStore from 'expo-secure-store'

const OPTIONS: SecureStore.SecureStoreOptions = {
	keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
}

/** Reads a credential from the operating system's secure storage. */
export function secureGet (key: string): Promise<string | null> {
	return SecureStore.getItemAsync(key, OPTIONS)
}

/** Saves a credential to the operating system's secure storage. */
export function secureSet (key: string, value: string): Promise<void> {
	return SecureStore.setItemAsync(key, value, OPTIONS)
}

/** Removes a credential from secure storage. */
export function secureDelete (key: string): Promise<void> {
	return SecureStore.deleteItemAsync(key, OPTIONS)
}
