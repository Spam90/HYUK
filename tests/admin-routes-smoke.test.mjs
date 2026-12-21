/**
 * Auth-boundary integration smoke tests for the admin workflows.
 *
 * Run with the local Next.js server already running:
 *   npm run dev
 *   npm run test:admin-smoke
 *
 * These requests deliberately carry NO Supabase session. They verify that
 * unauthenticated clients cannot read admin data or invoke write endpoints.
 * No database mutations are possible from this suite.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const baseUrl = (process.env.HYUK_TEST_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const request = (path, options = {}) => fetch(new URL(path, baseUrl), {
  redirect: 'manual',
  ...options,
  headers: {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...options.headers,
  },
});

async function expectUnauthorized(path, options) {
  const response = await request(path, options);
  assert.equal(response.status, 401, `${options?.method || 'GET'} ${path} must reject requests without a session`);
  const payload = await response.json();
  assert.equal(payload.ok, false);
  assert.equal(typeof payload.error, 'string');
  return response;
}

test('admin Products page redirects unauthenticated users to login', async () => {
  const response = await request('/admin/products');
  assert.equal(response.status, 307);
  assert.match(response.headers.get('location') || '', /\/login\?redirect=/);
});

test('admin Orders page redirects unauthenticated users to login', async () => {
  const response = await request('/admin/orders');
  assert.equal(response.status, 307);
  assert.match(response.headers.get('location') || '', /\/login\?redirect=/);
});

test('Products data endpoints reject unauthenticated reads', async () => {
  await expectUnauthorized('/api/store-data?type=products');
  await expectUnauthorized('/api/store-data?type=categories');
  await expectUnauthorized('/api/store-data?type=skus');
});

test('Orders endpoint rejects unauthenticated list and status changes', async () => {
  const id = '00000000-0000-4000-8000-000000000001';
  await expectUnauthorized('/api/orders');
  await expectUnauthorized(`/api/orders/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'preparing' }),
  });
});

test('SKU CRUD rejects unauthenticated GET, POST, PUT and DELETE', async () => {
  await expectUnauthorized('/api/products/skus');
  await expectUnauthorized('/api/products/skus', {
    method: 'POST',
    body: JSON.stringify({ productId: 'test-product', sku: 'HYUK-E2E-SENTINEL' }),
  });
  await expectUnauthorized('/api/products/skus', {
    method: 'PUT',
    body: JSON.stringify({ id: 'test-sku', stock: 5 }),
  });
  await expectUnauthorized('/api/products/skus?id=test-sku', { method: 'DELETE' });
});
