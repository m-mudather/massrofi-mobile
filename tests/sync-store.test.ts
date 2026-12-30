import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, openStore } from './helpers/sqlite'
import type {
	Mutation,
	PullChange,
	PullResponse,
	SyncTransport,
} from '../src/sync/types'
import {
	addMoney,
	formatMoney,
	parseAmount,
	toMinor,
} from '../src/lib/money'

class FakeServer implements SyncTransport {
	changes: PullChange[] = []
	results = new Map<string, any>()
	applied: Mutation[] = []
	offline = false
	loseResponse = false
	expire = false
	conflict = false
	reject = false
	pageSize = 200

	constructor () {
		this.put('Account', {
			id: 'wallet',
			name: 'Main',
			currency: 'SAR',
			balance: 100,
			isArchived: false,
		})
		this.put('BankAccount', {
			id: 'bank',
			accountId: 'wallet',
			name: 'Cash',
			balance: 100,
			isArchived: false,
			createdAt: '2026-01-01',
		})
		this.put('BankAccount', {
			id: 'bank2',
			accountId: 'wallet',
			name: 'Bank',
			balance: 0,
			isArchived: false,
			createdAt: '2026-01-02',
		})
	}

	put (entity: PullChange['entity'], data: any, deleted = false) {
		const previous = [...this.changes]
			.reverse()
			.find((c) => c.entity === entity && c.entityId === data.id)
		const version = (previous?.version || 0) + 1
		this.changes.push({
			entity,
			entityId: data.id,
			version,
			deleted,
			data: deleted ? null : data,
		})
		return version
	}

	get (entity: string, id: string): any {
		return [...this.changes]
			.reverse()
			.find((c) => c.entity === entity && c.entityId === id)?.data
	}

	async push (mutations: Mutation[]) {
		if (this.offline) throw new Error('offline')
		const results = mutations.map((m) => {
			if (this.results.has(m.mutationId)) return this.results.get(m.mutationId)
			let result: any
			if (this.reject) {
				result = {
					mutationId: m.mutationId,
					status: 'rejected',
					code: 'FORBIDDEN',
					error: 'Forbidden',
				}
			} else if (this.conflict && !m.resolution) {
				result = {
					mutationId: m.mutationId,
					status: 'conflict',
					base: this.get(m.entity, m.entityId),
					local: { id: m.entityId, ...m.changes },
					server: this.get(m.entity, m.entityId),
					serverVersion: 1,
					fields: ['amount'],
				}
			} else {
				this.applied.push(structuredClone(m))
				const previous = this.get(m.entity, m.entityId)
				let version = 1
				if (m.resolution?.choice === 'server') {
					version = m.resolution.serverVersion
				} else if (m.entity === 'Transaction') {
					if (previous) {
						const bank = this.get('BankAccount', previous.bankAccountId)
						this.put('BankAccount', {
							...bank,
							balance: addMoney(bank.balance, previous.amount),
						})
					}
					if (m.type === 'delete') {
						version = this.put(m.entity, { id: m.entityId }, true)
					} else {
						const data = {
							...previous,
							...m.changes,
							id: m.entityId,
							accountId: 'wallet',
						}
						version = this.put(m.entity, data)
						const bank = this.get('BankAccount', data.bankAccountId)
						this.put('BankAccount', {
							...bank,
							balance: addMoney(bank.balance, -data.amount),
						})
					}
				} else if (m.entity === 'Transfer') {
					const c = m.changes
					for (const [suffix, type, bankId, sign] of [
						['out', 'TRANSFER_OUT', c.fromBankAccountId, -1],
						['in', 'TRANSFER_IN', c.toBankAccountId, 1],
					] as const) {
						this.put('Transaction', {
							id: `${m.entityId}-${suffix}`,
							accountId: 'wallet',
							bankAccountId: bankId,
							transferGroupId: m.entityId,
							type,
							amount: c.amount,
							date: c.date,
						})
						const bank = this.get('BankAccount', bankId)
						this.put('BankAccount', {
							...bank,
							balance: addMoney(bank.balance, sign * c.amount),
						})
					}
				}
				result = { mutationId: m.mutationId, status: 'applied', version }
			}
			this.results.set(m.mutationId, result)
			return result
		})
		if (this.loseResponse) {
			this.loseResponse = false
			throw new Error('response lost')
		}
		return { results }
	}

