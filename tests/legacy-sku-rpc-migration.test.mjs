import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migrationPath = new URL('../supabase/migrations/20240101000020_restrict_legacy_sku_rpc.sql', import.meta.url);
const schemaPath = new URL('../supabase/schema.sql', import.meta.url);
const migration = readFileSync(migrationPath, 'utf8');
const schema = readFileSync(schemaPath, 'utf8');

test('legacy SECURITY DEFINER SKU RPC is no longer executable by client roles', () => {
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.decrement_sku_stock\(uuid, integer\)\s+FROM PUBLIC, anon, authenticated;/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.decrement_sku_stock\(uuid, integer\)\s+TO service_role;/i);
});

test('migration 20 is included in the consolidated schema', () => {
  assert.ok(schema.includes(migration.trim()));
});
