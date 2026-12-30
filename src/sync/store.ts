import { deriveTransfers, project, RecordMap } from './projection'
import {
	Data,
	Entity,
	Mutation,
	MutationType,
	PullChange,
	PullResponse,
	QueuedMutation,
	recordKey,
	SqlDatabase,
	StoredRecord,
	SyncTransport,
	ViewState,
} from './types'

export const LOCAL_DB_VERSION = 2

/** Upgrades the local database without discarding queued mutations. */
export async function migrateLocalDatabase (db: SqlDatabase): Promise<void> {
	const rows = await db.all<{ user_version: number }>('PRAGMA user_version')
	let version = Number(rows[0]?.user_version || 0)
	if (version > LOCAL_DB_VERSION) {
		throw new Error('Local database was created by a newer app version')
	}
	if (version < 1) {
		await db.exec('BEGIN IMMEDIATE')
		try {
			await db.exec(`
				CREATE TABLE IF NOT EXISTS records (
					entity TEXT NOT NULL,
					id TEXT NOT NULL,
					version INTEGER NOT NULL,
					data TEXT NOT NULL,
					PRIMARY KEY (entity, id)
				);
				CREATE TABLE IF NOT EXISTS outbox (
					seq INTEGER PRIMARY KEY AUTOINCREMENT,
					mutation_id TEXT NOT NULL UNIQUE,
					payload TEXT NOT NULL
				);
				CREATE TABLE IF NOT EXISTS meta (
					key TEXT PRIMARY KEY,
					value TEXT NOT NULL
				);
				PRAGMA user_version = 1;
			`)
			await db.exec('COMMIT')
		} catch (err) {
			await db.exec('ROLLBACK')
			throw err
		}
		version = 1
	}
	if (version < 2) {
		await db.exec('BEGIN IMMEDIATE')
		try {
			await db.exec(`
				CREATE TABLE IF NOT EXISTS incoming (
					entity TEXT NOT NULL,
					id TEXT NOT NULL,
					version INTEGER NOT NULL,
					deleted INTEGER NOT NULL,
					data TEXT,
					PRIMARY KEY (entity, id)
				);
				PRAGMA user_version = 2;
			`)
			await db.exec('COMMIT')
		} catch (err) {
			await db.exec('ROLLBACK')
			throw err
		}
	}
}

interface PullCycle {
	snapshot: boolean
	/** Mutations acknowledged before this pull cycle started. */
	acknowledged: string[]
}

/** Persistent, account-specific offline store and synchronization engine. */
export class SyncStore {
	private lock: Promise<unknown> = Promise.resolve()
	private syncing: Promise<void> | null = null
	private listeners = new Set<() => void>()
	private closed = false

	constructor (
		private db: SqlDatabase,
		public readonly userId: string,
		private createId: () => string,
	) {}

	private exclusive<T> (fn: () => Promise<T>): Promise<T> {
		const next = this.lock.then(async () => {
			if (this.closed) throw new Error('Local database is closed')
			return fn()
		})
		this.lock = next.catch(() => undefined)
		return next
	}

	private transaction<T> (fn: () => Promise<T>): Promise<T> {
		return this.exclusive(async () => {
			await this.db.exec('BEGIN IMMEDIATE')
			try {
				const result = await fn()
				await this.db.exec('COMMIT')
				return result
			} catch (err) {
				await this.db.exec('ROLLBACK')
				throw err
			}
		}).then((result) => {
			this.emit()
			return result
		})
	}

	/** Subscribes to committed local changes. */
	subscribe (listener: () => void): () => void {
		this.listeners.add(listener)
		return () => {
			this.listeners.delete(listener)
		}
	}

	private emit (): void {
		for (const listener of this.listeners) listener()
	}

	private async meta<T> (key: string): Promise<T | null> {
		const rows = await this.db.all<{ value: string }>(
			'SELECT value FROM meta WHERE key = ?',
			[key],
		)
		return rows.length ? (JSON.parse(rows[0].value) as T) : null
	}

	private async setMeta (key: string, value: unknown): Promise<void> {
		if (value === null || value === undefined) {
			await this.db.run('DELETE FROM meta WHERE key = ?', [key])
			return
		}
		await this.db.run(
			'INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)',
			[key, JSON.stringify(value)],
		)
	}

	private async readQueue (): Promise<QueuedMutation[]> {
		const rows = await this.db.all<{ seq: number; payload: string }>(
			'SELECT seq, payload FROM outbox ORDER BY seq ASC',
		)
		return rows.map((row) => ({
			...JSON.parse(row.payload),
			seq: Number(row.seq),
		}))
	}

