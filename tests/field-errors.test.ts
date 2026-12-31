import assert from 'node:assert/strict'
import test from 'node:test'
import { FieldError, fieldMessages, firstInvalid } from '../src/lib/field-errors'

test('local validation points to a visible field and preserves general failures', () => {
	const error = new FieldError('amount', 'Over balance')
	assert.deepEqual(fieldMessages(error, ['amount']), { amount: 'Over balance' })
	assert.deepEqual(fieldMessages(error, ['note']), {})
	assert.deepEqual(fieldMessages(new Error('Offline'), ['amount']), {})
})

test('API errors use the first readable message for each visible input', () => {
	const error = { body: { details: { fieldErrors: {
		email: ['', 'Invalid email'], password: ['Too short', 'Invalid'], hidden: ['Unrelated'], code: [null],
	} } } }
	assert.deepEqual(fieldMessages(error, ['email', 'password', 'code']), {
		email: 'Invalid email', password: 'Too short',
	})
})

test('focus follows visible control order and can repeat on every save', () => {
	const order = ['account', 'amount', 'date']
	const errors = { hidden: 'Unavailable', date: 'Invalid', amount: 'Required' }
	const request = firstInvalid(order, errors)
	assert.equal(request?.key, 'amount')
	assert.notEqual(firstInvalid(order, errors), request)
	assert.equal(firstInvalid(order, { ...errors, amount: '' })?.key, 'date')
	assert.equal(firstInvalid(order, { hidden: 'Unavailable' }), undefined)
})
