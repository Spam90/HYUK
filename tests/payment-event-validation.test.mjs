import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePaymentEventOrderId } from '../lib/payment-event-validation.mjs';

const validOrderId = '8d3f8c2a-7b21-4e5d-9f10-123456789abc';

test('payment event order id accepts a valid UUID', () => {
  assert.equal(normalizePaymentEventOrderId(validOrderId), validOrderId);
});

test('payment event order id trims valid UUID strings', () => {
  assert.equal(normalizePaymentEventOrderId(` ${validOrderId} `), validOrderId);
});

test('payment event order id maps malformed metadata to null', () => {
  for (const value of [undefined, null, '', 'not-a-uuid', '123', {}, 42]) {
    assert.equal(normalizePaymentEventOrderId(value), null);
  }
});
