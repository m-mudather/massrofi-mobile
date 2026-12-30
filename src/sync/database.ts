import * as SQLite from 'expo-sqlite'
import * as Crypto from 'expo-crypto'
import { secureDelete, secureGet, secureSet } from '../lib/secure-storage'
import { env } from '../lib/env'
import { isExpoGo } from '../lib/runtime'
import { migrateLocalDatabase, SyncStore } from './store'
import type { SqlDatabase, SqlValue } from './types'

async function identity (userId: string): Promise<string> {
	const hash = await Crypto.digestStringAsync(
		Crypto.CryptoDigestAlgorithm.SHA256,
		`${env.apiUrl}:${userId}`,
	)
	return hash.slice(0, 32)
}

function databaseName (id: string): string {
	return isExpoGo()
		? `masareefi-${id}-go.db`
		: `masareefi-${id}.db`
}

/** Opens the local database belonging to one user and server environment. */
export async function openUserStore (userId: string): Promise<SyncStore> {
	const id = await identity(userId)
	const db = await SQLite.openDatabaseAsync(
		databaseName(id),
		{ useNewConnection: true },
	)
	try {
		if (!isExpoGo()) {
			const keyName = `masareefi.db.${id}`
			let key = await secureGet(keyName)
			if (!key) {
				const bytes = await Crypto.getRandomBytesAsync(32)
				key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
					.join('')
				await secureSet(keyName, key)
			}
			if (!/^[a-f0-9]{64}$/.test(key)) {
				throw new Error('Invalid local database key')
			}
			await db.execAsync(`PRAGMA key = "x'${key}'";`)
			const cipher = await db.getFirstAsync<Record<string, string>>(
				'PRAGMA cipher_version',
			)
			if (!cipher || !Object.values(cipher)[0]) {
				throw new Error('Encrypted database support is unavailable')
			}
			await db.getFirstAsync('SELECT count(*) FROM sqlite_master')
		}
		await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;')
		const adapter: SqlDatabase = {
			exec: (sql) => db.execAsync(sql),
			async run (sql, params: SqlValue[] = []) {
				await db.runAsync(sql, params)
			},
			all: <T,>(sql: string, params: SqlValue[] = []) =>
				db.getAllAsync<T>(sql, params),
			close: () => db.closeAsync(),
		}
		await migrateLocalDatabase(adapter)
		return new SyncStore(adapter, userId, Crypto.randomUUID)
	} catch (err) {
		await db.closeAsync().catch(() => undefined)
		throw err
	}
}

/** Deletes a closed account database and its encryption key. */
export async function deleteUserStore (userId: string): Promise<void> {
	const id = await identity(userId)
	await secureDelete(`masareefi.db.${id}`)
	for (const name of [`masareefi-${id}.db`, `masareefi-${id}-go.db`]) {
		try {
			await SQLite.deleteDatabaseAsync(name)
		} catch (err) {
			// The encryption key is already gone, so any remaining file is
			// unreadable.
			if (!(err instanceof Error)) throw err
		}
	}
}
