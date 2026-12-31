import assert from 'node:assert/strict'
import test from 'node:test'
import { buildReports, getRange, localDay, previousRange, summarize, type Records } from '../src/features/reports/analytics'

const now = new Date(2026, 4, 12, 12)
const range = getRange('last7', now)!
const filters = { walletId: '', bankAccountId: '', categoryId: '' }
const tx = { accountId: 'w', date: now.toISOString(), type: 'EXPENSE', categoryId: 'child' }
const records = {
	Account: [{ id: 'w', currency: 'SAR' }, { id: 'u', currency: 'USD' }],
	BankAccount: [],
	Category: [
		{ id: 'root', type: 'EXPENSE' },
		{ id: 'child', type: 'EXPENSE', parentId: 'root' },
	],
	Transaction: [
		{ ...tx, amount: 10.25, categoryItemId: 'tea' },
		{ ...tx, amount: 100, type: 'INCOME', categoryId: 'salary' },
		{ ...tx, amount: 50, type: 'TRANSFER', categoryId: '' },
		{ ...tx, amount: 20, accountId: 'u' },
		{ ...tx, amount: 4, date: previousRange(range).to },
	],
} as unknown as Records

test('report cards separate currencies, ignore transfers in totals and compare adjacent periods', () => {
	const [sar, usd] = buildReports(records, filters, range, 'last7')
	assert.equal(sar.currency, 'SAR')
	assert.equal(sar.summary.net, 89.75)
	assert.equal(sar.previous.expense, 4)
	assert.equal(sar.trend[0].expense, 10.25)
	assert.deepEqual(sar.items, [{ id: 'tea', count: 1, amount: 10.25 }])
	assert.equal(usd.currency, 'USD')
	assert.equal(usd.summary.net, -20)
})

test('parent category filter includes children and respects wallet selection', () => {
	const result = buildReports(records, { ...filters, walletId: 'w', categoryId: 'root' }, range, 'last7')
	assert.equal(result.length, 1)
	assert.equal(result[0].summary.net, -10.25)
	assert.equal(result[0].transactions.length, 1)
	assert.equal(result[0].expenses[0].id, 'child')
})

test('seven local calendar days stay seven across daylight saving changes', () => {
	const week = getRange('last7', new Date(2026, 10, 3, 12))!
	const prior = previousRange(week)
	assert.equal(localDay(prior.from), '2026-10-21')
	assert.equal(localDay(prior.to), '2026-10-27')
	assert.equal(new Date(prior.from).getHours(), 0)
	assert.equal(summarize([{ ...tx, id: 'x', amount: 70 }], 'SAR', week).avgDailyExpense, 10)
})
