import Constants from 'expo-constants'

/** True when the JavaScript bundle is running inside the Expo Go app. */
export function isExpoGo (): boolean {
	return Constants.appOwnership === 'expo'
}
