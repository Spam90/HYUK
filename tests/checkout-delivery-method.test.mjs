import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isHomeDeliveryMethod } from '../lib/delivery-method.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('detects configured home delivery labels with accents and variants', () => {
  for (const value of [
    'A domicilio',
    'Envío a domicilio',
    'Envio a domicilio',
    'Delivery',
    'Delivery express',
    'Envío',
  ]) {
    assert.equal(isHomeDeliveryMethod(value), true, value);
  }
});

test('does not classify pickup or empty methods as home delivery', () => {
  for (const value of ['Retiro en local', 'Recoger en tienda', '', null, undefined]) {
    assert.equal(isHomeDeliveryMethod(value), false, String(value));
  }
});

test('cart and Stripe checkout use the shared delivery classifier', () => {
  const cart = read('../components/catalog/CartDrawer.jsx');
  const stripe = read('../app/api/checkout/create-preference/route.js');
  assert.match(cart, /isHomeDeliveryMethod\(deliveryMethod\)/);
  assert.match(cart, /Array\.isArray\(settings\?\.theme\?\.deliveryZones\)/);
  assert.match(cart, /!deliveryZones\.length \|\| !deliveryZone/);
  assert.doesNotMatch(cart, /label: 'Zona Centro', fee: 100/);
  assert.match(stripe, /isHomeDeliveryMethod\(order\.delivery_method\)/);
  assert.match(stripe, /Number\(order\.delivery_fee \?\? 0\)/);
  assert.match(stripe, /isHome && !hasDeliveryZone/);
  assert.doesNotMatch(stripe.slice(
    stripe.indexOf('async function recomputeAuthoritativeTotal'),
    stripe.indexOf('/**', stripe.indexOf('async function recomputeAuthoritativeTotal') + 10),
  ), /from\('profiles'\)/);
});

test('checkout core accepts legacy flat product-option entries', () => {
  const core = read('../lib/checkout-core.js');
  assert.match(core, /g\?\.label\s*\?\s*\[g\]/);
});
