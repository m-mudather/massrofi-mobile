import test from 'node:test'
import assert from 'node:assert/strict'
import { numberEntry, dateEntry } from '../src/lib/number-entry'
import { parseAmount } from '../src/lib/money'

test('numeric keyboard follows currency precision and integer-only fields', () => {
	for (const code of ['SAR', 'EGP', 'KWD']) {
		assert.deepEqual(numberEntry('money', code), { inputMode: 'decimal', keyboardType: 'decimal-pad' })
	}
	assert.equal(numberEntry('money', 'JPY').keyboardType, 'number-pad')
	assert.equal(numberEntry('number', 'EGP', true).inputMode, 'numeric')
	assert.equal(numberEntry('number', 'EGP').inputMode, 'decimal')
	assert.equal(parseAmount('-٢٥٫٥٠', 'EGP', { allowNegative: true }), -25.5)
	assert.throws(() => parseAmount('-٢٥٫٥٠', 'EGP'))
})

test('dates work with digits only and preserve incomplete edits', () => {
	assert.equal(numberEntry('date', 'SAR').keyboardType, 'number-pad')
	assert.equal(dateEntry('٢٠٢٦١٢٣١'), '2026-12-31')
	assert.equal(dateEntry('۲۰۲۶۱۲۳۱'), '2026-12-31')
	assert.equal(dateEntry('2026-12-3'), '2026-12-3')
	assert.equal(dateEntry('2026-12-'), '2026-12')
	assert.equal(dateEntry(''), '')
})
