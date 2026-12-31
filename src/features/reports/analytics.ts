import { categoryTree } from '../../lib/category-style'
import { budgetProgress, idList } from '../../lib/finance'
import { fromMinor, normalizeNumber, toMinor } from '../../lib/money'
import type { Data, Entity } from '../../sync/types'

export type Records = Record<Entity, Data[]>
export type Period = 'thisMonth' | 'lastMonth' | 'last7' | 'last30' | 'thisYear' | 'custom'
export type Translate = (en: string, ar: string) => string

export interface Range {
	from: string
	to: string
}

export interface Filters {
	walletId: string
	bankAccountId: string
	categoryId: string
}

export interface Summary {
	income: number
	expense: number
	net: number
	savingsRate: number
	avgDailyExpense: number
	days: number
}

export interface Breakdown {
	id: string
	amount: number
	count: number
}

export interface Flow {
	id: string
	income: number
	expense: number
	count: number
}

export interface CurrencyReport {
	currency: string
	summary: Summary
	previous: Summary
	transactions: Data[]
	expenses: Breakdown[]
	incomes: Breakdown[]
	previousExpenses: Breakdown[]
	items: Breakdown[]
	banks: Flow[]
	trend: Flow[]
	top: Data[]
}

/** Formats a date as a local calendar day. */
export function localDay (value: Date | string): string {
	const d = new Date(value)
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Parses a local calendar day, returning null for invalid dates. */
export function parseDay (value: string): Date | null {
	const text = normalizeNumber(value)
	if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null
	const [year, month, day] = text.split('-').map(Number)
	const d = new Date(year, month - 1, day)
	if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
		return null
	}
	return d
}

/** Calculates the selected period, including all transactions recorded for today. */
export function getRange (
	period: Period,
	now = new Date(),
	customFrom = '',
	customTo = '',
): Range | null {
	const from = new Date(now)
	const to = new Date(now)
	from.setHours(0, 0, 0, 0)
	to.setHours(23, 59, 59, 999)
	if (period === 'custom') {
		const start = parseDay(customFrom)
		const end = parseDay(customTo)
		if (!start || !end || start > end) return null
		end.setHours(23, 59, 59, 999)
		return { from: start.toISOString(), to: end.toISOString() }
	}
	if (period === 'last7') from.setDate(from.getDate() - 6)
	else if (period === 'last30') from.setDate(from.getDate() - 29)
	else if (period === 'thisYear') from.setMonth(0, 1)
	else if (period === 'lastMonth') {
		from.setDate(1)
		from.setMonth(from.getMonth() - 1)
		to.setTime(new Date(now.getFullYear(), now.getMonth(), 1).getTime() - 1)
	} else from.setDate(1)
	return { from: from.toISOString(), to: to.toISOString() }
}

// Compare local calendar days so DST changes do not shift the start or add a day.
function dayCount (range: Range) {
	const day = (iso: string) => {
		const d = new Date(iso)
		return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
	}
	return Math.max(1, 1 + (day(range.to) - day(range.from)) / 86400000)
}

/** Returns the preceding range of equal length. */
export function previousRange (range: Range): Range {
	const start = new Date(range.from)
	const end = new Date(start.getTime() - 1)
	start.setDate(start.getDate() - dayCount(range))
	return {
		from: start.toISOString(),
		to: end.toISOString(),
	}
}

/** Returns true when a transaction falls within an inclusive range. */
export function inRange (tx: Data, range: Range): boolean {
	const time = new Date(tx.date).getTime()
	return time >= new Date(range.from).getTime() && time <= new Date(range.to).getTime()
}

/** Returns the percentage change between two periods. */
export function percentChange (current: number, previous: number): number {
	if (previous === 0) return current === 0 ? 0 : 100
	return ((current - previous) / Math.abs(previous)) * 100
}

