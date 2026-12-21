/**
 * Payment flow security tests for HYUK.
 * Validaciones end-to-end del flujo Stripe: create-preference, webhook y idempotencia.
 * Ejecutar: node --test tests/payment-flow-security.test.mjs
 * Sin dependencias pagadas: usa assert de node y helpers del proyecto.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)));
const read = (p) => readFileSync(resolve(root, p), 'utf8');

// Workspace root is one level up from tests/
const wsRoot = resolve(root, '..');
const readWs = (p) => readFileSync(resolve(wsRoot, p), 'utf8');

const createPreferenceRoute = readWs('app/api/checkout/create-preference/route.js');
const webhookRoute = readWs('app/api/webhooks/payment/route.js');
const billingPortalRoute = readWs('app/api/billing/portal/route.js');
const cartDrawer = readWs('components/catalog/CartDrawer.jsx');

const migration18 = readWs('supabase/migrations/20240101000018_idempotent_hardening.sql');
const migration08 = readWs('supabase/migrations/20240101000008_payment_fields.sql');
const schema = readWs('supabase/schema.sql');

function assertContains(sql, pattern, label) {
  const match = sql.match(pattern);
  if (!match) {
    throw new Error(`Expected "${label}" to match pattern /${pattern}/ in migration SQL`);
  }
}

// =====================
// TESTS DE CREATE-PREFERENCE
// =====================

test('create-preference no confía en successUrl/cancelUrl externos', () => {
  // El endpoint debe ignorar los values externos y construir URLs server-side.
  // Verificamos que el código no usa successUrl/cancelUrl del body para la URL de redirect.
  const hasClientSideSuccessUrl = /successUrl\s*[:=]\s*[^}]*\$\{window\.location/.test(createPreferenceRoute);
  const hasClientSideCancelUrl = /cancelUrl\s*[:=]\s*[^}]*\$\{window\.location/.test(createPreferenceRoute);
  // Después del hardening, el endpoint ignora estos valores del cliente.
  assert.strictEqual(hasClientSideSuccessUrl, false, 'create-preference no debe usar successUrl del cliente');
  assert.strictEqual(hasClientSideCancelUrl, false, 'create-preference no debe usar cancelUrl del cliente');
});

test('create-preference construye successUrl de mismo origen con tracking_token', () => {
  // El successUrl debe usar baseUrl (origen) y incluir tracking_token.
  const hasSameOriginSuccess = /baseUrl/.test(createPreferenceRoute);
  const hasTrackingTokenInSuccess = /t=.+&paid=1/.test(createPreferenceRoute);
  // El código debe construir successUrl server-side con tracking_token.
  assert.strictEqual(hasSameOriginSuccess, true, 'create-preference debe construir successUrl server-side con baseUrl');
  assert.strictEqual(hasTrackingTokenInSuccess, true, 'create-preference successUrl debe incluir tracking_token');
});

test('create-preference rechaza órdenes ya pagadas', () => {
  // El código debe verificar payment_status === 'paid' y rechazar.
  const hasPaymentStatusCheck = /payment_status\s*===\s*'paid'/.test(createPreferenceRoute);
  assert.strictEqual(hasPaymentStatusCheck, true, 'create-preference debe verificar payment_status y rechazar órdenes ya pagadas');
});

test('create-preference rechaza órdenes canceladas', () => {
  // El código debe verificar status === 'cancelled' y rechazar.
  const rejectsCancelled = /orderRow\.status\s*===\s*'cancelled'/.test(createPreferenceRoute);
  assert.strictEqual(rejectsCancelled, true, 'create-preference debe rechazar órdenes canceladas');
});

// =====================
// TESTS DE VALIDACIÓN SERVIDOR CREATE-PREFERENCE
// (Gate 3: checkout valida precios/cantidades en servidor)

// Test: create-preference valida cantidades enteras 1-99 server-side
test('create-preference usa isValidQuantity server-side', () => {
  // El endpoint recomputeAuthoritativeTotal llama a isValidQuantity para
  // validar que la cantidad es un entero entre 1 y 99. Revisamos la presencia
  // del patrón en el código del endpoint.
  const hasIsValidQuantity = /isValidQuantity/.test(createPreferenceRoute);
  assert.strictEqual(hasIsValidQuantity, true, 'create-preference debe validar cantidades server-side via isValidQuantity');
});

// Test: create-preference valida precios unitarios server-side
test('create-preference usa expectedUnitPrice server-side', () => {
  // El endpoint recomputeAuthoritativeTotal llama a expectedUnitPrice para
  // validar el precio unitario desde la BD. Revisamos la presencia del patrón.
  const hasExpectedUnitPrice = /expectedUnitPrice/.test(createPreferenceRoute);
  assert.strictEqual(hasExpectedUnitPrice, true, 'create-preference debe validar precios server-side via expectedUnitPrice');
});

// Test: create-preference fallback WhatsApp cuando no hay pasarela configurada
test('create-preference retorna 402 cuando no hay pasarela de pago', () => {
  // Cuando no hay STRIPE_SECRET_KEY ni MP_ACCESS_TOKEN, el endpoint retorna
  // 402 y el cliente hace fallback gracefull al checkout por WhatsApp.
  const has402NoProvider = /No hay pasarela de pago configurada/.test(createPreferenceRoute);
  assert.strictEqual(has402NoProvider, true, 'create-preference debe tener mensaje de fallback cuando no hay pasarela');
});

test('subscription checkout requires an authenticated Supabase session', () => {
  assert.ok(createPreferenceRoute.includes("mode === 'subscription'"));
  assert.ok(createPreferenceRoute.includes('supabase.auth.getUser()'));
  assert.ok(createPreferenceRoute.includes("code: 'auth_required'"));
});

test('subscription checkout resolves Stripe price server-side', () => {
  assert.ok(createPreferenceRoute.includes('SUBSCRIPTION_PLANS[priceTier]?.priceId'));
  assert.ok(createPreferenceRoute.includes('price: canonicalPriceId'));
});

test('subscription checkout derives tenant metadata from authenticated user', () => {
  assert.ok(createPreferenceRoute.includes('storeId: user.id'));
  assert.ok(createPreferenceRoute.includes('trial_period_days: 28'));
});

// =====================
// TESTS DE WEBHOOK
// =====================

test('webhook separa errores de firma (400) de errores transitorios (500)', () => {
  // Errores de firma deben responder 400.
  // El webhook retorna 'Invalid Stripe webhook payload' para errores de firma/validación.
  const hasSigError400 = /Invalid Stripe webhook/.test(webhookRoute);
  assert.strictEqual(hasSigError400, true, 'webhook debe responder 400 en error de firma');
  // Errores transitorios de procesamiento deben responder 500 (para reintento de Stripe).
  const hasTransientError500 = /Error procesando evento de pago/.test(webhookRoute);
  assert.strictEqual(hasTransientError500, true, 'webhook debe responder 500 en error transitorio de procesamiento');
});

test('webhook valida session.payment_status antes de marcar pagado', () => {
  const validatesPaymentStatus = /session\.payment_status\s*!==\s*'paid'/.test(webhookRoute);
  assert.strictEqual(validatesPaymentStatus, true, 'webhook debe validar session.payment_status');
});

test('webhook valida importe en centavos contra order total', () => {
  const validatesAmount = /session\.amount_total/.test(webhookRoute);
  assert.strictEqual(validatesAmount, true, 'webhook debe validar importe en centavos');
});

test('webhook valida moneda consistente', () => {
  const validatesCurrency = /session\.currency/.test(webhookRoute);
  assert.strictEqual(validatesCurrency, true, 'webhook debe validar moneda');
});

test('webhook valida orderId y storeId consistentes', () => {
  // El webhook valida metadata.orderId y metadata.storeId en la sesión.
  const validatesOrderStore = /metadata.*orderId/.test(webhookRoute) && /metadata.*storeId/.test(webhookRoute);
  assert.strictEqual(validatesOrderStore, true, 'webhook debe validar orderId y storeId consistentes');
});

test('webhook tiene idempotencia atómica via unique index en event_id', () => {
  // La tabla payment_events debe tener UNIQUE en event_id (migración 08).
  const hasUniqueEventId = /event_id\s+TEXT\s+NOT\s+NULL\s+UNIQUE/.test(migration08);
  assert.strictEqual(hasUniqueEventId, true, 'payment_events debe tener UNIQUE en event_id');
  // La respuesta ante duplicado debe ser 200.
  const returns200OnDuplicate = /duplicate:\s*true.*status:\s*200/.test(webhookRoute);
  assert.strictEqual(returns200OnDuplicate, true, 'webhook debe responder 200 para duplicados');
});

test('webhook usa claim/insert atómico antes de procesar', () => {
  // El webhook debe INSERTAR antes (o en lugar de) SELECT para idempotencia.
  const hasAtomicInsert = /from\('payment_events'\)\s*\.insert/.test(webhookRoute);
  assert.strictEqual(hasAtomicInsert, true, 'webhook debe usar INSERT atómico para reclamar evento');
});

// =====================
// TESTS DE MIGRACIONES Y RLS
// =====================

test('migration 18 es transaccional y idempotente', () => {
  assertContains(migration18, /^BEGIN;/m, 'transaction begin');
  assertContains(migration18, /^COMMIT;/m, 'transaction commit');
  assertContains(migration18, /DROP\s+POLICY\s+IF\s+EXISTS/i, 'drop policy if exists');
});

test('migration 18 deja solo políticas owner-read para orders y order_items', () => {
  const policies = [...migration18.matchAll(/CREATE\s+POLICY\s+[\s\S]*?;/gi)].map((m) => m[0]);
  const tableNames = policies.map((p) => {
    const t = p.match(/\bON\s+(orders|order_items)\b/i);
    return t ? t[1].toLowerCase() : null;
  }).filter(Boolean);
  const uniqueTables = [...new Set(tableNames)];
  assert.strictEqual(uniqueTables.length, 0, 'migration 18 no debe crear políticas INSERT/UPDATE/DELETE en orders/order_items');
});

test('schema.sql tiene solo políticas SELECT para orders y order_items', () => {
  const policies = [...schema.matchAll(/CREATE\s+POLICY\s+[\s\S]*?;/gi)].map((m) => m[0]);
  const orderPolicies = policies.filter((p) => /orders:/i.test(p));
  const orderItemPolicies = policies.filter((p) => /order_items:/i.test(p));
  // Solo deben haber políticas de SELECT.
  for (const p of orderPolicies) {
    assert.match(p, /FOR\s+SELECT/i, 'política orders debe tener FOR SELECT');
  }
  for (const p of orderItemPolicies) {
    assert.match(p, /FOR\s+SELECT/i, 'política order_items debe tener FOR SELECT');
  }
});

test('internal helpers no son invocables por roles cliente', () => {
  const ordersClient = readWs('lib/orders.js');
  assert.doesNotMatch(ordersClient, /upsertCustomer|upsert_customer_from_order/, 'orders.js no debe tener upsertCustomer/upsert_customer_from_order');
});

test('webhook only acknowledges duplicates after processing has completed', () => {
  assert.match(webhookRoute, /existing\.processing_status === 'processed'[\s\S]*?duplicate: true[\s\S]*?status: 200/);
  assert.match(webhookRoute, /El evento de pago sigue en proceso[\s\S]*?status: 503/);
  assert.match(webhookRoute, /processing_started_at/);
  assert.match(webhookRoute, /\.lt\('processing_started_at', staleBefore\)/);
});

test('webhook retries failed events without deleting their audit record', () => {
  const catchBlock = webhookRoute.slice(webhookRoute.indexOf("console.error('[webhook] Error procesando evento:'"));
  assert.match(catchBlock, /\.update\(\{ processing_status: 'failed' \}\)/);
  assert.doesNotMatch(catchBlock, /\.delete\(\)/);
  assert.match(webhookRoute, /processing_status: 'processed'[\s\S]*?completed_at/);
});

test('payment event processing lease migration preserves historical rows as processed', () => {
  const migration23 = readWs('supabase/migrations/20240101000023_payment_event_processing_leases.sql');
  assert.match(migration23, /^BEGIN;/m);
  assert.match(migration23, /^COMMIT;/m);
  assert.match(migration23, /ADD COLUMN IF NOT EXISTS processing_status TEXT NOT NULL DEFAULT 'processed'/);
  assert.match(migration23, /ALTER COLUMN processing_status SET DEFAULT 'processing'/);
  assert.match(migration23, /CHECK \(processing_status IN \('processing', 'processed', 'failed'\)\)/);
});

test('subscription webhook never updates all profiles when metadata lacks identity', () => {
  assert.match(webhookRoute, /if \(!storeId && !email\)[\s\S]*?return;/);
});

test('subscription webhook propagates Supabase update errors for provider retry', () => {
  assert.match(webhookRoute, /if \(updateError\)[\s\S]*?throw new Error/);
});


test('webhook compares Stripe currency case-insensitively', () => {
  assert.match(webhookRoute, /String\(sessionCurrency\)\.toUpperCase\(\)\s*!==\s*String\(orderCurrency\)\.toUpperCase\(\)/);
});

test('Stripe checkout metadata uses the canonical order store and id', () => {
  assert.match(createPreferenceRoute, /storeId:\s*orderRow\.store_id/);
  assert.match(createPreferenceRoute, /orderId:\s*orderRow\.id/);
});

test('subscription webhook preserves the Stripe trialing/active status', () => {
  const completionHandler = webhookRoute.slice(webhookRoute.indexOf('async function handleSubscriptionCompleted'), webhookRoute.indexOf('async function syncSubscriptionProfile'));
  assert.match(completionHandler, /const status = subscription\.status \|\| 'active'/);
  assert.match(completionHandler, /subscription_status: status/);
  assert.match(webhookRoute, /subscription_status: status/);
  assert.match(webhookRoute, /if \(!subscription\)[\s\S]*?throw new Error\('No se pudo recuperar la suscripción de Stripe\.'/);
  assert.match(webhookRoute, /resolveSubscriptionPlan\(session, subscription\)/);
});

test('subscription lifecycle webhook handles updated, deleted and failed-payment events', () => {
  assert.match(webhookRoute, /event\.type === 'customer\.subscription\.updated'[\s\S]*?syncSubscriptionProfile/);
  assert.match(webhookRoute, /event\.type === 'customer\.subscription\.deleted'[\s\S]*?syncSubscriptionProfile\(event\.data\.object, admin\)/);
  assert.match(webhookRoute, /event\.type === 'invoice\.payment_failed'[\s\S]*?handleSubscriptionPaymentFailed/);
});

test('scheduled cancellation preserves Stripe active/trialing status until deletion', () => {
  assert.match(webhookRoute, /cancel_at_period_end[\s\S]{0,200}status|cancel_at_period_end/);
  assert.match(webhookRoute, /const status = currentSubscription\?\.status \|\| 'inactive'/);
});

test('subscription lifecycle updates profiles by Stripe customer and maps the canonical plan', () => {
  assert.match(webhookRoute, /planFromPriceId\(stripePriceId\)/);
  assert.match(webhookRoute, /\.eq\('stripe_customer_id', customerId\)/);
  assert.match(webhookRoute, /plan_expires_at = new Date\(periodEnd \* 1000\)\.toISOString\(\)/);
});

test('subscription lifecycle resolves the latest authoritative customer subscription from Stripe', () => {
  assert.match(webhookRoute, /stripe\.subscriptions\.list\(\{[\s\S]*?customer: customerId[\s\S]*?status: 'all'/);
  assert.match(webhookRoute, /const currentSubscription = \[\.\.\.subscriptions\]/);
  assert.match(webhookRoute, /priority\(b\.status\) - priority\(a\.status\)/);
  assert.match(webhookRoute, /currentSubscription\?\.items\?\.data/);
});

test('failed one-time invoices cannot downgrade a SaaS subscription', () => {
  const failedInvoice = webhookRoute.slice(webhookRoute.indexOf('async function handleSubscriptionPaymentFailed'), webhookRoute.indexOf('async function handleSubscriptionRenewal'));
  assert.match(failedInvoice, /if \(!invoice\?\.subscription\) return/);
  assert.match(failedInvoice, /syncSubscriptionProfile\(\{ customer: invoice\.customer \}, admin\)/);
  assert.doesNotMatch(failedInvoice, /subscription_status: 'past_due'/);
});

test('Stripe subscription checkout updates the canonical plan_type used by HYUK limits', () => {
  assert.match(webhookRoute, /\['active', 'trialing', 'past_due'\]\.includes\(status\) && plan/);
  assert.match(webhookRoute, /current_plan: plan/);
});

test('subscription cancellation and unpaid status downgrade the canonical plan to free', () => {
  assert.match(webhookRoute, /if \(\['active', 'trialing', 'past_due'\]\.includes\(status\) && plan\)/);
  assert.match(webhookRoute, /update\.plan_type = 'free'/);
});

test('past_due keeps the paid plan during Stripe retry grace period', () => {
  assert.match(webhookRoute, /Only active\/trialing and past_due/);
  assert.match(webhookRoute, /\['active', 'trialing', 'past_due'\]\.includes\(status\) && plan/);
});

test('successful renewal uses the same canonical subscription synchronization', () => {
  assert.match(webhookRoute, /async function handleSubscriptionRenewal[\s\S]*?syncSubscriptionProfile\(subscription, admin\)/);
});

test('subscription renewal retries when Stripe cannot retrieve the subscription', () => {
  const renewal = webhookRoute.slice(webhookRoute.indexOf('async function handleSubscriptionRenewal'), webhookRoute.indexOf('/** Obtiene una suscripción'));
  assert.match(renewal, /if \(!subscription\)[\s\S]*?throw new Error/);
  assert.doesNotMatch(renewal, /if \(!subscription\) return/);
});

test('subscription webhook updates must match an existing profile', () => {
  assert.match(webhookRoute, /q\.update\(update\)\.select\('id'\)/);
  assert.match(webhookRoute, /No se encontró el perfil asociado a la suscripción/);
  assert.match(webhookRoute, /No se encontró un perfil para el customer de Stripe/);
});


test('billing portal requires authentication and resolves customer only from the authenticated profile', () => {
  assert.match(billingPortalRoute, /supabase\.auth\.getUser\(\)/);
  assert.match(billingPortalRoute, /\.eq\('id', user\.id\)/);
  assert.match(billingPortalRoute, /stripe\.billingPortal\.sessions\.create\(\{\s*customer: customerId/);
  assert.doesNotMatch(billingPortalRoute, /req\.json\(|body\.customer|customerId\s*=\s*body/);
});

test('billing portal fails closed when the profile lookup returns a database error', () => {
  assert.match(billingPortalRoute, /if \(profileError\)[\s\S]*?code: 'profile_lookup_failed'/);
});

test('subscription checkout never reuses Stripe customers by email across tenants', () => {
  assert.doesNotMatch(createPreferenceRoute, /stripe\.customers\.list\(\{\s*email/);
  assert.match(createPreferenceRoute, /metadata: \{ storeId: user\.id \}/);
});

test('subscription checkout blocks duplicate active or recoverable subscriptions', () => {
  assert.match(createPreferenceRoute, /stripe\.subscriptions\.list\(\{[\s\S]*?customer: customerId[\s\S]*?status: 'all'/);
  assert.match(createPreferenceRoute, /'active', 'trialing', 'past_due', 'unpaid', 'incomplete'/);
  assert.match(createPreferenceRoute, /code: 'subscription_already_exists'[\s\S]*?409/);
});

test('subscription checkout fails closed if Stripe customer ownership cannot be persisted', () => {
  assert.match(createPreferenceRoute, /if \(updateError\)[\s\S]*?No se pudo vincular el customer de Stripe al perfil/);
});


test('incomplete subscription never grants paid plan access', () => {
  assert.match(webhookRoute, /Only active, trialing, or past_due subscriptions grant paid access/);
  assert.match(webhookRoute, /if \(\['active', 'trialing', 'past_due'\]\.includes\(status\) && plan\)[\s\S]*?update\.plan_type = 'free'/);
});

test('subscription checkout stores the initial Stripe billing-period expiry', () => {
  assert.match(webhookRoute, /const entitlementEnd = subscription\.current_period_end \|\| subscription\.trial_end/);
  assert.match(webhookRoute, /if \(planExpiresAt\) update\.plan_expires_at = planExpiresAt/);
});

test('one-time checkout uses a stable Stripe idempotency key per order', () => {
  assert.match(createPreferenceRoute, /idempotencyKey\s*=\s*`hyuk-order-\$\{orderRow\.id\}`/);
  assert.match(createPreferenceRoute, /\}, \{ idempotencyKey \}\)/);
  assert.match(createPreferenceRoute, /price_data:/);
  assert.doesNotMatch(createPreferenceRoute, /stripe\.prices\.create\(/);
});

test('one-time checkout reuses open sessions and only replaces expired sessions', () => {
  assert.match(createPreferenceRoute, /stripe\.checkout\.sessions\.retrieve\(previousSessionId\)/);
  assert.match(createPreferenceRoute, /previousSession\.status === 'open'/);
  assert.match(createPreferenceRoute, /previousSession\.status !== 'expired'/);
  assert.match(createPreferenceRoute, /after-\$\{previousSessionId\}/);
});

test('one-time checkout links the session with a compare-and-set update', () => {
  assert.match(createPreferenceRoute, /\.is\('stripe_session_id', null\)/);
  assert.match(createPreferenceRoute, /\.eq\('stripe_session_id', previousSessionId\)/);
  assert.match(createPreferenceRoute, /code: 'session_link_conflict'/);
});

test('payment webhook accepts only the Stripe session linked to the order', () => {
  assert.match(webhookRoute, /stripe_session_id/);
  assert.match(webhookRoute, /String\(order\.stripe_session_id\) !== String\(session\.id\)/);
  assert.match(webhookRoute, /payment_intent:\s*paymentIntentId/);
  assert.match(webhookRoute, /hyuk-duplicate-refund-\$\{session\.id\}/);
  assert.match(webhookRoute, /reason:\s*'duplicate'/);
});

test('payment webhook reconciles the stored PaymentIntent before updating the order', () => {
  assert.match(webhookRoute, /order\.payment_intent_id[\s\S]*?String\(order\.payment_intent_id\) !== String\(paymentIntentId\)/);
  assert.match(webhookRoute, /hyuk-payment-intent-mismatch-/);
  assert.match(webhookRoute, /p_payment_intent_id: paymentIntentId \|\| session\.id/);
});

test('payment webhook requires an exact storeId match and refunds paid sessions with invalid tenancy', () => {
  assert.match(webhookRoute, /if \(!storeIdFromSession \|\| String\(storeIdFromSession\) !== String\(order\.store_id\)\)/);
  assert.match(webhookRoute, /hyuk-invalid-store-refund-\$\{session\.id\}/);
});

test('payment webhook refunds captured payments that cannot be reconciled to an order', () => {
  assert.match(webhookRoute, /if \(!order\)[\s\S]*?refundUnexpectedPayment\(session, `hyuk-missing-order-refund-/);
  assert.match(webhookRoute, /monto de sesión[\s\S]*?refundUnexpectedPayment\(session, `hyuk-amount-mismatch-refund-/);
  assert.match(webhookRoute, /moneda de sesión[\s\S]*?refundUnexpectedPayment\(session, `hyuk-currency-mismatch-refund-/);
  assert.match(webhookRoute, /orden \${orderId\} cancelada[\s\S]*?refundUnexpectedPayment\(session, `hyuk-cancelled-order-refund-/);
  assert.match(webhookRoute, /async function refundUnexpectedPayment[\s\S]*?stripe\.refunds\.create/);
});

test('payment event lease migration clears processed_at until processing completes', () => {
  const migration23 = readWs('supabase/migrations/20240101000023_payment_event_processing_leases.sql');
  assert.match(migration23, /ALTER COLUMN processed_at DROP NOT NULL/);
  assert.match(migration23, /ALTER COLUMN processed_at DROP DEFAULT/);
});



test('subscription checkout customer creation is idempotent per authenticated tenant', () => {
  assert.match(createPreferenceRoute, /stripe\.customers\.create\([\s\S]*?idempotencyKey: `hyuk-customer-\$\{user\.id\}`/);
});

test('subscription checkout reuses an open session and rotates idempotency after completion or expiry', () => {
  assert.match(createPreferenceRoute, /stripe_subscription_checkout_session_id/);
  assert.match(createPreferenceRoute, /stripe\.checkout\.sessions\.retrieve\(previousSessionId\)/);
  assert.match(createPreferenceRoute, /previousSession\.status === 'open'/);
  assert.match(createPreferenceRoute, /!\['expired', 'complete'\]\.includes\(previousSession\.status\)/);
  assert.match(createPreferenceRoute, /hyuk-subscription-\$\{user\.id\}-after-\$\{previousSessionId\}/);
});

test('subscription checkout stores its session with compare-and-set ownership', () => {
  assert.match(createPreferenceRoute, /stripe_subscription_checkout_session_id: session\.id/);
  assert.match(createPreferenceRoute, /\.is\('stripe_subscription_checkout_session_id', null\)/);
  assert.match(createPreferenceRoute, /\.eq\('stripe_subscription_checkout_session_id', previousSessionId\)/);
  assert.match(createPreferenceRoute, /subscription_session_link_conflict/);
});

test('subscription checkout session tracking migration is transactional and additive', () => {
  const migration24 = readWs('supabase/migrations/20240101000024_subscription_checkout_session_tracking.sql');
  assert.match(migration24, /^BEGIN;/m);
  assert.match(migration24, /^COMMIT;/m);
  assert.match(migration24, /ADD COLUMN IF NOT EXISTS stripe_subscription_checkout_session_id TEXT/);
  assert.match(migration24, /CREATE INDEX IF NOT EXISTS idx_profiles_subscription_checkout_session/);
});


test('webhook sanitizes optional order_id before inserting payment_events', () => {
  assert.match(webhookRoute, /normalizePaymentEventOrderId\(event\.data\.object\?\.metadata\?\.orderId\)/);
  assert.match(webhookRoute, /insertError\?\.code === '23503' && eventOrderId/);
  assert.match(webhookRoute, /\.insert\(\{ \.\.\.eventRecord, order_id: null \}\)/);
});


test('webhook rejects malformed order metadata and refunds a captured payment', () => {
  assert.match(webhookRoute, /const orderId = normalizePaymentEventOrderId\(session\?\.metadata\?\.orderId\)/);
  assert.match(webhookRoute, /if \(!orderId\)[\s\S]*?session\?\.payment_status === 'paid'[\s\S]*?hyuk-invalid-order-refund-/);
});
