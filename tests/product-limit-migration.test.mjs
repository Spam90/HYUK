import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../supabase/migrations/20240101000019_atomic_free_product_limit.sql', import.meta.url),
  'utf8',
);

test('atomic product creation locks the store profile before counting products', () => {
  const lock = migration.indexOf('FOR UPDATE');
  const count = migration.indexOf('SELECT count(*) INTO v_product_count');
  const insert = migration.indexOf('INSERT INTO public.products');
  assert.ok(lock >= 0 && count > lock && insert > count);
});

test('atomic product creation enforces the six-product Free limit and active trial exception', () => {
  assert.match(migration, /v_effective_plan = 'free'/);
  assert.match(migration, /v_trial_ends_at IS NULL OR v_trial_ends_at <= now\(\)/);
  assert.match(migration, /v_product_count >= 6/);
  assert.match(migration, /FREE_PRODUCT_LIMIT_REACHED/);
});

test('direct product inserts are revoked from client roles and RPC is service-role only', () => {
  assert.match(migration, /REVOKE INSERT ON TABLE public\.products FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /DROP POLICY IF EXISTS \"Owner insert products\" ON public\.products/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.create_product_with_plan_limit\(UUID, JSONB\)[\s\S]*FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.create_product_with_plan_limit\(UUID, JSONB\)[\s\S]*TO service_role/);
});
