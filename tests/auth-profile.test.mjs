import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureProfileForUser } from '../lib/auth/ensure-profile.mjs';

function mockClient({ existing = null, readError = null, insertError = null } = {}) {
  const calls = { selects: 0, inserts: [] };
  const client = {
    from(table) {
      assert.equal(table, 'profiles');
      return {
        select(columns) {
          assert.equal(columns, 'id, slug, business_name');
          return {
            eq(column, value) {
              assert.equal(column, 'id');
              calls.selects += 1;
              assert.ok(value);
              return { maybeSingle: async () => ({ data: existing, error: readError }) };
            },
          };
        },
        insert: async (row) => {
          calls.inserts.push(row);
          return { error: insertError };
        },
      };
    },
  };
  return { client, calls };
}

const user = {
  id: 'user-123',
  email: 'owner@example.com',
  user_metadata: { full_name: 'Store Owner' },
};

test('completed profile is preserved without an insert', async () => {
  const { client, calls } = mockClient({ existing: { id: user.id, slug: 'store', business_name: 'Store' } });
  assert.deepEqual(await ensureProfileForUser(client, user), { created: false, needsOnboarding: false });
  assert.equal(calls.selects, 1);
  assert.equal(calls.inserts.length, 0);
});

test('profile without store details is sent to onboarding', async () => {
  const { client } = mockClient({ existing: { id: user.id, slug: null, business_name: null } });
  assert.deepEqual(await ensureProfileForUser(client, user), { created: false, needsOnboarding: true });
});

test('missing profile is created with the free plan and trial', async () => {
  const { client, calls } = mockClient();
  assert.deepEqual(await ensureProfileForUser(client, user), { created: true, needsOnboarding: true });
  assert.equal(calls.inserts.length, 1);
  assert.equal(calls.inserts[0].id, user.id);
  assert.equal(calls.inserts[0].email, user.email);
  assert.equal(calls.inserts[0].full_name, 'Store Owner');
  assert.equal(calls.inserts[0].plan_type, 'free');
  assert.deepEqual(calls.inserts[0].settings, {});
  assert.ok(Date.parse(calls.inserts[0].trial_ends_at) > Date.now());
});

test('a concurrent duplicate insert is treated as already created', async () => {
  const { client } = mockClient({ insertError: { code: '23505', message: 'duplicate key' } });
  assert.deepEqual(await ensureProfileForUser(client, user), { created: false, needsOnboarding: true });
});

test('profile read failures are surfaced', async () => {
  const { client } = mockClient({ readError: { message: 'database unavailable' } });
  await assert.rejects(() => ensureProfileForUser(client, user), /database unavailable/);
});

test('profile insert failures are surfaced', async () => {
  const { client } = mockClient({ insertError: { code: '42501', message: 'row-level security denied' } });
  await assert.rejects(() => ensureProfileForUser(client, user), /row-level security denied/);
});
