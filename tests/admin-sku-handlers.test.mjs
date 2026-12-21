import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkuRouteHandlers } from '../lib/admin-sku-handlers.mjs';
import { parseStock, parsePrice, parseText } from '../lib/sku-validation.mjs';

const OWNER = 'store-owner';
const OTHER = 'other-store';
const PRODUCT = 'product-0001';
const SKU_ID = 'sku-000001';

function harness({ user = { id: OWNER }, products, skus } = {}) {
  const state = {
    products: products || [{ id: PRODUCT, store_id: OWNER, name: 'Test product', price: 100 }],
    product_skus: skus || [{ id: SKU_ID, product_id: PRODUCT, sku: 'TEST-01', stock: 4, active: true, products: { store_id: OWNER, name: 'Test product', price: 100 } }],
    writes: [],
  };
  function from(table) {
    let filters = [];
    let operation = 'read';
    let payload;
    const query = {
      select() { return query; },
      eq(field, value) { filters.push([field, value]); return query; },
      insert(value) { operation = 'insert'; payload = value; return query; },
      update(value) { operation = 'update'; payload = value; return query; },
      delete() { operation = 'delete'; return query; },
      matches(row) { return filters.every(([field, value]) => {
        if (field === 'products.store_id') return row.products?.store_id === value;
        return row[field] === value;
      }); },
      async maybeSingle() { const row = (state[table] || []).find(query.matches); return { data: row || null, error: null }; },
      async single() {
        state.writes.push({ table, operation, payload, filters: [...filters] });
        if (operation === 'insert') {
          const row = { id: 'sku-created', ...payload, products: { store_id: OWNER } };
          state[table].push(row);
          return { data: row, error: null };
        }
        if (operation === 'update') {
          const row = state[table].find(query.matches);
          if (!row) return { data: null, error: new Error('not found') };
          Object.assign(row, payload);
          return { data: row, error: null };
        }
        return { data: null, error: null };
      },
      then(resolve, reject) {
        const rows = (state[table] || []).filter(query.matches);
        return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
      },
      async executeDelete() {
        state.writes.push({ table, operation, filters: [...filters] });
        state[table] = state[table].filter((row) => !query.matches(row));
        return { error: null };
      },
    };
    return query;
  }
  const client = { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  const admin = { from, rpc: async () => ({ data: null, error: null }) };
  // Supabase delete is awaitable directly, unlike .single().
  const originalFrom = admin.from;
  admin.from = (table) => {
    const q = originalFrom(table);
    const originalDelete = q.delete;
    q.delete = () => { originalDelete(); return { eq(field, value) { q.eq(field, value); return this; }, then(resolve, reject) { return q.executeDelete().then(resolve, reject); } }; };
    return q;
  };
  const handlers = createSkuRouteHandlers({
    createClient: () => client,
    createServiceClient: () => admin,
    parseStock, parsePrice, parseText,
  });
  return { handlers, state };
}

const req = (method, body, url = 'http://localhost/api/products/skus') => new Request(url, {
  method,
  headers: { 'Content-Type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

test('SKU POST creates a record only after confirming product ownership', async () => {
  const { handlers, state } = harness();
  const response = await handlers.POST(req('POST', { productId: PRODUCT, sku: 'NEW-01', stock: 3 }));
  assert.equal(response.status, 201);
  assert.equal((await response.json()).sku.sku, 'NEW-01');
  assert.equal(state.writes.length, 1);
  assert.equal(state.writes[0].table, 'product_skus');
});

test('SKU POST rejects a product belonging to another store without writing', async () => {
  const { handlers, state } = harness({ products: [{ id: PRODUCT, store_id: OTHER }] });
  const response = await handlers.POST(req('POST', { productId: PRODUCT, sku: 'CROSS-01' }));
  assert.equal(response.status, 404);
  assert.equal(state.writes.length, 0);
});

test('SKU PUT rejects an SKU owned by another store before update', async () => {
  const { handlers, state } = harness({ skus: [{ id: SKU_ID, product_id: PRODUCT, products: { store_id: OTHER } }] });
  const response = await handlers.PUT(req('PUT', { id: SKU_ID, stock: 10 }));
  assert.equal(response.status, 403);
  assert.equal(state.writes.length, 0);
});

test('SKU DELETE rejects an SKU owned by another store before delete', async () => {
  const { handlers, state } = harness({ skus: [{ id: SKU_ID, product_id: PRODUCT, products: { store_id: OTHER } }] });
  const response = await handlers.DELETE(req('DELETE', undefined, `http://localhost/api/products/skus?id=${SKU_ID}`));
  assert.equal(response.status, 403);
  assert.equal(state.writes.length, 0);
});

test('SKU PUT updates an owned SKU after validating fields', async () => {
  const { handlers, state } = harness();
  const response = await handlers.PUT(req('PUT', { id: SKU_ID, stock: 9, sku: 'UPDATED-01' }));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.sku.stock, 9);
  assert.equal(payload.sku.sku, 'UPDATED-01');
  assert.equal(state.writes.length, 1);
});

test('SKU handlers reject unauthenticated requests before service-role access', async () => {
  const { handlers, state } = harness({ user: null });
  const response = await handlers.POST(req('POST', { productId: PRODUCT, sku: 'NO-AUTH' }));
  assert.equal(response.status, 401);
  assert.equal(state.writes.length, 0);
});


test('SKU GET returns only records belonging to the authenticated store', async () => {
  const { handlers } = harness({ skus: [
    { id: 'mine-0001', product_id: PRODUCT, sku: 'MINE', stock: 2, active: true, products: { store_id: OWNER, name: 'Mine', price: 10 } },
    { id: 'theirs-01', product_id: 'product-other', sku: 'THEIRS', stock: 8, active: true, products: { store_id: OTHER, name: 'Other', price: 20 } },
  ] });
  const response = await handlers.GET(req('GET'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.skus.map((item) => item.id), ['mine-0001']);
});

test('SKU DELETE removes an owned record only after ownership verification', async () => {
  const { handlers, state } = harness();
  const response = await handlers.DELETE(req('DELETE', undefined, `http://localhost/api/products/skus?id=${SKU_ID}`));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(state.product_skus.length, 0);
  assert.equal(state.writes.length, 1);
  assert.equal(state.writes[0].operation, 'delete');
});


test('SKU POST rejects non-boolean active values instead of coercing strings', async () => {
  const { handlers, state } = harness();
  const response = await handlers.POST(req('POST', { productId: PRODUCT, sku: 'BAD-ACTIVE', active: 'false' }));
  assert.equal(response.status, 400);
  assert.equal(state.writes.length, 0);
});

test('SKU PUT rejects non-boolean active values instead of coercing strings', async () => {
  const { handlers, state } = harness();
  const response = await handlers.PUT(req('PUT', { id: SKU_ID, active: 'false' }));
  assert.equal(response.status, 400);
  assert.equal(state.writes.length, 0);
});
