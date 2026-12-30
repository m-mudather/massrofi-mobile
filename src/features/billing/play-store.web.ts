// Browser verification does not load the native billing module.
const unavailable = async (..._args: any[]): Promise<any> => {
	throw new Error('Google Play Billing is available on Android')
}
const noop = (..._args: any[]) => ({ remove: () => undefined })

export const initConnection = unavailable
export const fetchProducts = unavailable
export const requestPurchase = unavailable
export const getAvailablePurchases = unavailable
export const finishTransaction = unavailable
export const purchaseUpdatedListener = noop
export const purchaseErrorListener = noop
