import { ENVIRONMENTS } from '../lib/env'

export function storageMode (expoGo: boolean, development: boolean, apiUrl: string) {
	if (!expoGo || !development) return 'encrypted'
	return apiUrl === ENVIRONMENTS.staging.apiUrl ? 'staging' : 'memory'
}

export const missingCipher = 'Encrypted database support is unavailable'

export function storageMessage (message: string, tr: (en: string, ar: string) => string) {
	return message === missingCipher ? tr(
		'Install a Masareefi build with encrypted storage to continue. Do not clear app data.',
		'ثبّت نسخة مصاريفي التي تدعم التخزين المشفّر للمتابعة. لا تمسح بيانات التطبيق.',
	) : message
}
