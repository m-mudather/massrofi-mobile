import type { Data } from '../sync/types'
import { addMoney, roundMoney } from './money'

export const CURRENCIES = [
	'SAR', 'SDG', 'EGP', 'AED', 'KWD', 'QAR', 'BHD', 'OMR', 'USD', 'EUR',
]

const LABELS: Record<string, [string, string]> = {
	INCOME: ['Income', 'دخل'],
	EXPENSE: ['Expense', 'مصروف'],
	DEBT_PAY: ['Debt payment', 'دفع دين'],
	DEBT_RECEIVE: ['Debt received', 'استلام دين'],
	TRANSFER_OUT: ['Transfer out', 'تحويل صادر'],
	TRANSFER_IN: ['Transfer in', 'تحويل وارد'],
	CASH: ['Cash', 'نقدي'],
	CHECKING: ['Checking', 'حساب جاري'],
	SAVINGS: ['Savings', 'ادخار'],
	CREDIT: ['Credit', 'ائتمان'],
	INVESTMENT: ['Investment', 'استثمار'],
	PREPAID: ['Prepaid', 'مسبق الدفع'],
	DAILY: ['Daily', 'يومي'],
	WEEKLY: ['Weekly', 'أسبوعي'],
	MONTHLY: ['Monthly', 'شهري'],
	YEARLY: ['Yearly', 'سنوي'],
	OWED_TO_ME: ['Owed to me', 'لي عند الآخرين'],
	I_OWE: ['I owe', 'عليّ للآخرين'],
	ACTIVE: ['Active', 'نشط'],
	PAID: ['Paid', 'مدفوع'],
	OWNER: ['Owner', 'المالك'],
	EDITOR: ['Editor', 'محرر'],
	VIEWER: ['Viewer', 'مشاهد'],
}

/** Translates an API enumeration value. */
export function labelFor (value: string, locale: string): string {
	const pair = LABELS[value]
	return pair ? pair[locale === 'ar' ? 1 : 0] : value
}

/** Parses stored category identifiers. */
export function idList (value: unknown): string[] {
	if (Array.isArray(value)) return value.map(String)
	if (typeof value !== 'string') return []
	try {
		const parsed = JSON.parse(value)
		return Array.isArray(parsed) ? parsed.map(String) : []
	} catch {
		return []
	}
}

/** Calculates current-period budget spending using the web application's rules. */
export function budgetProgress (
	budget: Data,
	transactions: Data[],
	currency: string,
	now = new Date(),
) {
	const start = new Date(now)
	const end = new Date(now)
	start.setHours(0, 0, 0, 0)
	if (budget.period === 'WEEKLY') {
		start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
		end.setTime(start.getTime())
		end.setDate(end.getDate() + 7)
	} else if (budget.period === 'YEARLY') {
		start.setMonth(0, 1)
		end.setTime(start.getTime())
		end.setFullYear(end.getFullYear() + 1)
	} else {
		start.setDate(1)
		end.setTime(start.getTime())
		end.setMonth(end.getMonth() + 1)
	}
	const categories = idList(budget.categoryIds)
	const items = idList(budget.categoryItemIds)
	let spent = 0
	for (const tx of transactions) {
		if (tx.accountId !== budget.accountId || tx.type !== 'EXPENSE') continue
		const date = new Date(tx.date)
		if (date < start || date >= end) continue
		if (items.length) {
			if (!items.includes(tx.categoryItemId)) continue
		} else if (categories.length && !categories.includes(tx.categoryId)) {
			continue
		}
		spent = addMoney(spent, Number(tx.amount), currency)
	}
	return {
		spent,
		remaining: addMoney(Number(budget.amount), -spent, currency),
		progress: budget.amount > 0 ? spent / budget.amount : 0,
	}
}

/** Builds an offline installment schedule for a debt. */
export function debtSchedule (debt: Data, currency: string) {
	const count = Math.min(Number(debt.installmentCount) || 0, 600)
	const start = new Date(debt.startDate)
	const installment = debt.installmentAmount ||
		(count ? roundMoney(debt.principal / count, currency) : 0)
	const result: { index: number; date: string; amount: number; isPaid: boolean }[] = []
	let cumulative = 0
	for (let i = 1; i <= count; i++) {
		const date = new Date(start)
		if (debt.frequency === 'DAILY') date.setDate(start.getDate() + i)
		else if (debt.frequency === 'WEEKLY') date.setDate(start.getDate() + 7 * i)
		else if (debt.frequency === 'YEARLY') date.setFullYear(start.getFullYear() + i)
		else date.setMonth(start.getMonth() + i)
		cumulative = addMoney(cumulative, installment, currency)
		result.push({
			index: i,
			date: date.toISOString(),
			amount: installment,
			isPaid: Number(debt.paid) + 0.0001 >= cumulative,
		})
	}
	return result
}
