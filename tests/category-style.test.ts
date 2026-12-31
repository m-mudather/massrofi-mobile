import test from 'node:test'
import assert from 'node:assert/strict'
import { categoryTree } from '../src/lib/category-style'

const root = { id: 'food', name: 'طعام', type: 'EXPENSE', icon: 'utensils', color: '#C45C4A' }
const child = { id: 'restaurants', name: 'مطاعم', type: 'EXPENSE', parentId: 'food' }
const income = { id: 'investment', name: 'استثمار', type: 'INCOME', icon: 'trending' }
const tree = categoryTree([child, income, root])

test('the expense picker nests children under their root and excludes income', () => {
	const options = tree.options(c => c.name, 'EXPENSE')
	assert.deepEqual(options.map(o => o.label), ['طعام', 'طعام / مطاعم'])
	assert.equal(options[1].depth, 1)
	assert.equal(tree.path(child).some(c => c.id === root.id), true)
	assert.equal(tree.options(c => c.name, 'INCOME')[0].badge.icon, 'trending-up')
})

test('item, subcategory and root styling cascade independently', () => {
	assert.deepEqual(tree.style(child), { icon: 'restaurant', color: '#C45C4A' })
	const custom = { ...child, icon: 'cafe' }
	const next = categoryTree([custom, root])
	assert.deepEqual(next.style(custom, { id: 'tea', color: '#2563CB' }), { icon: 'cafe', color: '#2563CB' })
	assert.deepEqual(next.style(custom, { id: 'tea', icon: 'pizza', color: null }), { icon: 'pizza', color: root.color })
})

test('missing, cyclic and wrong-type parents cannot break the picker', () => {
	const loop = { ...root, parentId: child.id }
	const mixed = { ...income, parentId: root.id }
	const lookup = categoryTree([loop, child, mixed])
	assert.equal(lookup.path(child).length, 2)
	assert.equal(lookup.path(mixed).length, 1)
	assert.equal(categoryTree([child]).path(child).length, 1)
})
