import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrderPatchHandler } from '../lib/admin-order-handler.mjs';

const ORDER_ID = '00000000-0000-4000-8000-000000000001';
const STORE_ID = 'store-owner-1';

function makeHarness({ user = { id: STORE_ID }, owned = true, serviceAvailable = true, rpcData = { ok: true, order: { id: ORDER_ID, status: 'preparing' } }, rpcError = null } = {}) {
  const calls = { rpc: [], ownership: [] };
  const client = {
    auth: { getUser: async () => ({ data: { user }, error: null }) },
  };
  const admin = {
    from(table) {
      assert.equal(table, 'orders');
      const filters = {};
      const query = {
        select(fields) { assert.equal(fields, 'id'); return query; },
        eq(column, value) { filters[column] = value; return query; },
        maybeSingle: async () => {
          calls.ownership.push({ ...filters });
          return { data: owned && filters.store_id === user?.id && filters.id === ORDER_ID ? { id: ORDER_ID } : null, error: null };
        },
      };
      return query;
    },
    rpc: async (name, args) => {
      calls.rpc.push({ name, args });
      return { data: rpcData, error: rpcError };
    },
  };
  const handler = createOrderPatchHandler({
    createClient: () => client,
    createServiceClient: () => serviceAvailable ? admin : null,
    json: (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
  });
  return { handler, calls };
}

async function invoke(handler, status = 'preparing', id = ORDER_ID) {
  return handler(new Request('http://localhost/api/orders/' + id, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }),
  }), { params: { id } });
}

 test('authenticated owner changes order status through the transactional RPC', async () => {
  const { handler, calls } = makeHarness();
  const response = await invoke(handler);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, order: { id: ORDER_ID, status: 'preparing' } });
  assert.deepEqual(calls.rpc, [{ name: 'set_order_status', args: { p_order_id: ORDER_ID, p_new_status: 'preparing' } }]);
  assert.deepEqual(calls.ownership, [{ id: ORDER_ID, store_id: STORE_ID }]);
});

test('unauthenticated requests cannot query or mutate orders', async () => {
  const { handler, calls } = makeHarness({ user: null });
  const response = await invoke(handler);
  assert.equal(response.status, 401);
  assert.equal(calls.ownership.length, 0);
  assert.equal(calls.rpc.length, 0);
});

test('a foreign or missing order is rejected before the RPC', async () => {
  const { handler, calls } = makeHarness({ owned: false });
  const response = await invoke(handler);
  assert.equal(response.status, 404);
  assert.equal(calls.rpc.length, 0);
  assert.equal(calls.ownership[0].store_id, STORE_ID);
});

test('invalid status is rejected before database access', async () => {
  const { handler, calls } = makeHarness();
  const response = await invoke(handler, 'shipped');
  assert.equal(response.status, 400);
  assert.equal(calls.ownership.length, 0);
  assert.equal(calls.rpc.length, 0);
});

test('business-rule and stock failures preserve their HTTP conflict response', async () => {
  const { handler } = makeHarness({ rpcData: { ok: false, error: 'order_insufficient_stock' } });
  const response = await invoke(handler);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'order_insufficient_stock');
});

test('database errors are sanitized as HTTP 500', async () => {
  const { handler } = makeHarness({ rpcError: new Error('private database detail') });
  const response = await invoke(handler);
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { ok: false, error: 'Error interno al actualizar el pedido' });
});


test('service-role client is required after user authentication', async () => {
  const { handler, calls } = makeHarness({ serviceAvailable: false });
  const response = await invoke(handler);
  assert.equal(response.status, 503);
  assert.equal(calls.ownership.length, 0);
  assert.equal(calls.rpc.length, 0);
});
