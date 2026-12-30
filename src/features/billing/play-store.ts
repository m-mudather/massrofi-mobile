import type {
	fetchProducts as FetchProducts,
	finishTransaction as FinishTransaction,
	getAvailablePurchases as GetAvailablePurchases,
	initConnection as InitConnection,
	purchaseErrorListener as PurchaseErrorListener,
	purchaseUpdatedListener as PurchaseUpdatedListener,
	requestPurchase as RequestPurchase,
} from 'expo-iap'
import { isExpoGo } from '../../lib/runtime'

interface PlayStore {
	initConnection: typeof InitConnection
	fetchProducts: typeof FetchProducts
	requestPurchase: typeof RequestPurchase
	getAvailablePurchases: typeof GetAvailablePurchases
	finishTransaction: typeof FinishTransaction
	purchaseUpdatedListener: typeof PurchaseUpdatedListener
	purchaseErrorListener: typeof PurchaseErrorListener
}

// Expo Go does not include the Play Billing native module.
const unavailable = async (..._args: any[]): Promise<any> => {
	throw new Error('Google Play Billing is available on Android')
}
const noop = (..._args: any[]) => ({ remove: () => undefined })

const play: PlayStore = isExpoGo()
	? {
		initConnection: unavailable,
		fetchProducts: unavailable,
		requestPurchase: unavailable,
		getAvailablePurchases: unavailable,
		finishTransaction: unavailable,
		purchaseUpdatedListener: noop,
		purchaseErrorListener: noop,
	}
	: require('expo-iap')

export const initConnection = play.initConnection
export const fetchProducts = play.fetchProducts
export const requestPurchase = play.requestPurchase
export const getAvailablePurchases = play.getAvailablePurchases
export const finishTransaction = play.finishTransaction
export const purchaseUpdatedListener = play.purchaseUpdatedListener
export const purchaseErrorListener = play.purchaseErrorListener
