const PAID_PLANS = new Set(['starter', 'pro', 'enterprise']);
const ACTIVE_SUBSCRIPTION_STATES = new Set(['active', 'trialing', 'past_due']);

export function isTrialActive(trialEndsAt, now = new Date()) {
  if (!trialEndsAt) return false;
  const end = new Date(trialEndsAt);
  return !Number.isNaN(end.getTime()) && end.getTime() > now.getTime();
}

/**
 * Returns the plan that may actually be used right now.
 * Unknown plans and explicitly inactive subscriptions fail closed.
 * Legacy profiles without subscription_status remain compatible.
 */
export function getEffectivePlan(profile = {}, now = new Date()) {
  const raw = String(profile?.plan_type ?? profile?.plan ?? 'free').trim().toLowerCase();
  const plan = raw === 'free' || PAID_PLANS.has(raw) ? raw : 'free';

  if (plan === 'free') {
    return isTrialActive(profile?.trial_ends_at, now) ? 'pro' : 'free';
  }

  const status = String(profile?.subscription_status ?? '').trim().toLowerCase();
  if (status && !ACTIVE_SUBSCRIPTION_STATES.has(status)) return 'free';

  // past_due retains access during Stripe's payment-retry grace period.
  // Other paid states are bounded by the latest known billing/trial expiry.
  if (status !== 'past_due' && profile?.plan_expires_at) {
    const expiry = new Date(profile.plan_expires_at).getTime();
    if (!Number.isFinite(expiry) || expiry <= now.getTime()) return 'free';
  }

  return plan;
}


/** AI generation is a Pro/Enterprise entitlement, not a Starter benefit. */
export function canUseAiFeature(profile = {}, now = new Date()) {
  const plan = getEffectivePlan(profile, now);
  return plan === 'pro' || plan === 'enterprise';
}