/** Filters transactions to accessible wallets and banks. */
export function visibleTransactions (records: Records): Data[] {
	const wallets = new Map(records.Account.map((a) => [a.id, a]))
	return records.Transaction.filter((tx) => {
		const wallet = wallets.get(tx.accountId)
		if (!wallet) return false
		if (Array.isArray(wallet.allowedBankAccountIds)) {
			return Boolean(
				tx.bankAccountId && wallet.allowedBankAccountIds.includes(tx.bankAccountId),
			)
		}
		return true
	})
}

function categoryScope (records: Records, root: string) {
	if (!root) return null
	const tree = categoryTree(records.Category)
	const ids = new Set([root])
	for (const c of records.Category) {
		if (tree.path(c).some(parent => parent.id === root)) ids.add(c.id)
	}
	return ids
}

/** Applies wallet, bank, and optional category filters. */
export function filterTransactions (
	records: Records,
	filters: Filters,
	range?: Range,
): Data[] {
	const scope = categoryScope(records, filters.categoryId)
	return visibleTransactions(records).filter((tx) =>
		(!filters.walletId || tx.accountId === filters.walletId) &&
		(!filters.bankAccountId || tx.bankAccountId === filters.bankAccountId) &&
		(!scope || scope.has(tx.categoryId)) &&
		(!range || inRange(tx, range)),
	)
}

function minor (tx: Data, currency: string): number {
	return toMinor(Number(tx.amount) || 0, currency)
}

/** Summarizes income and expenses in a single currency. */
export function summarize (
	transactions: Data[],
	currency: string,
	range: Range,
): Summary {
	let income = 0
	let expense = 0
	for (const tx of transactions) {
		if (tx.type === 'INCOME') income += minor(tx, currency)
		else if (tx.type === 'EXPENSE') expense += minor(tx, currency)
	}
	const days = dayCount(range)
	return {
		income: fromMinor(income, currency),
		expense: fromMinor(expense, currency),
		net: fromMinor(income - expense, currency),
		savingsRate: income > 0 ? (income - expense) / income : 0,
		avgDailyExpense: fromMinor(Math.round(expense / days), currency),
		days,
	}
}

function breakdown (
	transactions: Data[],
	currency: string,
	type: string,
	field: string,
	requireField = false,
): Breakdown[] {
	const map = new Map<string, Breakdown>()
	for (const tx of transactions) {
		if (tx.type !== type || (requireField && !tx[field])) continue
		const id = String(tx[field] || '')
		const row = map.get(id) || { id, amount: 0, count: 0 }
		row.amount += minor(tx, currency)
		row.count += 1
		map.set(id, row)
	}
	return [...map.values()]
		.map((row) => ({ ...row, amount: fromMinor(row.amount, currency) }))
		.sort((a, b) => b.amount - a.amount)
}

function flows (
	transactions: Data[],
	currency: string,
	key: (tx: Data) => string | null,
): Flow[] {
	const map = new Map<string, Flow>()
	for (const tx of transactions) {
		if (tx.type !== 'INCOME' && tx.type !== 'EXPENSE') continue
		const id = key(tx)
		if (id === null) continue
		const row = map.get(id) || { id, income: 0, expense: 0, count: 0 }
		if (tx.type === 'INCOME') row.income += minor(tx, currency)
		else row.expense += minor(tx, currency)
		row.count += 1
		map.set(id, row)
	}
	return [...map.values()].map((row) => ({
		...row,
		income: fromMinor(row.income, currency),
		expense: fromMinor(row.expense, currency),
	}))
}

