import test from 'node:test';
import assert from 'node:assert/strict';
import { getDateKeyInTimeZone } from '../lib/date-key.mjs';

test('uses the calendar date in the selected timezone, not UTC', () => {
  assert.equal(
    getDateKeyInTimeZone('2026-12-26T02:30:00.000Z', 'America/Santo_Domingo'),
    '2026-12-25',
  );
});

test('handles timestamps on either side of local midnight', () => {
  assert.equal(getDateKeyInTimeZone('2026-12-26T03:59:59.000Z', 'America/Santo_Domingo'), '2026-12-25');
  assert.equal(getDateKeyInTimeZone('2026-12-26T04:00:00.000Z', 'America/Santo_Domingo'), '2026-12-26');
});

test('returns null for invalid timestamps', () => {
  assert.equal(getDateKeyInTimeZone('not-a-date', 'America/Santo_Domingo'), null);
});
