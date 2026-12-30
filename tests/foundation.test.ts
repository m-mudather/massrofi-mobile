import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
	ar,
	en,
	getDirection,
	isolateLtr,
	resolveLocale,
} from '../src/i18n/translations'
import { ENVIRONMENTS, resolveEnvironment } from '../src/lib/env'

function readJson (path: string) {
	return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
}

test('Arabic and English provide the same complete translations', () => {
	assert.deepEqual(Object.keys(ar).sort(), Object.keys(en).sort())
	for (const value of [...Object.values(ar), ...Object.values(en)]) {
		assert.ok(value.trim().length > 0)
	}
})

test('language selection respects saved and device preferences', () => {
	assert.equal(resolveLocale('en', 'ar'), 'en')
	assert.equal(resolveLocale('ar', 'en'), 'ar')
	assert.equal(resolveLocale(null, 'en'), 'en')
	assert.equal(resolveLocale(null, 'fr'), 'ar')
	assert.equal(resolveLocale('invalid'), 'ar')
	assert.equal(getDirection('ar'), 'rtl')
	assert.equal(getDirection('en'), 'ltr')
})

test('numeric values are isolated for bidirectional text', () => {
	assert.equal(isolateLtr('-25.50 SAR'), '\u2066-25.50 SAR\u2069')
})

test('environment URLs use the appropriate defaults and overrides', () => {
	assert.deepEqual(
		resolveEnvironment(undefined, undefined, true),
		ENVIRONMENTS.staging,
	)
	assert.deepEqual(resolveEnvironment(), ENVIRONMENTS.production)
	assert.deepEqual(
		resolveEnvironment('http://localhost:4000/', 'http://localhost:3000/'),
		{ apiUrl: 'http://localhost:4000', webUrl: 'http://localhost:3000' },
	)
})

test('build profiles separate staging and production', () => {
	const eas = readJson('../eas.json')
	for (const name of ['development', 'preview']) {
		assert.equal(
			eas.build[name].env.EXPO_PUBLIC_API_URL,
			ENVIRONMENTS.staging.apiUrl,
		)
	}
	assert.equal(
		eas.build.production.env.EXPO_PUBLIC_API_URL,
		ENVIRONMENTS.production.apiUrl,
	)
	assert.equal(eas.build.production.android.buildType, 'app-bundle')
})
