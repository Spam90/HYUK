import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20240101000021_restrict_inventory_rpcs.sql', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');

test('inventory mutation RPCs cannot be called directly by client roles', () => {
  for (const fn of ['decrement_order_stock', 'restore_order_stock']) {
    assert.ok(migration.includes('REVOKE ALL ON FUNCTION public.' + fn + '(uuid) FROM PUBLIC, anon, authenticated;'));
    assert.ok(migration.includes('GRANT EXECUTE ON FUNCTION public.' + fn + '(uuid) TO service_role;'));
  }
});

test('migration 21 is embedded in consolidated schema', () => {
  assert.ok(schema.includes(migration.trim()));
});
