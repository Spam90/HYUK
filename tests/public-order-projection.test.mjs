import test from 'node:test';
import assert from 'node:assert/strict';
import { projectPublicOrderItems } from '../lib/public-order-projection.mjs';

test('projects order item snapshots to the exact public tracking shape', () => {
  const result = projectPublicOrderItems([
    {
      product_name_snapshot: 'Hamburguesa',
      product_name: 'Nombre anterior',
      quantity: 2,
      unit_price_snapshot: '350.00',
      unit_price: '300.00',
      product_id: 'private-product-id',
      options_snapshot: [{ label: 'Extra queso' }],
      sku_snapshot: { id: 'private-sku-id' },
    },
  ], []);

  assert.deepEqual(result, [{ name: 'Hamburguesa', quantity: 2, price: 350 }]);
});

test('falls back to legacy order JSON only when item snapshots are unavailable', () => {
  const result = projectPublicOrderItems([], [
    { name: 'Pizza', quantity: 1, price: '500', id: 'internal-id', selectedOptions: [] },
  ]);

  assert.deepEqual(result, [{ name: 'Pizza', quantity: 1, price: 500 }]);
});

test('does not fall back to legacy JSON when snapshot rows exist but are invalid', () => {
  const result = projectPublicOrderItems(
    [{ product_name_snapshot: '', quantity: 0, unit_price_snapshot: -5 }],
    [{ name: 'Should not leak', quantity: 1, price: 1 }],
  );
  assert.deepEqual(result, []);
});

test('rejects malformed items and invalid names, quantities or prices', () => {
  const result = projectPublicOrderItems([
    null,
    [],
    { product_name: 'Producto', quantity: 0, unit_price: 10 },
    { product_name: 'Producto', quantity: 1.5, unit_price: 10 },
    { product_name: 'Producto', quantity: 1, unit_price: -1 },
    { product_name: '   ', quantity: 1, unit_price: 10 },
    { product_name: 123, quantity: 1, unit_price: 10 },
  ], null);
  assert.deepEqual(result, []);
});

test('limits public product names and rejects non-array data', () => {
  const result = projectPublicOrderItems(null, [
    { name: 'A'.repeat(250), quantity: 1, price: 20 },
  ]);
  assert.equal(result[0].name.length, 200);
  assert.deepEqual(projectPublicOrderItems({}, {}), []);
});
