import type { Data } from '../sync/types'

// Older web categories use Lucide names. Keep their stored identifiers intact.
const aliases = new Map(Object.entries({
	hand: 'hand-left', utensils: 'restaurant', trending: 'trending-up', plus: 'add-circle', zap: 'flash',
	shopping: 'cart', phone: 'call', plane: 'airplane', users: 'people', more: 'ellipsis-horizontal',
}))

// Sync snapshots replace the records array. All rows in one snapshot share this index.
const indexes = new WeakMap<Data[], ReturnType<typeof buildTree>>()
export function categoryTree (categories: Data[]) {
	const cached = indexes.get(categories)
	if (cached) return cached
	const tree = buildTree(categories)
	indexes.set(categories, tree)
	return tree
}

function buildTree (categories: Data[]) {
	const byId = new Map(categories.map(c => [c.id, c]))
	const paths = new Map<string, Data[]>()
	function path (category?: Data) {
		if (!category) return []
		const cached = paths.get(category.id)
		if (cached) return cached
		const chain: Data[] = []
		const seen = new Set<string>()
		let node: Data | undefined = category
		while (node && node.type === category.type && !seen.has(node.id)) {
			seen.add(node.id)
			chain.unshift(node)
			node = byId.get(node.parentId)
		}
		paths.set(category.id, chain)
		return chain
	}
	function style (category?: Data, item?: Data) {
		const income = category?.type === 'INCOME' || category?.type === 'DEBT_RECEIVE'
		let icon = income ? 'cash' : 'pricetag'
		let color = income ? '#08775D' : '#B54C13'
		const levels = path(category)
		for (const level of item ? [...levels, item] : levels) {
			if (level.icon) icon = aliases.get(level.icon) || level.icon
			if (/^#[0-9a-f]{6}$/i.test(level.color)) color = level.color
		}
		return { icon, color }
	}
	const order = new Map(categories.map((c, index) => [c.id, index]))
	const sorted = [...categories].sort((a, b) => {
		const type = String(a.type).localeCompare(String(b.type))
		if (type) return type
		const left = path(a)
		const right = path(b)
		for (let i = 0; i < Math.min(left.length, right.length); i++) {
			const diff = order.get(left[i].id)! - order.get(right[i].id)!
			if (diff) return diff
		}
		return left.length - right.length
	})
	function options (name: (c: Data) => string, type?: string) {
		return sorted.filter(c => !type || c.type === type).map(c => ({
			value: c.id, label: path(c).map(name).join(' / '), badge: style(c),
			depth: path(c).length - 1, type: c.type,
		}))
	}
	return { sorted, path, style, options, byId }
}
