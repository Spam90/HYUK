/**
 * Security regression tests for HYUK orders/order_items and customer sync.
 * Run: node --test tests/security-policy-test.mjs
 */
// The internal helper revokes target: PUBLIC, anon, authenticated.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const schema = read('supabase/schema.sql');
const migration13 = read('supabase/migrations/20240101000013_security_hardening.sql');
const migration17 = read('supabase/migrations/20240101000017_orders_transitions.sql');
const migration18 = read('supabase/migrations/20240101000018_idempotent_hardening.sql');
const migration25 = read('supabase/migrations/20261222153915_harden_order_rpc_and_index_inventory_product.sql');
const migration26 = read('supabase/migrations/20261222154152_restrict_order_status_rpc_to_service_role.sql');
const migration27 = read('supabase/migrations/20261222154039_consolidate_catalog_rls_select_policies.sql');
const ordersClient = read('lib/orders.js');
const publicOrdersRoute = read('app/api/orders/route.js');
const adminOrderRoute = read('app/api/orders/[id]/route.js');
const customersClient = read('lib/customers.js');

function policyStatements(sql) {
  const statements = [...sql.matchAll(/CREATE\s+POLICY\b[\s\S]*?;/gi)].map((m) => m[0]);
  return statements.flatMap((statement) => {
    const nameMatch = statement.match(/CREATE\s+POLICY\s+(?:IF\s+NOT\s+EXISTS\s+)?("[^"]+"|[^\s]+)/i);
    const tableMatch = statement.match(/\bON\s+(?:public\.)?(orders|order_items)\b/i);
    if (!nameMatch || !tableMatch) return [];
    const tableIndex = tableMatch.index + tableMatch[0].length;
    return [{
      name: nameMatch[1].replaceAll('"', ''),
      table: tableMatch[1].toLowerCase(),
      body: statement.slice(tableIndex),
    }];
  });
}

test('schema.sql has only owner SELECT policies for orders and order_items', () => {
  const policies = policyStatements(schema);
  assert.deepEqual(
    policies.map((p) => p.table + ':' + p.name).sort(),
    ['order_items:owner_read_order_items_v2', 'orders:owner_read_orders']
  );
  for (const policy of policies) assert.match(policy.body, /FOR\s+SELECT/i);
});

test('migration 18 drops legacy public and direct-write policies', () => {
  assert.match(migration13, /CREATE\s+POLICY\s+owner_update_orders/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+"Public read orders"/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+"Public insert orders"/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+"owners_modify_orders"/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+"owners_insert_orders"/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+"owners_select_orders"/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+"owners_update_orders"/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+owner_insert_orders/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+owner_update_orders/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+owner_delete_orders/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+"public_read_order_items"/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+"service_insert_order_items"/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+"service_update_order_items"/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+"owners_modify_order_items"/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+"owners_select_order_items"/i);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS\s+owner_delete_order_items/i);
});

test('migration 18 leaves only owner-read policies', () => {
  const policies = policyStatements(migration18);
  assert.deepEqual(
    policies.map((p) => p.table + ':' + p.name).sort(),
    ['order_items:owner_read_order_items_v2', 'orders:owner_read_orders']
  );
});

test('table grants deny anon and direct authenticated writes while preserving owner reads', () => {
  for (const sql of [schema, migration18]) {
    assert.match(sql, /REVOKE\s+ALL\s+PRIVILEGES\s+ON\s+TABLE\s+public\.orders\s*,\s*public\.order_items\s+FROM\s+PUBLIC\s*,\s*anon/i);
    assert.match(sql, /REVOKE\s+INSERT\s*,\s*UPDATE\s*,\s*DELETE\s+ON\s+TABLE\s+public\.orders\s*,\s*public\.order_items\s+FROM\s+authenticated/i);
    assert.match(sql, /GRANT\s+SELECT\s+ON\s+TABLE\s+public\.orders\s*,\s*public\.order_items\s+TO\s+authenticated/i);
    assert.match(sql, /GRANT\s+ALL\s+PRIVILEGES\s+ON\s+TABLE\s+public\.orders\s*,\s*public\.order_items\s+TO\s+service_role/i);
  }
});

test('internal helpers cannot be executed by PUBLIC, anon or authenticated', () => {
  assert.match(migration18, /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+public\._sync_order_items\(uuid\)\s+FROM\s+PUBLIC,\s*anon,\s*authenticated/i);
  assert.match(migration18, /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+public\.upsert_customer_from_order\(uuid,\s*text,\s*text,\s*text,\s*numeric\)\s+FROM\s+PUBLIC,\s*anon,\s*authenticated/i);
  assert.match(migration18, /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+public\.sync_customer_from_order\(\)\s+FROM\s+PUBLIC,\s*anon,\s*authenticated/i);
  assert.match(migration17, /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\._sync_order_items\(uuid\)\s+TO\s+authenticated/i);
});