	private async saveQueueItem (item: QueuedMutation): Promise<void> {
		await this.db.run('UPDATE outbox SET payload = ? WHERE seq = ?', [
			JSON.stringify(item),
			item.seq,
		])
	}

	private async insertQueueItem (
		item: Omit<QueuedMutation, 'seq'>,
	): Promise<void> {
		await this.db.run(
			'INSERT INTO outbox (mutation_id, payload) VALUES (?, ?)',
			[item.mutation.mutationId, JSON.stringify(item)],
		)
	}

	private async readRecords (): Promise<StoredRecord[]> {
		const rows = await this.db.all<{
			entity: Entity
			id: string
			version: number
			data: string
		}>('SELECT entity, id, version, data FROM records')
		return rows.map((row) => ({
			entity: row.entity,
			entityId: row.id,
			version: Number(row.version),
			data: JSON.parse(row.data),
		}))
	}

	/** Reads the current visible state and synchronization queue. */
	read (): Promise<ViewState> {
		return this.exclusive(async () => ({
			records: project(
				await this.readRecords(),
				await this.readQueue(),
				this.userId,
			),
			queue: await this.readQueue(),
			lastSyncedAt: await this.meta<string>('lastSyncedAt'),
		}))
	}

	/** Reads an encrypted cached value, such as subscription or profile data. */
	getCache<T> (key: string): Promise<T | null> {
		return this.exclusive(() => this.meta<T>(`cache:${key}`))
	}

	/** Stores a value in this account's encrypted database. */
	setCache (key: string, value: unknown): Promise<void> {
		return this.transaction(() => this.setMeta(`cache:${key}`, value))
	}

	private async currentMap (): Promise<RecordMap> {
		const map: RecordMap = new Map(
			(await this.readRecords()).map((r) => [
				recordKey(r.entity, r.entityId),
				r,
			]),
		)
		deriveTransfers(map)
		return map
	}

	/** Atomically queues a financial change. The visible record is derived from it. */
	async mutate (
		entity: Entity,
		type: MutationType,
		entityId: string | null,
		changes: Record<string, any> = {},
	): Promise<string> {
		const id = entityId || this.createId()
		await this.transaction(async () => {
			const queue = await this.readQueue()
			const records = await this.readRecords()
			const view = project(records, queue, this.userId)
			const visible = view[entity].find((r) => r.id === id) || null
			if (type !== 'create' && !visible) {
				throw new Error('Record not found')
			}
			if (type === 'create' && visible) {
				throw new Error('Record already exists')
			}
			const previous = queue.filter(
				(q) => q.mutation.entity === entity && q.mutation.entityId === id,
			)
			const map = await this.currentMap()
			const server = map.get(recordKey(entity, id))
			const last = previous[previous.length - 1]
			let baseVersion = type === 'create' ? 0 : server?.version ?? 0
			let chained = false
			if (last) {
				if (last.status === 'applied' && last.resultVersion !== undefined) {
					baseVersion = last.resultVersion
				} else {
					chained = true
				}
			}
			const clean = JSON.parse(JSON.stringify(changes)) as Record<string, any>
			delete clean._syncStatus
			await this.insertQueueItem({
				mutation: {
					mutationId: this.createId(),
					entity,
					entityId: id,
					type,
					baseVersion,
					changes: clean,
				},
				status: 'pending',
				attempted: false,
				chained,
				base: visible ? stripLocal(visible) : null,
				createdAt: new Date().toISOString(),
			})
		})
		return id
	}

	/** Resolves a persisted conflict against the server version shown to the user. */
	async resolve (
		mutationId: string,
		choice: 'local' | 'server',
	): Promise<void> {
		await this.transaction(async () => {
			const queue = await this.readQueue()
			const item = queue.find((q) => q.mutation.mutationId === mutationId)
			if (!item || item.status !== 'conflict' || !item.conflict) {
				throw new Error('Conflict not found')
			}
			const serverVersion = item.conflict.serverVersion
			const replacement: Mutation = {
				...item.mutation,
				mutationId: this.createId(),
				baseVersion: serverVersion,
				resolution: { choice, serverVersion },
			}
			await this.db.run('DELETE FROM outbox WHERE seq = ?', [item.seq])
			// Preserve ordering by inserting with the original sequence number.
			const next: QueuedMutation = {
				...item,
				mutation: replacement,
				status: 'pending',
				attempted: false,
				chained: false,
				conflict: undefined,
				error: undefined,
				code: undefined,
			}
			await this.db.run(
				'INSERT INTO outbox (seq, mutation_id, payload) VALUES (?, ?, ?)',
				[item.seq, replacement.mutationId, JSON.stringify(next)],
			)
		})
	}