/** Builds separate analytics reports for every selected currency. */
export function buildReports (
	records: Records,
	filters: Filters,
	range: Range,
	period: Period,
): CurrencyReport[] {
	const wallets = new Map(records.Account.map((a) => [a.id, a]))
	const currencyOf = (tx: Data): string => wallets.get(tx.accountId)?.currency || 'SAR'
	const selected = filterTransactions(records, filters)
	const previous = previousRange(range)
	const currencies = new Set<string>()
	for (const wallet of records.Account) {
		if (filters.walletId && wallet.id !== filters.walletId) continue
		if (
			filters.bankAccountId &&
			!records.BankAccount.some(
				(b) => b.id === filters.bankAccountId && b.accountId === wallet.id,
			)
		) continue
		if (!wallet.isArchived || filters.walletId) currencies.add(wallet.currency || 'SAR')
	}
	for (const tx of selected) {
		if (inRange(tx, range) || inRange(tx, previous)) currencies.add(currencyOf(tx))
	}
	return [...currencies].map((currency) => {
		const own = selected.filter((tx) => currencyOf(tx) === currency)
		const current = own.filter((tx) => inRange(tx, range))
		const before = own.filter((tx) => inRange(tx, previous))
		const isLong =
			period === 'thisYear' ||
			new Date(range.to).getTime() - new Date(range.from).getTime() > 92 * 86400000
		return {
			currency,
			summary: summarize(current, currency, range),
			previous: summarize(before, currency, previous),
			transactions: current,
			expenses: breakdown(current, currency, 'EXPENSE', 'categoryId'),
			incomes: breakdown(current, currency, 'INCOME', 'categoryId'),
			previousExpenses: breakdown(before, currency, 'EXPENSE', 'categoryId'),
			items: breakdown(current, currency, 'EXPENSE', 'categoryItemId', true),
			banks: flows(current, currency, (tx) =>
				tx.bankAccountId ? String(tx.bankAccountId) : '',
			).sort((a, b) => b.income + b.expense - (a.income + a.expense)),
			trend: flows(current, currency, (tx) => {
				const day = localDay(tx.date)
				return isLong ? day.slice(0, 7) : day
			}).sort((a, b) => a.id.localeCompare(b.id)),
			top: current
				.filter((tx) => tx.type === 'EXPENSE')
				.sort((a, b) => Number(b.amount) - Number(a.amount))
				.slice(0, 8),
		}
	})
}

/** Returns a localized record name. */
export function localizedName (
	record: Data | null | undefined,
	locale: string,
): string {
	if (!record) return ''
	if (record.nameAr !== undefined || record.nameEn !== undefined) {
		return locale === 'ar'
			? record.nameAr || record.nameEn || ''
			: record.nameEn || record.nameAr || ''
	}
	return record.name || record.title || ''
}

/** Selects budgets matching the current wallet and category filters. */
export function selectedBudgets (
	records: Records,
	filters: Filters,
	now = new Date(),
) {
	const scope = categoryScope(records, filters.categoryId)
	const transactions = visibleTransactions(records)
	const wallets = new Map(records.Account.map((a) => [a.id, a]))
	return records.Budget
		.filter((budget) => {
			if (!wallets.has(budget.accountId)) return false
			if (filters.walletId && budget.accountId !== filters.walletId) return false
			if (scope) {
				const categories = idList(budget.categoryIds)
				const items = idList(budget.categoryItemIds)
				const hasItem = records.CategoryItem.some(
					(item) => items.includes(item.id) && scope.has(item.categoryId),
				)
				if ((categories.length || items.length) &&
					!categories.some(id => scope.has(id)) && !hasItem) return false
			}
			return true
		})
		.map((budget) => {
			const currency = wallets.get(budget.accountId)?.currency || 'SAR'
			return {
				budget,
				currency,
				...budgetProgress(budget, transactions, currency, now),
			}
		})
}

export interface AiUsage {
	userPays: boolean
	month: string
	features: Array<{
		feature: string
		calls: number
		cap: number
		tokensIn: number
		tokensOut: number
	}>
}

/** Returns true when the user has exhausted an AI feature's monthly quota. */
export function isAtCap (usage: AiUsage | null | undefined, feature: string): boolean {
	if (!usage || usage.userPays || !Array.isArray(usage.features)) return false
	const row = usage.features.find((f) => f.feature === feature)
	return Boolean(row && row.cap > 0 && row.calls >= row.cap)
}
