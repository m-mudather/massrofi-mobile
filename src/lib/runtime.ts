import { isRunningInExpoGo } from 'expo'

/** Detect the host module directly. appOwnership can be null in Expo Go. */
export function isExpoGo (): boolean {
	return isRunningInExpoGo()
}