	/** Discards a rejected or conflicted change and later changes to the same record. */
	async discard (mutationId: string): Promise<void> {
		await this.transaction(async () => {
			const queue = await this.readQueue()
			const item = queue.find((q) => q.mutation.mutationId === mutationId)
			if (!item) return
			if (item.status !== 'rejected' && item.status !== 'conflict') {
				throw new Error('Only rejected or conflicted changes can be discarded')
			}
			const removed = new Set<string>()
			for (const candidate of queue) {
				if (candidate.seq < item.seq || candidate.status === 'applied') continue
				const m = candidate.mutation
				const same =
					m.entity === item.mutation.entity &&
					m.entityId === item.mutation.entityId
				const dependent = [...removed].some((id) => references(m, id))
				if (same || dependent) {
					await this.db.run('DELETE FROM outbox WHERE seq = ?', [candidate.seq])
					if (m.type === 'create') removed.add(m.entityId)
				}
			}
		})
	}

	/** Retries a rejected mutation after the user has corrected access or data. */
	async retry (mutationId: string): Promise<void> {
		await this.transaction(async () => {
			const queue = await this.readQueue()
			const item = queue.find((q) => q.mutation.mutationId === mutationId)
			if (!item || item.status !== 'rejected') {
				throw new Error('Rejected change not found')
			}
			const mutation = { ...item.mutation, mutationId: this.createId() }
			await this.db.run(
				'UPDATE outbox SET mutation_id = ?, payload = ? WHERE seq = ?',
				[
					mutation.mutationId,
					JSON.stringify({
						...item,
						mutation,
						status: 'pending',
						attempted: false,
						error: undefined,
						code: undefined,
					}),
					item.seq,
				],
			)
		})
	}

	/** Pushes queued changes and downloads server changes. Concurrent calls share work. */
	sync (transport: SyncTransport): Promise<void> {
		if (this.syncing) return this.syncing
		const run = async () => {
			// Finish an interrupted pull before sending more mutations, preserving
			// the relationship between acknowledged mutations and that pull cycle.
			const cycle = await this.exclusive(() => this.meta<PullCycle>('pullCycle'))
			if (cycle) await this.pullAll(transport)
			await this.pushAll(transport)
			await this.pullAll(transport)
		}
		this.syncing = run().finally(() => {
			this.syncing = null
		})
		return this.syncing
	}

	private async pushAll (transport: SyncTransport): Promise<void> {
		const processed = new Set<string>()
		while (true) {
			const batch = await this.transaction(async () => {
				const queue = await this.readQueue()
				const blockedEntities = new Set<string>()
				const blockedCreates = new Set<string>()
				const selected: Mutation[] = []

				for (const item of queue) {
					const m = item.mutation
					const key = recordKey(m.entity, m.entityId)
					if (item.status === 'applied') continue

					const dependent = [...blockedCreates].some((id) => references(m, id))
					if (
						blockedEntities.has(key) ||
						dependent ||
						item.status !== 'pending' ||
						item.chained ||
						processed.has(m.mutationId) ||
						selected.length >= 50
					) {
						blockedEntities.add(key)
						if (m.type === 'create') blockedCreates.add(m.entityId)
						continue
					}
					blockedEntities.add(key)
					if (!item.attempted) {
						item.attempted = true
						await this.saveQueueItem(item)
					}
					selected.push(m)
				}
				return selected
			})
			if (!batch.length) return

			const response = await transport.push(batch)
			if (!response || !Array.isArray(response.results)) {
				throw new Error('Invalid synchronization response')
			}
			let received = 0
			await this.transaction(async () => {
				for (const sent of batch) {
					const result = response.results.find(
						(r) => r.mutationId === sent.mutationId,
					)
					if (!result) continue
					received += 1
					processed.add(sent.mutationId)
					const queue = await this.readQueue()
					const item = queue.find(
						(q) => q.mutation.mutationId === sent.mutationId,
					)
					if (!item) continue
					if (result.status === 'applied') {
						item.status = 'applied'
						item.resultVersion = result.version ?? sent.baseVersion
						item.error = undefined
						await this.saveQueueItem(item)
						const next = queue.find(
							(q) =>
								q.seq > item.seq &&
								q.mutation.entity === sent.entity &&
								q.mutation.entityId === sent.entityId &&
								q.status !== 'applied',
						)
						if (next && next.chained && !next.attempted) {
							next.chained = false
							next.mutation.baseVersion = item.resultVersion
							await this.saveQueueItem(next)
						}
					} else if (result.status === 'conflict') {
						item.status = 'conflict'
						item.conflict = {
							base: result.base ?? item.base,
							local: result.local ?? null,
							server: result.server ?? null,
							serverVersion: result.serverVersion ?? 0,
							fields: result.fields || [],
							affectedAccounts: result.affectedAccounts || [],
						}
						await this.saveQueueItem(item)
					} else if (result.status === 'rejected') {
						item.status = 'rejected'
						item.error = result.error || 'Change rejected'
						item.code = result.code
						await this.saveQueueItem(item)
					}
				}
			})
			if (!received) throw new Error('Synchronization response omitted results')
		}
	}

