import test from 'node:test';
import assert from 'node:assert/strict';
import { getEffectivePlan, isTrialActive, canUseAiFeature } from '../lib/config/plan-access.mjs';

const NOW = new Date('2026-12-20T12:00:00.000Z');

test('free profile receives Pro only while its trial is active', () => {
  assert.equal(getEffectivePlan({ plan_type: 'free', trial_ends_at: '2026-12-21T12:00:00.000Z' }, NOW), 'pro');
  assert.equal(getEffectivePlan({ plan_type: 'free', trial_ends_at: '2026-12-20T11:59:59.000Z' }, NOW), 'free');
});

test('paid plan remains available for active and trialing subscriptions before expiry', () => {
  for (const subscription_status of ['active', 'trialing']) {
    assert.equal(getEffectivePlan({
      plan_type: 'pro',
      subscription_status,
      plan_expires_at: '2026-12-21T12:00:00.000Z',
    }, NOW), 'pro');
  }
});

test('past_due retains the paid plan during Stripe retry grace', () => {
  assert.equal(getEffectivePlan({
    plan_type: 'starter',
    subscription_status: 'past_due',
    plan_expires_at: '2026-12-19T12:00:00.000Z',
  }, NOW), 'starter');
});

test('canceled, unpaid, incomplete and inactive subscriptions lose paid access', () => {
  for (const subscription_status of ['canceled', 'unpaid', 'incomplete', 'inactive', 'paused']) {
    assert.equal(getEffectivePlan({ plan_type: 'pro', subscription_status }, NOW), 'free');
  }
});

test('expired or malformed paid entitlement dates fail closed', () => {
  assert.equal(getEffectivePlan({ plan_type: 'pro', subscription_status: 'active', plan_expires_at: '2026-12-20T11:00:00.000Z' }, NOW), 'free');
  assert.equal(getEffectivePlan({ plan_type: 'pro', subscription_status: 'active', plan_expires_at: 'not-a-date' }, NOW), 'free');
});

test('unknown plan names never grant paid access', () => {
  assert.equal(getEffectivePlan({ plan_type: 'gold' }, NOW), 'free');
});

test('legacy paid profiles without subscription metadata remain compatible', () => {
  assert.equal(getEffectivePlan({ plan_type: 'Pro' }, NOW), 'pro');
});

test('trial validity rejects missing and malformed dates', () => {
  assert.equal(isTrialActive(null, NOW), false);
  assert.equal(isTrialActive('invalid', NOW), false);
});


test('AI access is Pro/Enterprise only, including an active trial', () => {
  assert.equal(canUseAiFeature({ plan_type: 'starter' }, NOW), false);
  assert.equal(canUseAiFeature({ plan_type: 'starter', subscription_status: 'active' }, NOW), false);
  assert.equal(canUseAiFeature({ plan_type: 'pro' }, NOW), true);
  assert.equal(canUseAiFeature({ plan_type: 'enterprise' }, NOW), true);
  assert.equal(canUseAiFeature({ plan_type: 'free', trial_ends_at: '2026-12-21T12:00:00.000Z' }, NOW), true);
});

test('past_due Starter does not gain Pro-only AI access', () => {
  assert.equal(canUseAiFeature({
    plan_type: 'starter',
    subscription_status: 'past_due',
    plan_expires_at: '2026-12-19T12:00:00.000Z',
  }, NOW), false);
});