	async pull (cursor: string | null): Promise<PullResponse> {
		if (this.offline) throw new Error('offline')
		if (this.expire && cursor !== null) {
			this.expire = false
			throw Object.assign(new Error('expired'), { status: 410 })
		}
		let offset = 0
		let snapshot = cursor === null
		if (cursor !== null) {
			const parsed = JSON.parse(cursor)
			offset = parsed.offset
			snapshot = parsed.snapshot
		}
		let source = this.changes
		if (snapshot) {
			const latest = new Map<string, PullChange>()
			for (const c of this.changes) latest.set(`${c.entity}:${c.entityId}`, c)
			source = [...latest.values()].filter((c) => !c.deleted)
		}
		const changes = source.slice(offset, offset + this.pageSize)
		const end = offset + changes.length
		const hasMore = end < source.length
		return {
			changes,
			cursor: JSON.stringify({
				offset: hasMore ? end : this.changes.length,
				snapshot: hasMore && snapshot,
			}),
			hasMore,
			reset: cursor === null,
			resetDone: snapshot && !hasMore,
		}
	}
}

function expense (amount = 25.5) {
	return {
		bankAccountId: 'bank',
		type: 'EXPENSE',
		amount,
		date: '2026-12-27T10:00:00.000Z',
		note: 'Lunch',
	}
}