	private async pullAll (transport: SyncTransport): Promise<void> {
		let restarts = 0
		while (true) {
			const state = await this.transaction(async () => {
				let cycle = await this.meta<PullCycle>('pullCycle')
				const cursor = await this.meta<string>('cursor')
				if (!cycle) {
					const queue = await this.readQueue()
					cycle = {
						snapshot: cursor === null,
						acknowledged: queue
							.filter((q) => q.status === 'applied')
							.map((q) => q.mutation.mutationId),
					}
					await this.db.run('DELETE FROM incoming')
					await this.setMeta('pullCycle', cycle)
				}
				return { cycle, cursor }
			})

			let page: PullResponse
			try {
				page = await transport.pull(state.cursor, 200)
			} catch (err) {
				const status = (err as { status?: number }).status
				if (status === 410 && restarts < 2) {
					restarts += 1
					await this.transaction(async () => {
						await this.setMeta('cursor', null)
						await this.setMeta('pullCycle', null)
						await this.db.run('DELETE FROM incoming')
					})
					continue
				}
				throw err
			}
			if (
				!page ||
				!Array.isArray(page.changes) ||
				typeof page.cursor !== 'string'
			) {
				throw new Error('Invalid synchronization response')
			}

			const done = await this.transaction(async () => {
				const cycle = { ...state.cycle }
				if (page.reset) {
					cycle.snapshot = true
					await this.db.run('DELETE FROM incoming')
				}
				for (const change of page.changes) {
					await this.db.run(
						`INSERT OR REPLACE INTO incoming
						(entity, id, version, deleted, data) VALUES (?, ?, ?, ?, ?)`,
						[
							change.entity,
							change.entityId,
							change.version || 0,
							change.deleted ? 1 : 0,
							change.data ? JSON.stringify(change.data) : null,
						],
					)
				}
				await this.setMeta('cursor', page.cursor)
				if (page.hasMore) {
					await this.setMeta('pullCycle', cycle)
					return false
				}
				await this.commitIncoming(cycle)
				return true
			})
			if (done) return
			if (page.cursor === state.cursor) {
				throw new Error('Synchronization cursor did not advance')
			}
		}
	}

	private async commitIncoming (cycle: PullCycle): Promise<void> {
		if (cycle.snapshot) await this.db.run('DELETE FROM records')
		const rows = await this.db.all<{
			entity: Entity
			id: string
			version: number
			deleted: number
			data: string | null
		}>('SELECT entity, id, version, deleted, data FROM incoming')
		for (const row of rows) {
			if (row.deleted || row.data === null) {
				await this.db.run('DELETE FROM records WHERE entity = ? AND id = ?', [
					row.entity,
					row.id,
				])
			} else {
				await this.db.run(
					`INSERT OR REPLACE INTO records (entity, id, version, data)
					VALUES (?, ?, ?, ?)`,
					[row.entity, row.id, row.version, row.data],
				)
			}
		}

		const acknowledged = new Set(cycle.acknowledged)
		const queue = await this.readQueue()
		for (const item of queue) {
			if (item.status === 'applied' && acknowledged.has(item.mutation.mutationId)) {
				await this.db.run('DELETE FROM outbox WHERE seq = ?', [item.seq])
			}
		}
		await this.db.run('DELETE FROM incoming')
		await this.setMeta('pullCycle', null)
		await this.setMeta('lastSyncedAt', new Date().toISOString())
	}

	/** Closes the database after outstanding local operations finish. */
	async close (): Promise<void> {
		await this.lock
		this.closed = true
		this.listeners.clear()
		await this.db.close()
	}
}

function stripLocal (data: Data): Data {
	const copy = { ...data }
	delete copy._syncStatus
	return copy
}

function references (mutation: Mutation, id: string): boolean {
	const fields = [
		'accountId',
		'bankAccountId',
		'fromBankAccountId',
		'toBankAccountId',
		'categoryId',
		'categoryItemId',
		'contactId',
		'debtId',
		'listId',
		'parentId',
	]
	return fields.some((field) => mutation.changes[field] === id)
}

export type { PullChange }
