import test from 'node:test'
import assert from 'node:assert/strict'
import { ENVIRONMENTS } from '../src/lib/env'
import { storageMode, missingCipher, storageMessage } from '../src/sync/storage-mode'

test('only the staging Expo Go development preview uses isolated preview storage', () => {
	const staging = ENVIRONMENTS.staging.apiUrl
	assert.equal(storageMode(false, false, ENVIRONMENTS.production.apiUrl), 'encrypted')
	assert.equal(storageMode(true, true, staging), 'staging')
	assert.equal(storageMode(false, true, staging), 'encrypted')
	assert.equal(storageMode(true, false, staging), 'encrypted')
	assert.equal(storageMode(true, true, ENVIRONMENTS.production.apiUrl), 'memory')
	assert.equal(storageMode(true, true, staging + '.example.org'), 'memory')
})

test('missing SQLCipher has Arabic recovery guidance without masking other failures', () => {
	const ar = (_en: string, text: string) => text
	assert.match(storageMessage(missingCipher, ar), /لا تمسح/)
	assert.equal(storageMessage('offline', ar), 'offline')
})
