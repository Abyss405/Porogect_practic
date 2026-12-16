import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequestId } from './requestId.js'

test('creates an RFC 4122 UUID v4 when randomUUID is unavailable', () => {
  const cryptoApi = {
    getRandomValues(bytes) {
      bytes.fill(0)
      return bytes
    },
  }

  assert.equal(createRequestId(cryptoApi), '00000000-0000-4000-8000-000000000000')
})

test('uses randomUUID when the browser provides it', () => {
  assert.equal(createRequestId({ randomUUID: () => 'browser-generated-id' }), 'browser-generated-id')
})

test('does not fall back to insecure randomness', () => {
  assert.throws(() => createRequestId({}), /безопасную генерацию идентификатора/i)
})