test('offline expense survives restart and synchronizes once', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'masareefi-'))
	const path = join(dir, 'user.db')
	try {
		const server = new FakeServer()
		let store = await openStore(path)
		await store.sync(server)
		server.offline = true
		await store.mutate('Transaction', 'create', null, expense())
		await assert.rejects(store.sync(server))
		await store.close()

		store = await openStore(path)
		let view = await store.read()
		assert.equal(view.records.Account[0].balance, 74.5)
		assert.equal(view.queue[0].status, 'pending')

		const other = await openStore(join(dir, 'other.db'), 'user-2')
		assert.equal((await other.read()).records.Transaction.length, 0)
		await other.close()

		server.offline = false
		await store.sync(server)
		await store.sync(server)
		view = await store.read()
		assert.equal(view.queue.length, 0)
		assert.equal(view.records.Transaction.length, 1)
		assert.equal(view.records.Account[0].balance, 74.5)
		assert.equal(server.applied.length, 1)
		await store.close()
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test('lost transfer response is retried with the same mutation id', async () => {
	const server = new FakeServer()
	const store = await openStore()
	await store.sync(server)
	await store.mutate('Transfer', 'create', null, {
		fromBankAccountId: 'bank',
		toBankAccountId: 'bank2',
		amount: 30.25,
		date: '2026-12-27T10:00:00.000Z',
	})
	server.loseResponse = true
	await assert.rejects(store.sync(server))
	await store.sync(server)
	const view = await store.read()
	assert.equal(server.applied.length, 1)
	assert.equal(view.records.Transaction.length, 2)
	assert.deepEqual(
		view.records.BankAccount.map((b) => b.balance).sort((a, b) => a - b),
		[30.25, 69.75],
	)
	await store.close()
})

test('chained edits use the version returned by the previous mutation', async () => {
	const server = new FakeServer()
	const store = await openStore()
	await store.sync(server)
	const id = await store.mutate('Transaction', 'create', null, expense(10))
	await store.mutate('Transaction', 'update', id, { amount: 20 })
	assert.equal((await store.read()).records.Account[0].balance, 80)
	await store.sync(server)
	assert.deepEqual(
		server.applied.map((m) => m.baseVersion),
		[0, 1],
	)
	assert.equal((await store.read()).records.Account[0].balance, 80)
	await store.mutate('Transaction', 'delete', id)
	await store.sync(server)
	assert.equal((await store.read()).records.Account[0].balance, 100)
	await store.close()
})

test('conflicts persist across restart and can be resolved', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'masareefi-'))
	try {
		const path = join(dir, 'db')
		const server = new FakeServer()
		let store = await openStore(path)
		await store.sync(server)
		const id = await store.mutate('Transaction', 'create', null, expense(10))
		await store.sync(server)
		server.conflict = true
		await store.mutate('Transaction', 'update', id, { amount: 15 })
		await store.sync(server)
		await store.close()

		store = await openStore(path)
		const conflict = (await store.read()).queue[0]
		assert.equal(conflict.status, 'conflict')
		server.expire = true
		await store.sync(server)
		assert.equal((await store.read()).queue[0].status, 'conflict')
		await store.resolve(conflict.mutation.mutationId, 'local')
		await store.sync(server)
		const view = await store.read()
		assert.equal(view.queue.length, 0)
		assert.equal(view.records.Transaction[0].amount, 15)
		assert.equal(view.records.Account[0].balance, 85)
		await store.close()
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test('rejected changes stop retrying and do not affect balances', async () => {
	const server = new FakeServer()
	const store = await openStore()
	await store.sync(server)
	await store.mutate('Transaction', 'create', null, expense())
	server.reject = true
	await store.sync(server)
	let view = await store.read()
	assert.equal(view.queue[0].status, 'rejected')
	assert.equal(view.records.Account[0].balance, 100)
	server.reject = false
	await store.sync(server)
	assert.equal(server.applied.length, 0)
	await store.retry(view.queue[0].mutation.mutationId)
	await store.sync(server)
	view = await store.read()
	assert.equal(view.records.Account[0].balance, 74.5)
	await store.close()
})

test('paginated reset preserves pending changes and removes inaccessible data', async () => {
	const server = new FakeServer()
	const store = await openStore()
	server.pageSize = 1
	await store.sync(server)
	await store.mutate('Transaction', 'create', null, expense(5))
	server.conflict = true
	await store.sync(server)
	server.changes = server.changes.filter((c) => c.entityId !== 'bank2')
	server.expire = true
	await store.sync(server)
	const view = await store.read()
	assert.equal(view.records.BankAccount.some((b) => b.id === 'bank2'), false)
	assert.equal(view.queue.length, 1)
	await store.close()
})

test('local database upgrade preserves queued mutations', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'masareefi-'))
	try {
		const path = join(dir, 'db')
		const db = openDatabase(path)
		await db.exec(`
			CREATE TABLE records (entity TEXT NOT NULL, id TEXT NOT NULL,
				version INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(entity,id));
			CREATE TABLE outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT,
				mutation_id TEXT NOT NULL UNIQUE, payload TEXT NOT NULL);
			CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
			PRAGMA user_version = 1;
		`)
		const payload = {
			mutation: {
				mutationId: 'm1',
				entity: 'Transaction',
				entityId: 't1',
				type: 'create',
				baseVersion: 0,
				changes: expense(),
			},
			status: 'pending',
			attempted: false,
			chained: false,
			base: null,
			createdAt: '2026-12-27T10:00:00.000Z',
		}
		await db.run('INSERT INTO outbox (mutation_id,payload) VALUES (?,?)', [
			'm1',
			JSON.stringify(payload),
		])
		await db.close()
		const store = await openStore(path)
		assert.equal((await store.read()).queue[0].mutation.mutationId, 'm1')
		await store.close()
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test('money uses currency precision and supports Arabic input', () => {
	assert.equal(addMoney(0.1, 0.2, 'SAR'), 0.3)
	assert.equal(toMinor(1.234, 'KWD'), 1234)
	assert.equal(toMinor(0.1 + 0.2, 'SAR'), 30)
	assert.equal(parseAmount('٢٥٫٥٠', 'SAR'), 25.5)
	assert.throws(() => parseAmount('1.234', 'SAR'))
	assert.throws(() => parseAmount('-1', 'SAR'))
	assert.equal(parseAmount('-1', 'SAR', { allowNegative: true }), -1)
	assert.ok(formatMoney(-25.5, 'SAR', 'ar').startsWith('\u2068'))
})
