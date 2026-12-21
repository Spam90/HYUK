import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../supabase/migrations/20240101000022_checkout_validation_hardening.sql', import.meta.url),
  'utf8',
);
const stripeRoute = readFileSync(
  new URL('../app/api/checkout/create-preference/route.js', import.meta.url),
  'utf8',
);
const cartDrawer = readFileSync(
  new URL('../components/catalog/CartDrawer.jsx', import.meta.url),
  'utf8',
);
const sqlRegression = readFileSync(
  new URL('./checkout-validation-migration.sql', import.meta.url),
  'utf8',
);

test('checkout hardening migration is transactional and replaces existing functions', () => {
  assert.match(migration, /^BEGIN;/m);
  assert.match(migration, /^COMMIT;/m);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.orders_price_integrity\(\)/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.create_order_with_items\(/);
});

test('product option validation iterates option groups and their values or choices', () => {
  assert.match(migration, /jsonb_array_elements\(v_opts\)/);
  assert.match(migration, /jsonb_typeof\(v_group -> 'values'\) = 'array'/);
  assert.match(migration, /jsonb_typeof\(v_group -> 'choices'\) = 'array'/);
  assert.match(migration, /jsonb_array_elements\(v_values\)/);
  assert.match(migration, /WHEN v_group \? 'label' THEN jsonb_build_array\(v_group\)/);
  assert.match(migration, /order_option_invalid/);
});

test('order item snapshots use the same grouped and flat option structures', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\._sync_order_items\(p_order_id uuid\)/);
  assert.match(migration, /v_delta := COALESCE\(\(v_option ->> 'priceDelta'\)::numeric, 0\)/);
  assert.match(migration, /IF v_delta IS NULL THEN\s+RAISE EXCEPTION 'order_option_invalid'/);
});

test('delivery orders require a configured zone and server-calculated bounded fee', () => {
  assert.match(migration, /v_zones IS NULL OR jsonb_typeof\(v_zones\) <> 'array'/);
  assert.match(migration, /IF jsonb_array_length\(v_zones\) = 0 THEN/);
  assert.match(migration, /RAISE EXCEPTION 'order_delivery_zone_invalid'/);
  assert.match(migration, /v_fee_text := COALESCE\(v_zone ->> 'fee', v_zone ->> 'price'\)/);
  assert.match(migration, /v_fee > 1000000/);
  assert.match(migration, /NEW\.delivery_fee := v_fee/);
  assert.match(migration, /NEW\.total_amount := v_total/);
});

test('delivery method matching normalizes accented Spanish labels', () => {
  assert.match(migration, /translate\(lower\(btrim\(COALESCE\(NEW\.delivery_method/);
  assert.match(migration, /'áéíóúü', 'aeiouu'/);
});

test('public order RPC bounds request size and customer-supplied text fields', () => {
  assert.match(migration, /octet_length\(p_items::text\) > 65536/);
  for (const limit of ['120', '32', '500', '80', '1000', '64']) {
    assert.ok(migration.includes(`> ${limit}`), `expected a ${limit}-character limit`);
  }
  assert.match(migration, /v_currency !~ '\^\[A-Z\]\{3\}\$'/);
  assert.match(migration, /order_customer_input_invalid/);
});

test('public RPC preserves the existing signature and anon/authenticated execution', () => {
  assert.match(migration, /uuid, jsonb, text, text, text, text, text, text, text, text, text, text/);
  assert.match(migration, /TO anon, authenticated/);
  assert.match(migration, /auth\.uid\(\) IS NOT NULL AND auth\.uid\(\) <> p_store_id/);
});

test('pickup orders cannot inject a delivery zone or fee', () => {
  assert.match(migration, /ELSE\s+-- El navegador no puede añadir una zona o tarifa a retiro\/recogida\.\s+NEW\.delivery_zone := NULL;\s+v_fee := 0;/);
});

test('database validates coupon minimum purchase and percentage bounds atomically', () => {
  assert.match(migration, /RETURNING discount_type, discount_value, min_purchase INTO v_coupon/);
  assert.match(migration, /v_subtotal < COALESCE\(v_coupon\.min_purchase, 0\)/);
  assert.match(migration, /v_coupon\.discount_value > 100/);
  assert.match(migration, /AND code = upper\(btrim\(NEW\.coupon_code\)\)/);
  assert.match(migration, /order_coupon_min_purchase/);
});

test('Stripe uses the discount snapshot stored by the database, not the live coupon row', () => {
  const recompute = stripeRoute.slice(
    stripeRoute.indexOf('async function recomputeAuthoritativeTotal'),
    stripeRoute.indexOf('/**', stripeRoute.indexOf('async function recomputeAuthoritativeTotal') + 10),
  );
  assert.match(recompute, /Number\(order\.discount_amount \?\? 0\)/);
  assert.doesNotMatch(recompute, /from\('coupons'\)/);
  assert.match(stripeRoute, /select\('[^']*discount_amount/);
});

test('cart warns about minimum purchase before attempting checkout', () => {
  assert.match(cartDrawer, /Number\(result\.coupon\.min_purchase\) \|\| 0/);
  assert.match(cartDrawer, /cartTotal < minimumPurchase/);
  assert.match(cartDrawer, /order_coupon_min_purchase|compra mínima/);
});


test('SQL regression requires a dedicated test database and an explicit QA store', () => {
  assert.match(sqlRegression, /current_database\(\) !~ '\(\^\|\[_-\]\)test\(\[_-\]\|\$\)'/);
  assert.match(sqlRegression, /current_setting\('hyuk\.checkout_test_store_id', true\)/);
  assert.match(sqlRegression, /set hyuk\.checkout_test_store_id/);
  assert.doesNotMatch(sqlRegression, /SELECT id INTO v_store FROM public\.profiles ORDER BY id LIMIT 1/);
});

test('SQL regression exits with an error when any assertion fails or is skipped', () => {
  assert.match(sqlRegression, /WHERE outcome LIKE 'FAIL%' OR outcome LIKE 'SKIP%'/);
  assert.match(sqlRegression, /RAISE EXCEPTION 'checkout regression failed/);
  assert.match(sqlRegression, /ROLLBACK;\s*$/);
});
