import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import type { SqlDatabase, SqlValue } from '../../src/sync/types'
import { migrateLocalDatabase, SyncStore } from '../../src/sync/store'

/** Opens a Node SQLite database through the mobile storage interface. */
export function openDatabase (path = ':memory:'): SqlDatabase {
	const db = new DatabaseSync(path)
	return {
		async exec (sql) {
			db.exec(sql)
		},
		async run (sql, params: SqlValue[] = []) {
			db.prepare(sql).run(...params)
		},
		async all<T> (sql: string, params: SqlValue[] = []) {
			return db.prepare(sql).all(...params) as T[]
		},
		async close () {
			db.close()
		},
	}
}

/** Creates a migrated store for tests. */
export async function openStore (path = ':memory:', userId = 'user-1') {
	const db = openDatabase(path)
	await migrateLocalDatabase(db)
	return new SyncStore(db, userId, randomUUID)
}
