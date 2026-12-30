/** Adds Google OAuth redirect schemes when Masareefi client IDs are configured. */
module.exports = ({ config }) => {
	const clients = [
		process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
		process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
	].filter(Boolean)
	const redirects = clients.map((client) => {
		if (!/^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/.test(client)) {
			throw new Error('Invalid Google OAuth client ID')
		}
		return client.split('.').reverse().join('.')
	})
	return {
		...config,
		scheme: redirects.length
			? [...new Set(['masareefi', 'com.namilab.masareefi', ...redirects])]
			: config.scheme,
	}
}
