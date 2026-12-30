import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const api = resolve(mobile, '../api')
const database = process.env.TEST_DATABASE_URL ||
	'postgresql://masareefi:devpassword@localhost:5433/masareefi'
const host = new URL(database).hostname
if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) {
	throw new Error('Integration tests require a local PostgreSQL database')
}

const result = spawnSync(
	process.execPath,
	[
		'--no-warnings',
		'--import',
		resolve(api, 'node_modules/tsx/dist/loader.mjs'),
		'--test',
		resolve(mobile, 'tests/integration/api-sync.ts'),
	],
	{
		cwd: api,
		stdio: 'inherit',
		env: {
			...process.env,
			TEST_DATABASE_URL: database,
			DATABASE_URL: database,
			PATH: `${resolve(api, 'node_modules/.bin')}:${process.env.PATH}`,
		},
	},
)
if (result.error) throw result.error
process.exit(result.status ?? 1)
