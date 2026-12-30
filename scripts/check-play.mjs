#!/usr/bin/env node
/**
 * Read-only validation of Masareefi's Android and Google Play configuration.
 * --public checks the public Play listing without registering anything.
 * --release additionally reports outstanding release requirements.
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = new Set(process.argv.slice(2))
const readJson = (file) => JSON.parse(readFileSync(resolve(root, file), 'utf8'))
const app = readJson('app.json').expo
const eas = readJson('eas.json')
const pkg = readJson('package.json')
let failures = 0

function check (condition, message) {
	if (condition) {
		console.log(`OK ${message}`)
	} else {
		failures++
		console.error(`FAIL ${message}`)
	}
}

const packageId = 'com.namilab.masareefi'
check(app.name === 'مصاريفي – Masareefi', 'application name')
check(app.slug === 'masareefi' && app.owner === 'nami-lab', 'EAS project owner')
check(app.scheme === 'masareefi', 'deep-link scheme')
check(app.android?.package === packageId, `Android package ${packageId}`)
check(app.ios?.bundleIdentifier === packageId, 'iOS bundle identifier')
check(
	/^\d+\.\d+\.\d+$/.test(app.version || '') && app.version === pkg.version,
	'version matches package.json',
)
check(
	Number.isInteger(app.android?.versionCode) &&
		app.android.versionCode > 0 &&
		app.android.versionCode <= 2100000000,
	'Android versionCode',
)
check(Boolean(app.extra?.eas?.projectId), 'EAS project ID')

const plugins = app.plugins || []
const findPlugin = (name) => plugins.find(
	(plugin) => (Array.isArray(plugin) ? plugin[0] : plugin) === name,
)
check(
	findPlugin('expo-sqlite')?.[1]?.useSQLCipher === true,
	'SQLCipher enabled',
)
check(Boolean(findPlugin('expo-iap')), 'Google Play Billing plugin')
check(
	app.android?.permissions?.includes('com.android.vending.BILLING'),
	'Google Play Billing permission',
)
const localization = findPlugin('expo-localization')?.[1]
check(
	localization?.supportsRTL === true &&
		localization?.forcesRTL === false &&
		['ar', 'en'].every((locale) => existsSync(
			resolve(root, app.locales?.[locale] || 'missing'),
		)),
	'Arabic and English configuration',
)

function pngInfo (file) {
	const path = resolve(root, file || 'missing')
	if (!existsSync(path)) {
		return null
	}
	const data = readFileSync(path)
	if (
		data.length < 26 ||
		data.subarray(1, 4).toString() !== 'PNG'
	) {
		return null
	}
	return {
		width: data.readUInt32BE(16),
		height: data.readUInt32BE(20),
		colorType: data[25],
	}
}

const assets = [
	app.icon,
	app.android?.adaptiveIcon?.foregroundImage,
	app.android?.adaptiveIcon?.monochromeImage,
	findPlugin('expo-splash-screen')?.[1]?.image,
	findPlugin('expo-notifications')?.[1]?.icon,
]
for (const asset of assets) {
	const info = pngInfo(asset)
	check(Boolean(info), `PNG asset ${asset}`)
}
const icon = pngInfo(app.icon)
check(
	icon?.width === 1024 && icon?.height === 1024 && icon?.colorType === 2,
	'1024 × 1024 opaque application icon',
)

for (const name of ['development', 'preview', 'production']) {
	const profile = eas.build?.[name]
	const isProduction = name === 'production'
	const expectedApi = isProduction
		? 'https://api.massrofi.nami-lab.com'
		: 'https://staging-api.massrofi.nami-lab.com'
	const expectedWeb = isProduction
		? 'https://massrofi.nami-lab.com'
		: 'https://staging.massrofi.nami-lab.com'
	check(
		profile?.env?.EXPO_PUBLIC_API_URL === expectedApi &&
			profile?.env?.EXPO_PUBLIC_WEB_URL === expectedWeb,
		`${name} environment URLs`,
	)
	check(
		profile?.android?.buildType === (isProduction ? 'app-bundle' : 'apk'),
		`${name} Android build type`,
	)
}

if (args.has('--public')) {
	try {
		const url =
			`https://play.google.com/store/apps/details?id=${packageId}&hl=en`
		const response = await fetch(url, {
			signal: AbortSignal.timeout(15000),
			redirect: 'follow',
		})
		if (response.status === 404) {
			console.log('No public Google Play listing found (HTTP 404).')
		} else if (response.ok) {
			console.warn('A public Google Play listing exists for this package.')
			failures++
		} else {
			console.warn(`Play lookup inconclusive: HTTP ${response.status}.`)
			failures++
		}
	} catch (err) {
		check(false, `Public Play lookup failed: ${err.message}`)
	}
}

if (args.has('--release')) {
	check(existsSync(resolve(root, 'docs/release.md')), 'release documentation')
	check(
		existsSync(resolve(root, 'google-services.json')),
		'Masareefi Android push notification configuration',
	)
	console.log(
		'Confirm signing credentials, store listing, privacy declarations, ' +
		'and device tests in docs/release.md before release.',
	)
}

console.log(
	'Package availability and ownership can only be confirmed in Google Play ' +
	'Console. This check does not register, submit, or publish an application.',
)
if (failures > 0) {
	process.exitCode = 1
}
