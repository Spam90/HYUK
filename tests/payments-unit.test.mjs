import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCurrency } from '../lib/payments.js';

test('normalizeCurrency returns lowercase ISO codes accepted by Stripe', () => {
  assert.equal(normalizeCurrency('DOP'), 'dop');
  assert.equal(normalizeCurrency('usd'), 'usd');
  assert.equal(normalizeCurrency(' EUR '), 'eur');
});

test('normalizeCurrency falls back to lowercase USD for unsupported currencies', () => {
  assert.equal(normalizeCurrency('XYZ'), 'usd');
  assert.equal(normalizeCurrency(undefined), 'dop');
});
