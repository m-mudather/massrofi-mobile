import { labelFor } from '../../lib/finance'
import { formatMoney } from '../../lib/money'
import type { Data, Entity } from '../../sync/types'
import {
	localizedName,
	summarize,
	type Filters,
	type Range,
	type Records,
	localDay,
} from './analytics'

export interface ReportOptions {
	records: Records
	transactions: Data[]
	filters: Filters
	range: Range
	periodLabel: string
	locale: 'ar' | 'en'
	isHidden?: boolean
}

function escapeHtml (value: unknown): string {
	return String(value ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;')
}

function lookup (records: Records) {
	const maps = new Map<Entity, Map<string, Data>>()
	return (entity: Entity, id?: string | null): Data | undefined => {
		if (!id) return undefined
		let map = maps.get(entity)
		if (!map) {
			map = new Map(records[entity].map((r) => [r.id, r]))
			maps.set(entity, map)
		}
		return map.get(id)
	}
}

/** Generates an escaped, printable transaction report with separate currency totals. */
export function buildReportHtml (options: ReportOptions): string {
	const { records, transactions, filters, range, locale, isHidden } = options
	const tr = (en: string, ar: string) => locale === 'ar' ? ar : en
	const find = lookup(records)
	const name = (entity: Entity, id?: string | null) =>
		localizedName(find(entity, id), locale) || '—'
	const money = (amount: number, currency: string) =>
		isHidden ? `•••• ${currency}` : formatMoney(amount, currency, locale)
	const currencyOf = (tx: Data): string => find('Account', tx.accountId)?.currency || 'SAR'
	const groups = new Map<string, Data[]>()
	for (const tx of transactions) {
		const currency = currencyOf(tx)
		const group = groups.get(currency) || []
		group.push(tx)
		groups.set(currency, group)
	}
	const e = escapeHtml
	const sections = [...groups.entries()].map(([currency, rows]) => {
		const summary = summarize(rows, currency, range)
		const sorted = [...rows].sort(
			(a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
		)
		return `
		<section>
		<h2>${e(tr('Currency', 'العملة'))}: ${e(currency)}</h2>
		<div class="summary">
			<div>${e(tr('Income', 'الدخل'))}<strong>${e(money(summary.income, currency))}</strong></div>
			<div>${e(tr('Expenses', 'المصروفات'))}<strong>${e(money(summary.expense, currency))}</strong></div>
			<div>${e(tr('Net', 'الصافي'))}<strong>${e(money(summary.net, currency))}</strong></div>
		</div>
		<table>
			<thead><tr>
				<th>${e(tr('Date', 'التاريخ'))}</th>
				<th>${e(tr('Type', 'النوع'))}</th>
				<th>${e(tr('Category / item', 'التصنيف / العنصر'))}</th>
				<th>${e(tr('Wallet / bank', 'المحفظة / الحساب'))}</th>
				<th>${e(tr('Amount', 'المبلغ'))}</th>
				<th>${e(tr('Note', 'الملاحظة'))}</th>
			</tr></thead>
			<tbody>
			${sorted.map((tx) => `<tr>
				<td dir="ltr">${e(localDay(tx.date))}</td>
				<td>${e(labelFor(tx.type, locale))}</td>
				<td>${e(name('Category', tx.categoryId))}${tx.categoryItemId
					? `<br><small>${e(name('CategoryItem', tx.categoryItemId))}</small>` : ''}</td>
				<td>${e(name('Account', tx.accountId))}<br><small>${e(name('BankAccount', tx.bankAccountId))}</small></td>
				<td class="amount"><bdi>${e(money(Number(tx.amount), currency))}</bdi></td>
				<td dir="auto">${e(tx.note || '—')}</td>
			</tr>`).join('')}
			</tbody>
		</table>
		</section>`
	}).join('')

	const filterLines = [
		`${tr('Wallet', 'المحفظة')}: ${filters.walletId
			? name('Account', filters.walletId) : tr('All wallets', 'جميع المحافظ')}`,
		`${tr('Bank', 'الحساب')}: ${filters.bankAccountId
			? name('BankAccount', filters.bankAccountId) : tr('All banks', 'جميع الحسابات')}`,
		`${tr('Category', 'التصنيف')}: ${filters.categoryId
			? name('Category', filters.categoryId) : tr('All categories', 'جميع التصنيفات')}`,
	]

	return `<!DOCTYPE html>
<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(tr('Transactions report', 'تقرير العمليات'))}</title>
<style>
@page { size: A4; margin: 16mm 12mm; }
* { box-sizing: border-box; }
body { font-family: -apple-system, BlinkMacSystemFont, "Noto Sans Arabic", "Noto Naskh Arabic", Arial, sans-serif; color: #102f29; font-size: 11px; margin: 0; }
header { border-bottom: 3px solid #0a7a5c; padding-bottom: 12px; margin-bottom: 16px; }
.brand { color: #0a7a5c; font-size: 14px; font-weight: 700; }
h1 { font-size: 24px; margin: 6px 0; }
h2 { font-size: 17px; margin: 20px 0 10px; break-after: avoid; }
p { margin: 5px 0; line-height: 1.6; }
.summary { display: flex; gap: 8px; margin-bottom: 12px; break-inside: avoid; }
.summary div { flex: 1; background: #edf6f1; padding: 10px; border-radius: 6px; }
strong { display: block; margin-top: 5px; font-size: 13px; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
thead { display: table-header-group; }
th { background: #0a7a5c; color: white; }
th, td { border-bottom: 1px solid #d7e3df; padding: 7px 5px; text-align: ${locale === 'ar' ? 'right' : 'left'}; vertical-align: top; overflow-wrap: anywhere; word-wrap: break-word; }
tr { break-inside: avoid; page-break-inside: avoid; }
small { color: #506960; }
</style>
</head>
<body>
<header>
<div class="brand">${e(tr('Masareefi', 'مصاريفي'))}</div>
<h1>${e(tr('Transactions report', 'تقرير العمليات'))}</h1>
<p>${e(options.periodLabel)} · <bdi>${e(localDay(range.from))} — ${e(localDay(range.to))}</bdi></p>
<p>${filterLines.map(e).join(' · ')}</p>
<p>${e(tr('Generated', 'تاريخ الإنشاء'))}: <bdi>${e(localDay(new Date()))}</bdi> · ${e(tr('Transactions', 'العمليات'))}: ${transactions.length}</p>
</header>
${sections || `<p>${e(tr('No transactions in this period.', 'لا توجد عمليات في هذه الفترة.'))}</p>`}
</body>
</html>`
}

function csvCell (value: unknown): string {
	let text = String(value ?? '')
	// Prevent spreadsheet applications from interpreting user text as formulas.
	if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(text)) text = `'${text}`
	return `"${text.replace(/"/g, '""')}"`
}

/** Generates an offline CSV export that includes each transaction's currency. */
export function buildCsv (
	records: Records,
	transactions: Data[],
	locale: 'ar' | 'en',
): string {
	const find = lookup(records)
	const name = (entity: Entity, id?: string | null) =>
		localizedName(find(entity, id), locale)
	const rows: unknown[][] = [
		['Date', 'Type', 'Amount', 'Currency', 'Bank', 'Category', 'Item', 'Note'],
	]
	for (const tx of transactions) {
		rows.push([
			localDay(tx.date),
			String(tx.type),
			Number(tx.amount),
			String(find('Account', tx.accountId)?.currency || 'SAR'),
			name('BankAccount', tx.bankAccountId),
			name('Category', tx.categoryId),
			name('CategoryItem', tx.categoryItemId),
			String(tx.note || ''),
		])
	}
	return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
}