test('historical migration 18 grants checkout RPC before server-side lockdown', () => {
  assert.match(migration18, /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+public\.create_order_with_items[\s\S]*?FROM\s+PUBLIC/i);
  assert.match(migration18, /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.create_order_with_items[\s\S]*?TO\s+anon,\s*authenticated/i);
  assert.match(migration18, /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+public\.set_order_status[\s\S]*?FROM\s+PUBLIC,\s*anon/i);
  assert.match(migration18, /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.set_order_status[\s\S]*?TO\s+authenticated,\s*service_role/i);
  assert.match(migration17, /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.create_order_with_items[\s\S]*?SECURITY\s+DEFINER/i);
  assert.match(migration17, /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.set_order_status[\s\S]*?SECURITY\s+DEFINER/i);
});



test('public order RPCs are service-role only after the server-side checkout migration', () => {
  assert.match(migration25, /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.create_order_with_items[\s\S]*?FROM\s+PUBLIC,\s*anon,\s*authenticated/i);
  assert.match(migration25, /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.create_order_with_items[\s\S]*?TO\s+service_role/i);
  assert.match(migration26, /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.set_order_status[\s\S]*?FROM\s+PUBLIC,\s*anon,\s*authenticated/i);
  assert.match(migration26, /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.set_order_status[\s\S]*?TO\s+service_role/i);
  assert.match(migration25, /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_inventory_movements_product_id/i);
  assert.doesNotMatch(ordersClient, /\.rpc\s*\(\s*['"]create_order_with_items['"]/);
  assert.match(ordersClient, /fetch\(['"]\/api\/orders['"]/);
});

test('order routes require server-side service-role execution after user authorization', () => {
  assert.match(publicOrdersRoute, /const\s+db\s*=\s*createServiceClient\(\)/);
  assert.doesNotMatch(publicOrdersRoute, /createServiceClient\(\)\s*\|\|\s*createClient\(\)/);
  assert.match(publicOrdersRoute, /service_role_missing/);
  assert.match(adminOrderRoute, /createOrderPatchHandler\(\{\s*createClient,\s*createServiceClient,\s*json\s*\}\)/);
  assert.match(ordersClient, /fetch\(['"]\/api\/orders['"]/);
  assert.match(ordersClient, /fetch\(['"]\/api\/orders\//);
});

test('catalog RLS merges public and owner reads without duplicate SELECT policies', () => {
  for (const table of ['categories', 'coupons', 'products', 'product_options', 'product_skus', 'profiles']) {
    assert.match(migration27, new RegExp('CREATE\\s+POLICY\\s+(?:catalog_read_|owner_or_public_read_)\\w*\\s+ON\\s+public\\.' + table, 'i'));
  }
  assert.match(migration27, /CREATE\s+POLICY\s+owner_update_products[\s\S]*?WITH\s+CHECK/i);
  assert.match(migration27, /CREATE\s+POLICY\s+owner_update_profiles[\s\S]*?WITH\s+CHECK/i);
});

test('customer upsert is trigger-bound, not callable from the public client', () => {
  assert.match(schema, /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.sync_customer_from_order\(\)/i);
  assert.match(schema, /CREATE\s+TRIGGER\s+sync_customer_from_order\s+AFTER\s+INSERT\s+ON\s+public\.orders/i);
  assert.match(migration18, /CREATE\s+TRIGGER\s+sync_customer_from_order\s+AFTER\s+INSERT\s+ON\s+public\.orders/i);
  assert.doesNotMatch(ordersClient, /upsertCustomer|upsert_customer_from_order/);
  assert.doesNotMatch(customersClient, /rpc\s*\(\s*['"]upsert_customer_from_order['"]/);
});

test('schema.sql does not grant migration-only functions before they exist', () => {
  assert.doesNotMatch(schema, /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.(?:create_order_with_items|set_order_status|_sync_order_items)/i);
});

test('migration 18 is transactional and idempotent', () => {
  assert.match(migration18, /^BEGIN;/m);
  assert.match(migration18, /^COMMIT;/m);
  assert.match(migration18, /DROP\s+POLICY\s+IF\s+EXISTS/i);
});

test('SQL files do not use unsupported CREATE POLICY IF NOT EXISTS syntax', () => {
  const migrationFiles = readdirSync(resolve(root, 'supabase/migrations'))
    .filter((file) => file.endsWith('.sql'))
    .map((file) => 'supabase/migrations/' + file);
  const sqlFiles = ['supabase/schema.sql', ...migrationFiles];
  for (const file of sqlFiles) {
    assert.doesNotMatch(read(file), /CREATE\s+POLICY\s+IF\s+NOT\s+EXISTS/i, file);
  }
});
