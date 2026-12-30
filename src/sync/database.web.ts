// Browser-only storage for local interface verification.
// Android and iOS use the SQLCipher database in database.ts.
import * as Crypto from 'expo-crypto'
import { env } from '../lib/env'
import { migrateLocalDatabase, SyncStore } from './store'
import type { SqlDatabase, SqlValue } from './types'

interface Row {
	[key: string]: SqlValue
}

interface Snapshot {
	version: number
	sequence: number
	records: Row[]
	incoming: Row[]
	outbox: Row[]
	meta: Row[]
}

function empty (): Snapshot {
	return {
		version: 0,
		sequence: 0,
		records: [],
		incoming: [],
		outbox: [],
		meta: [],
	}
}

function clone<T> (value: T): T {
	return JSON.parse(JSON.stringify(value)) as T
}

async function identity (userId: string): Promise<string> {
	const hash = await Crypto.digestStringAsync(
		Crypto.CryptoDigestAlgorithm.SHA256,
		`${env.apiUrl}:${userId}`,
	)
	return `masareefi-${hash.slice(0, 32)}`
}

function open (name: string): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(name, 1)
		request.onupgradeneeded = () => {
			request.result.createObjectStore('snapshot')
		}
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
}

function load (db: IDBDatabase): Promise<Snapshot> {
	return new Promise((resolve, reject) => {
		const request = db.transaction('snapshot', 'readonly')
			.objectStore('snapshot').get('data')
		request.onsuccess = () => resolve(request.result || empty())
		request.onerror = () => reject(request.error)
	})
}

function save (db: IDBDatabase, state: Snapshot): Promise<void> {
	return new Promise((resolve, reject) => {
		const transaction = db.transaction('snapshot', 'readwrite')
		transaction.objectStore('snapshot').put(clone(state), 'data')
		transaction.oncomplete = () => resolve()
		transaction.onabort = () => reject(transaction.error)
		transaction.onerror = () => reject(transaction.error)
	})
}

function apply (state: Snapshot, sql: string, p: SqlValue[]): Row[] {
	const query = sql.trim().replace(/\s+/g, ' ')
	switch (query) {
		case 'PRAGMA user_version':
			return [{ user_version: state.version }]
		case 'PRAGMA user_version = 1':
			state.version = 1
			return []
		case 'PRAGMA user_version = 2':
			state.version = 2
			return []
		case 'SELECT value FROM meta WHERE key = ?':
			return state.meta.filter((r) => r.key === p[0])
		case 'DELETE FROM meta WHERE key = ?':
			state.meta = state.meta.filter((r) => r.key !== p[0])
			return []
		case 'INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)':
			state.meta = state.meta.filter((r) => r.key !== p[0])
			state.meta.push({ key: p[0], value: p[1] })
			return []
		case 'SELECT seq, payload FROM outbox ORDER BY seq ASC':
			return [...state.outbox].sort(
				(a, b) => Number(a.seq) - Number(b.seq),
			)
		case 'UPDATE outbox SET payload = ? WHERE seq = ?':
			for (const row of state.outbox) {
				if (row.seq === p[1]) row.payload = p[0]
			}
			return []
		case 'INSERT INTO outbox (mutation_id, payload) VALUES (?, ?)':
			state.sequence += 1
			state.outbox.push({
				seq: state.sequence,
				mutation_id: p[0],
				payload: p[1],
			})
			return []
		case 'INSERT INTO outbox (seq, mutation_id, payload) VALUES (?, ?, ?)':
			state.outbox.push({
				seq: p[0],
				mutation_id: p[1],
				payload: p[2],
			})
			state.sequence = Math.max(state.sequence, Number(p[0]))
			return []
		case 'SELECT entity, id, version, data FROM records':
			return state.records
		case 'DELETE FROM outbox WHERE seq = ?':
			state.outbox = state.outbox.filter((r) => r.seq !== p[0])
			return []
		case 'UPDATE outbox SET mutation_id = ?, payload = ? WHERE seq = ?':
			for (const row of state.outbox) {
				if (row.seq === p[2]) {
					row.mutation_id = p[0]
					row.payload = p[1]
				}
			}
			return []
		case 'DELETE FROM incoming':
			state.incoming = []
			return []
		case 'INSERT OR REPLACE INTO incoming (entity, id, version, deleted, data) VALUES (?, ?, ?, ?, ?)':
			state.incoming = state.incoming.filter(
				(r) => !(r.entity === p[0] && r.id === p[1]),
			)
			state.incoming.push({
				entity: p[0],
				id: p[1],
				version: p[2],
				deleted: p[3],
				data: p[4],
			})
			return []
		case 'DELETE FROM records':
			state.records = []
			return []
		case 'SELECT entity, id, version, deleted, data FROM incoming':
			return state.incoming
		case 'DELETE FROM records WHERE entity = ? AND id = ?':
			state.records = state.records.filter(
				(r) => !(r.entity === p[0] && r.id === p[1]),
			)
			return []
		case 'INSERT OR REPLACE INTO records (entity, id, version, data) VALUES (?, ?, ?, ?)':
			state.records = state.records.filter(
				(r) => !(r.entity === p[0] && r.id === p[1]),
			)
			state.records.push({
				entity: p[0],
				id: p[1],
				version: p[2],
				data: p[3],
			})
			return []
		default:
			if (query.startsWith('CREATE TABLE IF NOT EXISTS ')) return []
			throw new Error(`Unsupported browser database query: ${query}`)
	}
}

/** Opens persistent browser storage used only to verify the interface. */
export async function openUserStore (userId: string): Promise<SyncStore> {
	const db = await open(await identity(userId))
	let committed = await load(db)
	let working: Snapshot | null = null

	const adapter: SqlDatabase = {
		async exec (sql) {
			const query = sql.trim()
			if (query === 'BEGIN IMMEDIATE') {
				committed = await load(db)
				working = clone(committed)
				return
			}
			if (query === 'COMMIT') {
				if (!working) throw new Error('No active transaction')
				await save(db, working)
				committed = working
				working = null
				return
			}
			if (query === 'ROLLBACK') {
				working = null
				return
			}
			for (const statement of query.split(';')) {
				if (statement.trim()) apply(working || committed, statement, [])
			}
		},
		async run (sql, params = []) {
			if (!working) throw new Error('No active transaction')
			apply(working, sql, params)
		},
		async all<T> (sql: string, params: SqlValue[] = []) {
			return clone(apply(working || committed, sql, params)) as T[]
		},
		async close () {
			db.close()
		},
	}
	try {
		await migrateLocalDatabase(adapter)
		return new SyncStore(adapter, userId, Crypto.randomUUID)
	} catch (err) {
		db.close()
		throw err
	}
}

/** Deletes browser verification data for one account. */
export async function deleteUserStore (userId: string): Promise<void> {
	const name = await identity(userId)
	await new Promise<void>((resolve, reject) => {
		const request = indexedDB.deleteDatabase(name)
		request.onsuccess = () => resolve()
		request.onerror = () => reject(request.error)
		request.onblocked = () => resolve()
	})
}
