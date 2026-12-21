import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ANALYTICS_BODY_BYTES, parseAnalyticsPayload, readBoundedAnalyticsBody } from '../lib/analytics-validation.mjs';

const STORE_ID = '00000000-0000-4000-8000-000000000001';

function payload(overrides = {}) {
  return JSON.stringify({ storeId: STORE_ID, event: 'page_view', ...overrides });
}

test('accepts a valid analytics event and normalizes optional fields', () => {
  assert.deepEqual(parseAnalyticsPayload(payload()), {
    ok: true,
    value: { storeId: STORE_ID, event: 'page_view', sessionId: null, metadata: {} },
  });
});

test('rejects malformed JSON and non-object payloads', () => {
  assert.equal(parseAnalyticsPayload('{').ok, false);
  assert.equal(parseAnalyticsPayload('[]').ok, false);
  assert.equal(parseAnalyticsPayload('null').ok, false);
});

test('rejects invalid store IDs and unsupported events', () => {
  assert.equal(parseAnalyticsPayload(payload({ storeId: 'not-a-uuid' })).ok, false);
  assert.equal(parseAnalyticsPayload(payload({ event: 'arbitrary_event' })).ok, false);
});

test('rejects oversized request bodies', () => {
  assert.equal(parseAnalyticsPayload(' '.repeat(MAX_ANALYTICS_BODY_BYTES + 1)).ok, false);
});

test('rejects oversized session identifiers and metadata', () => {
  assert.equal(parseAnalyticsPayload(payload({ sessionId: 'x'.repeat(129) })).ok, false);
  assert.equal(parseAnalyticsPayload(payload({ metadata: { data: 'x'.repeat(4096) } })).ok, false);
});

test('rejects array metadata and non-string session identifiers', () => {
  assert.equal(parseAnalyticsPayload(payload({ metadata: [] })).ok, false);
  assert.equal(parseAnalyticsPayload(payload({ sessionId: 42 })).ok, false);
});

test('accepts bounded metadata objects', () => {
  const result = parseAnalyticsPayload(payload({ metadata: { productId: 'sku-1', quantity: 2 } }));
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.metadata, { productId: 'sku-1', quantity: 2 });
});


test('reads bounded request bodies and rejects oversized streamed bodies', async () => {
  const validRequest = new Request('http://localhost', {
    method: 'POST',
    body: payload(),
    headers: { 'content-type': 'application/json' },
  });
  assert.equal(await readBoundedAnalyticsBody(validRequest), payload());

  const oversizedRequest = new Request('http://localhost', {
    method: 'POST',
    body: 'x'.repeat(MAX_ANALYTICS_BODY_BYTES + 1),
  });
  assert.equal(await readBoundedAnalyticsBody(oversizedRequest), null);
});
