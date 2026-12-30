#!/usr/bin/env node
/**
 * Checks Masareefi API contracts and, unless --offline is passed, the
 * configured server's public health endpoint. This script is read-only.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = new Set(process.argv.slice(2))
const isOffline = args.has('--offline')
const isStrict = args.has('--strict')

function readJson (path) {
	return JSON.parse(readFileSync(path, 'utf8'))
}

function normalize (path) {
	return path
		.split('?')[0]
		.replace(/\$\{[^}]+\}/g, ':param')
		.replace(/:[A-Za-z][A-Za-z0-9]*/g, ':param')
		.replace(/\/+$/, '')
}

function walk (dir) {
	if (!existsSync(dir)) {
		return []
	}
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name)
		return entry.isDirectory() ? walk(path) : [path]
	})
}

let failures = 0
function fail (message) {
	failures++
	console.error(`FAIL ${message}`)
}

const apiRoot = resolve(root, '../api/src')
if (existsSync(apiRoot)) {
	const routes = new Set()
	const paths = new Set()
	const mounts = {
		'auth.routes.ts': '/auth',
		'api.routes.ts': '/api',
		'billing.routes.ts': '/billing',
		'cron.routes.ts': '/internal/cron',
	}

	// Include additional route modules mounted by the API application.
	const appFile = join(apiRoot, 'app.ts')
	const app = existsSync(appFile) ? readFileSync(appFile, 'utf8') : ''
	const imports = new Map()
	for (const match of app.matchAll(
		/import\s+(.+?)\s+from\s+['"]\.\/routes\/([^'"]+)['"]/gs,
	)) {
		for (const name of match[1].match(/[A-Za-z_$][\w$]*/g) || []) {
			imports.set(name, `${match[2].replace(/\.ts$/, '')}.ts`)
		}
	}
	for (const match of app.matchAll(
		/app\.use\(\s*['"]([^'"]+)['"]\s*,([^)]*)\)/g,
	)) {
		for (const name of match[2].match(/[A-Za-z_$][\w$]*/g) || []) {
			const file = imports.get(name)
			if (file && !mounts[file]) {
				mounts[file] = match[1]
			}
		}
	}

	for (const file of walk(apiRoot)) {
		if (!file.endsWith('.ts') || file.endsWith('.test.ts')) {
			continue
		}
		const relative = file.slice(apiRoot.length + 1)
		const source = readFileSync(file, 'utf8')
		let prefix
		if (relative.startsWith('routes/')) {
			prefix = mounts[relative.slice('routes/'.length)]
		}
		const pattern =
			/\b(\w*[rR]outer|app)\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]/g
		for (const match of source.matchAll(pattern)) {
			const [, receiver, method, path] = match
			let full
			if (receiver === 'app') {
				full = path
			} else if (prefix !== undefined) {
				full = prefix + path
			} else {
				continue
			}
			const normalized = normalize(full)
			routes.add(`${method.toUpperCase()} ${normalized}`)
			paths.add(normalized)
		}
	}

	const matrixFile = join(root, 'docs/feature-matrix.md')
	if (existsSync(matrixFile)) {
		const matrix = readFileSync(matrixFile, 'utf8')
		const included = matrix.split('## Excluded pages')[0]
		for (const line of included.split('\n')) {
			if (!line.startsWith('| F')) {
				continue
			}
			const cells = line.split(/(?<!\\)\|/)
			const id = cells[1].trim()
			const api = cells[5] || ''
			for (const match of api.matchAll(/`([^`]+)`/g)) {
				const code = match[1]
				const parsed = code.match(
					/^((?:GET|POST|PUT|PATCH|DELETE)(?:\s*,\s*(?:GET|POST|PUT|PATCH|DELETE))*)\s+(\/\S+)/,
				)
				if (!parsed) {
					continue
				}
				for (const method of parsed[1].split(/\s*,\s*/)) {
					const key = `${method} ${normalize(parsed[2])}`
					if (!routes.has(key)) {
						const isPlanned =
							code.includes('/api/sync/') ||
							code.includes('/auth/mobile/')
						if (isPlanned && !isStrict) {
							console.warn(`PENDING ${id}: ${key}`)
						} else {
							fail(`${id}: route not found in local API: ${key}`)
						}
					}
				}
			}
		}
	}

	for (const file of walk(join(root, 'src'))) {
		if (!/\.(ts|tsx)$/.test(file)) {
			continue
		}
		const source = readFileSync(file, 'utf8')
		for (const match of source.matchAll(
			/['"`](\/(?:api|auth|billing)\/[^'"`\s]*)['"`]/g,
		)) {
			const path = normalize(match[1])
			if (!paths.has(path)) {
				fail(`${file.slice(root.length + 1)}: unknown API path ${path}`)
			}
		}
	}
	console.log(`Checked ${routes.size} local API routes.`)
} else {
	console.warn('Local API source is unavailable; skipped contract check.')
}

if (!isOffline) {
	const eas = readJson(join(root, 'eas.json'))
	const profile = args.has('--production') ? 'production' : 'preview'
	const base = (
		process.env.EXPO_PUBLIC_API_URL ||
		eas.build[profile].env.EXPO_PUBLIC_API_URL
	).replace(/\/+$/, '')
	try {
		const url = `${base}/health`
		const response = await fetch(url, {
			signal: AbortSignal.timeout(15000),
			headers: { 'X-Masareefi-Client': 'mobile' },
		})
		const body = await response.json()
		if (!response.ok || body.ok !== true) {
			fail(`${url} returned HTTP ${response.status} or an invalid response`)
		} else {
			console.log(`OK ${url}`)
		}
	} catch (err) {
		fail(`Could not reach ${base}: ${err.message}`)
	}
}

if (failures > 0) {
	process.exitCode = 1
} else {
	console.log('API check completed.')
}
