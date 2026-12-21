import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CHECKOUT_BODY_BYTES,
  parseCheckoutRequest,
  readBoundedCheckoutBody,
} from '../lib/checkout-request-validation.mjs';
import { readFileSync } from 'node:fs';

const checkoutRoute = readFileSync(
  new URL('../app/api/checkout/create-preference/route.js', import.meta.url),
  'utf8',
);
const cartDrawer = readFileSync(
  new URL('../components/catalog/CartDrawer.jsx', import.meta.url),
  'utf8',
);

const STORE_ID = '00000000-0000-4000-8000-000000000001';
const ORDER_ID = '00000000-0000-4000-8000-000000000002';

test('accepts a payment checkout and keeps only validated fields', () => {
  const result = parseCheckoutRequest(JSON.stringify({
    mode: 'payment',
    storeId: STORE_ID,
    orderId: ORDER_ID,
    description: 'Pedido QA',
    currency: 'dop',
    customer: {
      name: ' Cliente ',
      phone: '+1 809 555 0101',
      email: 'cliente@example.com',
      address: 'Dirección QA',
      notes: 'Sin cebolla',
    },
    total: 0.01,
    priceId: 'attacker-controlled',
    successUrl: 'https://evil.example',
  }));

  assert.deepEqual(result, {
    ok: true,
    value: {
      mode: 'payment',
      storeId: STORE_ID,
      orderId: ORDER_ID,
      description: 'Pedido QA',
      priceTier: 'pro',
      currency: 'DOP',
      customer: {
        name: 'Cliente',
        phone: '+1 809 555 0101',
        email: 'cliente@example.com',
        address: 'Dirección QA',
        notes: 'Sin cebolla',
      },
    },
  });
});

test('accepts subscription mode without public order identifiers', () => {
  const result = parseCheckoutRequest(JSON.stringify({
    mode: 'subscription',
    priceTier: 'pro',
  }));
  assert.equal(result.ok, true);
  assert.equal(result.value.mode, 'subscription');
  assert.equal(result.value.orderId, null);
});

test('rejects malformed JSON, arrays, primitives and unsupported modes', () => {
  for (const raw of ['{', '[]', 'null', '42', '"text"', JSON.stringify({ mode: 'refund' })]) {
    assert.equal(parseCheckoutRequest(raw).ok, false, raw);
  }
});

test('requires a valid order UUID for payment and validates optional store UUID', () => {
  assert.equal(parseCheckoutRequest(JSON.stringify({})).error, 'order_id_required');
  assert.equal(parseCheckoutRequest(JSON.stringify({ orderId: 'not-a-uuid' })).error, 'order_id_invalid');
  assert.equal(parseCheckoutRequest(JSON.stringify({
    orderId: ORDER_ID,
    storeId: 'not-a-uuid',
  })).error, 'store_id_invalid');
});

test('validates email, currency and customer object shape', () => {
  assert.equal(parseCheckoutRequest(JSON.stringify({
    orderId: ORDER_ID,
    customer: { email: 'not-an-email' },
  })).error, 'customer_email_invalid');
  assert.equal(parseCheckoutRequest(JSON.stringify({
    orderId: ORDER_ID,
    currency: '123',
  })).error, 'currency_invalid');
  assert.equal(parseCheckoutRequest(JSON.stringify({
    orderId: ORDER_ID,
    customer: [],
  })).error, 'customer_invalid');
});

test('bounds customer and description fields', () => {
  assert.equal(parseCheckoutRequest(JSON.stringify({
    orderId: ORDER_ID,
    description: 'x'.repeat(121),
  })).error, 'description_too_long');
  assert.equal(parseCheckoutRequest(JSON.stringify({
    orderId: ORDER_ID,
    customer: { name: 'x'.repeat(121) },
  })).error, 'customer_name_too_long');
  assert.equal(parseCheckoutRequest(JSON.stringify({
    orderId: ORDER_ID,
    customer: { phone: 123 },
  })).error, 'customer_phone_invalid');
  assert.equal(parseCheckoutRequest(JSON.stringify({
    orderId: ORDER_ID,
    customer: { notes: 'x'.repeat(1001) },
  })).error, 'customer_notes_too_long');
});

test('rejects overlong fields before checkout', () => {
  assert.equal(
    parseCheckoutRequest(JSON.stringify({
      orderId: ORDER_ID,
      customer: { notes: 'x'.repeat(MAX_CHECKOUT_BODY_BYTES) },
    })).error,
    'customer_notes_too_long',
  );
});

test('reads bounded JSON request streams and cancels oversized streams', async () => {
  const body = JSON.stringify({ orderId: ORDER_ID });
  const validRequest = new Request('http://localhost/api/checkout', {
    method: 'POST',
    body,
  });
  assert.equal(await readBoundedCheckoutBody(validRequest), body);

  const oversizedRequest = new Request('http://localhost/api/checkout', {
    method: 'POST',
    body: 'x'.repeat(MAX_CHECKOUT_BODY_BYTES + 1),
  });
  assert.equal(await readBoundedCheckoutBody(oversizedRequest), null);

  const declaredOversizedRequest = new Request('http://localhost/api/checkout', {
    method: 'POST',
    headers: { 'content-length': String(MAX_CHECKOUT_BODY_BYTES + 1) },
    body: '{}',
  });
  assert.equal(await readBoundedCheckoutBody(declaredOversizedRequest), null);
});

test('Stripe route parses a bounded stream and rejects oversized requests', () => {
  assert.match(checkoutRoute, /readBoundedCheckoutBody\(req\)/);
  assert.match(checkoutRoute, /MAX_CHECKOUT_BODY_BYTES/);
  assert.match(checkoutRoute, /request_too_large/);
  assert.match(checkoutRoute, /parseCheckoutRequest\(rawBody\)/);
  assert.doesNotMatch(checkoutRoute, /await req\.json\(\)/);
});

test('cart does not send ignored client prices or full item data to Stripe', () => {
  const requestBlock = cartDrawer.slice(
    cartDrawer.indexOf("fetch('/api/checkout/create-preference'"),
    cartDrawer.indexOf('const json = await res.json()', cartDrawer.indexOf("fetch('/api/checkout/create-preference'")),
  );
  assert.doesNotMatch(requestBlock, /items:\s*cartItems/);
  assert.doesNotMatch(requestBlock, /total:\s*totalWithDelivery/);
  assert.doesNotMatch(requestBlock, /successUrl|cancelUrl/);
  assert.match(requestBlock, /slice\(0, 120\)/);
});
