import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdminProductHandlers } from '../lib/admin-product-handlers.mjs';

const OWNER = 'store-owner';
const OTHER = 'other-store';
const PRODUCT = 'product-0001';
const CATEGORY = 'category-0001';

function harness({ user = { id: OWNER }, products, categories, profile = { id: OWNER, plan_type: 'pro' }, serviceAvailable = true } = {}) {
  const state = {
    products: products || [{ id: PRODUCT, store_id: OWNER, name: 'Existing', price: 10, is_available: true }],
    categories: categories || [{ id: CATEGORY, store_id: OWNER, name: 'Category' }],
    profile,
    writes: [],
    serviceCalls: 0,
    rpcCalls: [],
  };

  function from(table) {
    let filters = [];
    let operation = 'select';
    let payload = null;
    let selected = '*';
    let countMode = false;
    const rows = () => table === 'profiles' ? (state.profile ? [state.profile] : []) : (state[table] || []);
    const matches = (row) => filters.every(([field, value]) => row?.[field] === value);
    const query = {
      select(fields = '*', options = {}) { selected = fields; countMode = options.count === 'exact' && options.head === true; return query; },
      eq(field, value) { filters.push([field, value]); return query; },
      insert(value) { operation = 'insert'; payload = value; return query; },
      update(value) { operation = 'update'; payload = value; return query; },
      delete() { operation = 'delete'; return query; },
      async maybeSingle() {
        const row = rows().find(matches) || null;
        return { data: row, error: null };
      },
      async single() {
        if (operation === 'insert') {
          const row = { id: `${table}-created-${state.writes.length + 1}`, ...payload };
          rows().push(row);
          state.writes.push({ table, operation, payload: { ...payload }, filters: [...filters] });
          return { data: row, error: null };
        }
        if (operation === 'update') {
          const row = rows().find(matches) || null;
          state.writes.push({ table, operation, payload: { ...payload }, filters: [...filters] });
          if (!row) return { data: null, error: { code: 'PGRST116', message: 'No rows' } };
          Object.assign(row, payload);
          return { data: row, error: null };
        }
        return { data: rows().find(matches) || null, error: null };
      },
      then(resolve, reject) {
        if (operation === 'delete') {
          state.writes.push({ table, operation, filters: [...filters] });
          const remaining = rows().filter((row) => !matches(row));
          state[table] = remaining;
          return Promise.resolve({ data: null, error: null }).then(resolve, reject);
        }
        const found = rows().filter(matches);
        return Promise.resolve(countMode
          ? { data: null, count: found.length, error: null }
          : { data: found, error: null }).then(resolve, reject);
      },
    };
    return query;
  }

  const authClient = { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  const admin = {
    from,
    async rpc(name, args) {
      state.rpcCalls.push({ name, args });
      const plan = String(state.profile?.plan_type ?? state.profile?.plan ?? 'free').toLowerCase();
      const trialEnd = state.profile?.trial_ends_at ? Date.parse(state.profile.trial_ends_at) : 0;
      const trialActive = Number.isFinite(trialEnd) && trialEnd > Date.now();
      const count = state.products.filter((product) => product.store_id === args.p_store_id).length;
      if (plan === 'free' && !trialActive && count >= 6) {
        return { data: null, error: { code: 'P0001', message: 'FREE_PRODUCT_LIMIT_REACHED' } };
      }
      const product = {
        id: `products-created-${state.rpcCalls.length}`,
        store_id: args.p_store_id,
        ...args.p_product,
      };
      state.products.push(product);
      return { data: [product], error: null };
    },
  };
  const handlers = createAdminProductHandlers({
    createClient: () => authClient,
    createServiceClient: () => { state.serviceCalls += 1; return serviceAvailable ? admin : null; },
  });
  return { handlers, state };
}

const request = (method, body, url = 'http://localhost/api/admin/products') => new Request(url, {
  method,
  headers: { 'Content-Type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

test('POST creates a product scoped to the authenticated store and maps original_price to compare_at_price', async () => {
  const { handlers, state } = harness();
  const response = await handlers.POST(request('POST', {
    name: 'New item', description: 'Description', price: '125.50', original_price: '150',
    category_id: CATEGORY, is_available: true, is_featured: false,
  }));
  assert.equal(response.status, 201);
  const { product } = await response.json();
  assert.equal(product.store_id, OWNER);
  assert.equal(product.price, 125.5);
  assert.equal(product.compare_at_price, 150);
  assert.equal('original_price' in product, false);
  assert.equal(state.writes.length, 0);
  assert.equal(state.rpcCalls.length, 1);
  assert.equal(state.rpcCalls[0].name, 'create_product_with_plan_limit');
  assert.equal(state.rpcCalls[0].args.p_store_id, OWNER);
  assert.equal(state.rpcCalls[0].args.p_product.name, 'New item');
});

test('POST rejects unauthenticated users before service-role access', async () => {
  const { handlers, state } = harness({ user: null });
  const response = await handlers.POST(request('POST', { name: 'Item', price: 10 }));
  assert.equal(response.status, 401);
  assert.equal(state.serviceCalls, 0);
  assert.equal(state.writes.length, 0);
});

test('POST rejects categories owned by another store without inserting', async () => {
  const { handlers, state } = harness({ categories: [{ id: CATEGORY, store_id: OTHER }] });
  const response = await handlers.POST(request('POST', { name: 'Item', price: 10, category_id: CATEGORY }));
  assert.equal(response.status, 404);
  assert.equal(state.writes.length, 0);
});

test('POST enforces the Free plan product limit on the server', async () => {
  const products = Array.from({ length: 6 }, (_, i) => ({ id: `p-${i}`, store_id: OWNER }));
  const { handlers, state } = harness({ products, profile: { id: OWNER, plan_type: 'free', trial_ends_at: null } });
  const response = await handlers.POST(request('POST', { name: 'Seventh', price: 10 }));
  assert.equal(response.status, 403);
  assert.equal(state.writes.length, 0);
  assert.equal(state.rpcCalls.length, 1);
});

test('POST permits a Free account with an active trial', async () => {
  const products = Array.from({ length: 6 }, (_, i) => ({ id: `p-${i}`, store_id: OWNER }));
  const { handlers, state } = harness({ products, profile: { id: OWNER, plan_type: 'free', trial_ends_at: new Date(Date.now() + 86400000).toISOString() } });
  const response = await handlers.POST(request('POST', { name: 'Trial product', price: 10 }));
  assert.equal(response.status, 201);
  assert.equal(state.rpcCalls.length, 1);
});

test('POST maps the atomic database limit error to HTTP 403', async () => {
  const products = Array.from({ length: 6 }, (_, i) => ({ id: `p-${i}`, store_id: OWNER }));
  const { handlers, state } = harness({ products, profile: { id: OWNER, plan_type: 'free', trial_ends_at: null } });
  const response = await handlers.POST(request('POST', { name: 'Seventh', price: 10 }));
  assert.equal(response.status, 403);
  assert.equal(state.rpcCalls.length, 1);
  assert.equal(state.writes.length, 0);
});

test('POST rejects empty, null and boolean prices instead of coercing them to numbers', async () => {
  for (const price of [null, '', '   ', true, false]) {
    const { handlers, state } = harness();
    const response = await handlers.POST(request('POST', { name: 'Invalid price', price }));
    assert.equal(response.status, 400, `price ${JSON.stringify(price)} must be rejected`);
    assert.equal(state.rpcCalls.length, 0);
  }
});

test('POST rejects invalid compare-at and flash-sale price types', async () => {
  for (const field of ['original_price', 'flash_sale_price']) {
    for (const value of [true, false, '   ']) {
      const { handlers, state } = harness();
      const response = await handlers.POST(request('POST', {
        name: 'Invalid secondary price',
        price: 10,
        [field]: value,
        ...(field === 'flash_sale_price' ? { flash_sale_end: '2030-01-01T00:00:00.000Z' } : {}),
      }));
      assert.equal(response.status, 400);
      assert.equal(state.rpcCalls.length, 0);
    }
  }
});

test('POST rejects invalid prices, unknown fields and invalid data types', async () => {
  for (const body of [
    { name: 'Item', price: '10abc' },
    { name: 'Item', price: -1 },
    { name: 'Item', price: 10, store_id: OTHER },
    { name: 'Item', price: 10, is_available: 'yes' },
    { name: 'Item', price: 10, untrusted_column: true },
  ]) {
    const { handlers, state } = harness();
    const response = await handlers.POST(request('POST', body));
    assert.equal(response.status, 400);
    assert.equal(state.writes.length, 0);
  }
});

test('PATCH updates an owned product and includes store_id in the write filter', async () => {
  const { handlers, state } = harness();
  const response = await handlers.PATCH(request('PATCH', { id: PRODUCT, name: 'Renamed', is_available: false }));
  assert.equal(response.status, 200);
  const { product } = await response.json();
  assert.equal(product.name, 'Renamed');
  assert.equal(product.is_available, false);
  assert.deepEqual(state.writes[0].filters, [['id', PRODUCT], ['store_id', OWNER]]);
});

test('PATCH cannot update another store product', async () => {
  const { handlers, state } = harness({ products: [{ id: PRODUCT, store_id: OTHER, name: 'Foreign' }] });
  const response = await handlers.PATCH(request('PATCH', { id: PRODUCT, name: 'Hijacked' }));
  assert.equal(response.status, 404);
  assert.equal(state.writes.length, 0);
});

test('PATCH rejects an empty update and invalid availability type', async () => {
  const { handlers, state } = harness();
  const empty = await handlers.PATCH(request('PATCH', { id: PRODUCT }));
  const invalid = await handlers.PATCH(request('PATCH', { id: PRODUCT, is_available: 'false' }));
  assert.equal(empty.status, 400);
  assert.equal(invalid.status, 400);
  assert.equal(state.writes.length, 0);
});

test('DELETE removes only a product belonging to the authenticated store', async () => {
  const { handlers, state } = harness();
  const response = await handlers.DELETE(request('DELETE', undefined, `http://localhost/api/admin/products?id=${PRODUCT}`));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(state.products.length, 0);
  assert.deepEqual(state.writes[0].filters, [['id', PRODUCT], ['store_id', OWNER]]);
});

test('DELETE rejects another store product without deleting', async () => {
  const { handlers, state } = harness({ products: [{ id: PRODUCT, store_id: OTHER }] });
  const response = await handlers.DELETE(request('DELETE', undefined, `http://localhost/api/admin/products?id=${PRODUCT}`));
  assert.equal(response.status, 404);
  assert.equal(state.products.length, 1);
  assert.equal(state.writes.length, 0);
});

test('handlers return 503 when the service client is unavailable', async () => {
  const { handlers } = harness({ serviceAvailable: false });
  const response = await handlers.POST(request('POST', { name: 'Item', price: 10 }));
  assert.equal(response.status, 503);
});

test('POST blocks a canceled paid plan at the Free product limit before the RPC', async () => {
  const products = Array.from({ length: 6 }, (_, i) => ({ id: `p-${i}`, store_id: OWNER }));
  const { handlers, state } = harness({
    products,
    profile: { id: OWNER, plan_type: 'pro', subscription_status: 'canceled' },
  });
  const response = await handlers.POST(request('POST', { name: 'After cancellation', price: 10 }));
  assert.equal(response.status, 403);
  assert.equal(state.rpcCalls.length, 0);
});

test('POST blocks an expired paid plan at the Free product limit before the RPC', async () => {
  const products = Array.from({ length: 6 }, (_, i) => ({ id: `p-${i}`, store_id: OWNER }));
  const { handlers, state } = harness({
    products,
    profile: {
      id: OWNER,
      plan_type: 'pro',
      subscription_status: 'active',
      plan_expires_at: new Date(Date.now() - 60000).toISOString(),
    },
  });
  const response = await handlers.POST(request('POST', { name: 'After expiry', price: 10 }));
  assert.equal(response.status, 403);
  assert.equal(state.rpcCalls.length, 0);
});
