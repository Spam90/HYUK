import { constructWebhookEvent, getStripe } from '@/lib/stripe';
import { createServiceClient } from '@/lib/supabase/service-role';
import { planFromPriceId, SUBSCRIPTION_PLANS } from '@/lib/payments';
import { normalizePaymentEventOrderId } from '@/lib/payment-event-validation.mjs';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Webhook de Stripe.
 *
 * - Verifica firma (raw body).
 * - Idempotente: descarta eventos ya procesados (payment_events.event_id UNIQUE).
 * - `checkout.session.completed`:
 *    * payment  → paga la orden + normaliza order_items.
 *    * subscription → activa el perfil (stripe_customer_id, plan, trial).
 * - `invoice.payment_succeeded` → renovación de suscripción.
 *
 * Cualquier error de firma → 400. Errores transitorios de procesamiento → 500
 * (permitir reintento de Stripe). Validación estricta de datos antes de marcar pagado.
 */
export async function POST(req) {
  const sig = req.headers.get('stripe-signature');
  if (!sig) return new Response(JSON.stringify({ error: 'Missing stripe-signature' }), { status: 400 });

  const raw = await req.text();

  let event;
  try {
    event = await constructWebhookEvent(raw, sig);
  } catch (err) {
    const msg = err?.message || 'Webhook error';
    console.error('[webhook] Error de firma:', msg);
    // Error de firma → 400, Stripe no reintentará.
    return new Response(JSON.stringify({ error: 'Invalid Stripe webhook signature' }), { status: 400 });
  }

  const admin = createServiceClient();
  if (!admin) {
    return new Response(JSON.stringify({ error: 'Service role no configurado' }), { status: 500 });
  }

  // Claim con lease: los duplicados solo reciben 200 si el evento ya terminó.
  // Un evento en proceso devuelve 503 para que Stripe vuelva a intentarlo.
  const startedAt = new Date();
  const startedAtIso = startedAt.toISOString();
  const staleBefore = new Date(startedAt.getTime() - 2 * 60 * 1000).toISOString();
  const eventOrderId = normalizePaymentEventOrderId(event.data.object?.metadata?.orderId);
  const eventRecord = {
    order_id: eventOrderId,
    provider: 'stripe',
    event_type: event.type,
    event_id: event.id,
    payload: event,
    processing_status: 'processing',
    processing_started_at: startedAtIso,
  };
  let { error: insertError, data: claimed } = await admin
    .from('payment_events')
    .insert(eventRecord)
    .select('id');

  // order_id is only an audit convenience. If the order was deleted between
  // checkout and webhook delivery, its FK must not block refund reconciliation.
  if (insertError?.code === '23503' && eventOrderId) {
    console.warn('[webhook] La orden asociada ya no existe; se registra el evento sin order_id.');
    ({ error: insertError, data: claimed } = await admin
      .from('payment_events')
      .insert({ ...eventRecord, order_id: null })
      .select('id'));
  }

  let ownsEventClaim = Boolean(claimed?.length);

  if (insertError && insertError.code === '23505') {
    const { data: existing, error: lookupError } = await admin
      .from('payment_events')
      .select('processing_status, processing_started_at')
      .eq('event_id', event.id)
      .maybeSingle();

    if (lookupError || !existing) {
      console.error('[webhook] No se pudo consultar el estado del evento duplicado:', lookupError?.message);
      return new Response(JSON.stringify({ error: 'No se pudo verificar el evento de pago' }), { status: 503 });
    }

    if (existing.processing_status === 'processed') {
      return new Response(JSON.stringify({ received: true, duplicate: true }), { status: 200 });
    }

    // Reclamación CAS: failed se puede reintentar de inmediato; processing
    // solo se recupera si su lease expiró. El UPDATE condicional evita que dos
    // entregas concurrentes se apropien de la misma fila.
    let reclaimQuery = admin
      .from('payment_events')
      .update({
        processing_status: 'processing',
        processing_started_at: startedAtIso,
        completed_at: null,
      })
      .eq('event_id', event.id);

    if (existing.processing_status === 'failed') {
      reclaimQuery = reclaimQuery.eq('processing_status', 'failed');
    } else if (existing.processing_status === 'processing') {
      reclaimQuery = reclaimQuery
        .eq('processing_status', 'processing')
        .lt('processing_started_at', staleBefore);
    } else {
      return new Response(JSON.stringify({ error: 'Estado de evento de pago desconocido' }), { status: 503 });
    }

    const { data: reclaimed, error: reclaimError } = await reclaimQuery.select('id');
    if (reclaimError) {
      console.error('[webhook] No se pudo reclamar el evento para reintento:', reclaimError.message);
      return new Response(JSON.stringify({ error: 'No se pudo reclamar el evento de pago' }), { status: 503 });
    }
    ownsEventClaim = Boolean(reclaimed?.length);
    if (!ownsEventClaim) {
      return new Response(JSON.stringify({ error: 'El evento de pago sigue en proceso' }), { status: 503 });
    }
  } else if (insertError) {
    console.error('[webhook] Error insertando payment_events:', insertError.message);
    return new Response(JSON.stringify({ error: 'Error interno registrando evento de pago' }), { status: 500 });
  } else if (!ownsEventClaim) {
    console.error('[webhook] El claim de payment_events no devolvió una fila.');
    return new Response(JSON.stringify({ error: 'No se pudo reclamar el evento de pago' }), { status: 503 });
  }

  try {
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      if (session.mode === 'subscription') {
        await handleSubscriptionCompleted(session, admin);
      } else {
        await handlePaymentCompleted(session, admin);
      }
    } else if (event.type === 'invoice.payment_succeeded') {
      const invoice = event.data.object;
      await handleSubscriptionRenewal(invoice, admin);
    } else if (event.type === 'customer.subscription.updated') {
      await syncSubscriptionProfile(event.data.object, admin);
    } else if (event.type === 'customer.subscription.deleted') {
      await syncSubscriptionProfile(event.data.object, admin);
    } else if (event.type === 'invoice.payment_failed') {
      await handleSubscriptionPaymentFailed(event.data.object, admin);
    }

    // Confirmar el procesamiento. Si falla este UPDATE, respondemos 500;
    // el lease expirará y Stripe podrá provocar una recuperación segura.
    const { data: completedRows, error: completeError } = await admin
      .from('payment_events')
      .update({
        processing_status: 'processed',
        completed_at: new Date().toISOString(),
        processed_at: new Date().toISOString(),
      })
      .eq('event_id', event.id)
      .eq('processing_status', 'processing')
      .eq('processing_started_at', startedAtIso)
      .select('id');

    if (completeError) {
      console.error('[webhook] No se pudo marcar el evento como procesado:', completeError.message);
      throw new Error('No se pudo confirmar el registro del evento.');
    }
    if (!completedRows?.length) {
      throw new Error('El claim del evento cambió antes de confirmar el procesamiento.');
    }

    return new Response(JSON.stringify({ received: true }), { status: 200 });
  } catch (err) {
    const msg = err?.message || 'Webhook error';
    console.error('[webhook] Error procesando evento:', msg);

    // Mantener el registro y liberarlo como failed. El siguiente intento
    // puede reclamarlo mediante UPDATE condicional sin borrar la auditoría.
    const { error: failError } = await admin
      .from('payment_events')
      .update({ processing_status: 'failed' })
      .eq('event_id', event.id)
      .eq('processing_status', 'processing')
      .eq('processing_started_at', startedAtIso);
    if (failError) {
      console.error('[webhook] No se pudo marcar el evento como failed:', failError.message);
    }

    return new Response(JSON.stringify({ error: 'Error procesando evento de pago' }), { status: 500 });
  }
}
// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

/**
 * Maneja checkout.session.completed para pagos one-time (Stripe).
 * Validaciones estrictas antes de marcar la orden como pagada.
 */
async function handlePaymentCompleted(session, admin) {
  const orderId = normalizePaymentEventOrderId(session?.metadata?.orderId);
  const storeIdFromSession = session?.metadata?.storeId;

  if (!orderId) {
    console.error('[webhook] checkout.session.completed sin orderId válido.');
    if (session?.payment_status === 'paid') {
      await refundUnexpectedPayment(session, `hyuk-invalid-order-refund-${session.id}`);
    }
    return;
  }

  // Validar que el storeId de la sesión coincide con la orden.
  const { data: order, error: fetchErr } = await admin
    .from('orders')
    .select('id, store_id, payment_status, status, total_amount, currency, stripe_session_id, payment_intent_id')
    .eq('id', orderId)
    .maybeSingle();

  if (fetchErr) {
    console.error('[webhook] No se pudo leer la orden:', fetchErr?.message);
    throw new Error('No se pudo consultar la orden para confirmar el pago.');
  }
  if (!order) {
    console.error(`[webhook] CRITICAL: orden ${orderId} no encontrada para una sesión de pago.`);
    if (session.payment_status === 'paid') {
      await refundUnexpectedPayment(session, `hyuk-missing-order-refund-${session.id}`);
    }
    return;
  }

  // Validar storeId: la sesión debe pertenecer a la misma tienda de la orden.
  if (!storeIdFromSession || String(storeIdFromSession) !== String(order.store_id)) {
    console.error(`[webhook] CRITICAL: storeId ausente o no coincide con la orden ${orderId}.`);
    if (session.payment_status === 'paid') {
      const paymentIntentId = typeof session.payment_intent === 'string'
        ? session.payment_intent
        : session.payment_intent?.id;
      if (!paymentIntentId) {
        throw new Error('Pago con storeId inválido sin payment_intent; requiere conciliación manual.');
      }
      const stripe = await getStripe();
      if (!stripe) throw new Error('Stripe no disponible para reembolsar un pago con storeId inválido.');
      await stripe.refunds.create({
        payment_intent: paymentIntentId,
        reason: 'duplicate',
      }, { idempotencyKey: `hyuk-invalid-store-refund-${session.id}` });
    }
    return;
  }

  // La orden solo acepta el ID de sesión que el checkout enlazó.
  // NULL indica que el enlace todavía no terminó: Stripe debe reintentar.
  if (!order.stripe_session_id) {
    throw new Error('La sesión de Stripe todavía no está enlazada a la orden.');
  }
  if (String(order.stripe_session_id) !== String(session.id)) {
    // Otra sesión ya quedó asociada o esta sesión antigua fue reemplazada.
    // No marcar la orden como pagada: el cobro ajeno a la sesión canónica
    // requiere conciliación/reembolso desde Stripe.
    console.error(`[webhook] CRITICAL: sesión ${session.id} no coincide con la sesión canónica de la orden ${orderId}.`);
    if (session.payment_status === 'paid') {
      const paymentIntentId = typeof session.payment_intent === 'string'
        ? session.payment_intent
        : session.payment_intent?.id;
      if (!paymentIntentId) {
        throw new Error('Sesión no canónica cobrada sin payment_intent; requiere conciliación manual.');
      }
      const stripe = await getStripe();
      if (!stripe) throw new Error('Stripe no disponible para reembolsar una sesión no canónica.');
      await stripe.refunds.create({
        payment_intent: paymentIntentId,
        reason: 'duplicate',
      }, { idempotencyKey: `hyuk-duplicate-refund-${session.id}` });
      console.error(`[webhook] Reembolso idempotente solicitado para la sesión no canónica ${session.id}.`);
    }
    return;
  }

  // El PaymentIntent también debe ser consistente con el que ya quedó
  // asociado a la orden. Una sesión canónica no debe reemplazar otro cobro.
  const paymentIntentId = typeof session.payment_intent === 'string'
    ? session.payment_intent
    : session.payment_intent?.id;
  if (order.payment_status === 'paid' && !paymentIntentId) {
    throw new Error('Orden marcada como pagada pero la sesión no contiene payment_intent.');
  }
  if (
    order.payment_intent_id
    && (
      !paymentIntentId
      || (
        String(order.payment_intent_id) !== String(paymentIntentId)
        && String(order.payment_intent_id) !== String(session.id)
      )
    )
  ) {
    console.error('[webhook] CRITICAL: PaymentIntent no coincide con el registrado para la orden ' + orderId);
    if (session.payment_status === 'paid') {
      const stripe = await getStripe();
      if (!stripe) throw new Error('Stripe no disponible para reembolsar un PaymentIntent no canónico.');
      await stripe.refunds.create({
        payment_intent: paymentIntentId,
        reason: 'duplicate',
      }, { idempotencyKey: 'hyuk-payment-intent-mismatch-' + session.id + '-' + paymentIntentId });
    }
    return;
  }

  // Validar payment_status de la sesión de Stripe.
  if (session.payment_status !== 'paid') {
    console.warn(`[webhook] session.payment_status es "${session.payment_status}", se esperaba "paid".`);
    return;
  }

  // Validar importe en centavos contra el total de la orden.
  const sessionAmount = session.amount_total;
  const orderTotal = order.total_amount;
  if (sessionAmount == null || sessionAmount <= 0 || Math.round(sessionAmount) !== Math.round(orderTotal * 100)) {
    console.error(`[webhook] CRITICAL: monto de sesión (${sessionAmount}) no coincide con order total (${orderTotal}*100).`);
    await refundUnexpectedPayment(session, `hyuk-amount-mismatch-refund-${session.id}`);
    return;
  }

  // Validar moneda.
  const sessionCurrency = session.currency;
  const orderCurrency = order.currency || 'DOP';
  if (!sessionCurrency || String(sessionCurrency).toUpperCase() !== String(orderCurrency).toUpperCase()) {
    console.error(`[webhook] CRITICAL: moneda de sesión (${sessionCurrency}) no coincide con order (${orderCurrency}).`);
    await refundUnexpectedPayment(session, `hyuk-currency-mismatch-refund-${session.id}`);
    return;
  }

  // Validar estado de la orden: solo se pueden transitar desde estados permitidos.
  // Estados permitidos: pending → paid | cancelled | preparing
  if (order.status === 'paid') {
    console.warn(`[webhook] Orden ${orderId} ya está pagada.`);
    return;
  }
  if (order.status === 'cancelled') {
    console.error(`[webhook] CRITICAL: orden ${orderId} cancelada recibió un pago.`);
    await refundUnexpectedPayment(session, `hyuk-cancelled-order-refund-${session.id}`);
    return;
  }

  // Transición ATÓMICA vía RPC set_order_status (migración 17):
  //   - valida ownership (service-role pasa con auth.uid() NULL)
  //   - descuenta stock (idempotente, migración 15) en la MISMA transacción
  //   - reconstruye order_items desde la BD (precios reales, snapshots)
  //   - persiste payment_status='paid', status='paid' y los IDs de Stripe
  // Si el stock falla, la RPC devuelve ok=false con código legible y el
  // pedido permanece en su estado previo. Devolvemos error para que Stripe
  // reintente el webhook más tarde (la idempotencia global de payment_events
  // evita dobles procesamientos cuando el reintento finalmente funciona).
  const { data: rpc, error: rpcErr } = await admin.rpc('set_order_status', {
    p_order_id: orderId,
    p_new_status: 'paid',
    p_payment_provider: 'stripe',
    p_payment_intent_id: paymentIntentId || session.id,
    p_stripe_session_id: session.id,
  });

  if (rpcErr) {
    console.error('[webhook] set_order_status RPC error:', rpcErr?.message);
    // Error en RPC → 500 para permitir reintento de Stripe.
    // La transacción ya se revirtió, así que el próximo reintento tendrá otra oportunidad.
    throw new Error('No se pudo confirmar el pago de la orden.');
  }
  if (!rpc?.ok) {
    // Código de negocio (order_insufficient_stock, invalid_order_transition…)
    // se registra pero NO se expone en la respuesta al webhook de Stripe.
    // Lancemos un error para que Stripe reintente (la idempotencia de payment_events
    // evita dobles procesamientos cuando el reintento finalmente funcione).
    console.error('[webhook] set_order_status rechazado:', rpc?.error);
    throw new Error('La orden no pudo pasar a estado pagado.');
  }

  // Notificar al analytics de forma fire-and-forget (REST) — no bloquea.
  try {
    await fetch(`${process.env.NEXT_PUBLIC_APP_URL || ''}/api/analytics/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        storeId: order.store_id,
        event: 'purchase',
        sessionId: '',
        metadata: { orderId, total: session.amount_total, provider: 'stripe' },
      }),
    }).catch(() => {});
  } catch {
    /* noop */
  }
}

// Resolve el plan de suscripción verdaderamente autorizado.
// NO confiamos en session.metadata.priceId ni priceTier (enviados por el cliente).
// El price real lo tomamos de la suscripción de Stripe; si no coincide con
// SUBSCRIPTION_PLANS (server-side), el plan queda null → NUNCA se eleva al cliente.
async function resolveSubscriptionPlan(session, subscriptionOverride = null) {
  const sub = subscriptionOverride || (session?.subscription
    ? await stripeGetSubscription(session.subscription)
    : null);
  const stripePriceId = sub?.items?.data?.[0]?.price?.id;
  const plan = stripePriceId ? planFromPriceId(stripePriceId) : null;
  // Fallback seguro: solo aceptamos priceTier si coincide con un price canónico.
  if (!plan && session?.metadata?.priceTier) {
    const canonical = SUBSCRIPTION_PLANS[session.metadata.priceTier ?? '']?.priceId;
    if (canonical && canonical === stripePriceId) {
      return session.metadata.priceTier;
    }
  }
  return plan;
}

async function handleSubscriptionCompleted(session, admin) {
  const storeId = session?.metadata?.storeId;
  const email = session?.metadata?.email;
  // Evitar un UPDATE sin filtro si faltan ambos identificadores.
  if (!storeId && !email) {
    console.error('[webhook] Suscripción sin storeId ni email; no se actualiza ningún perfil.');
    return;
  }
  const subscription = session.subscription
    ? await stripeGetSubscription(session.subscription)
    : null;
  if (!subscription) {
    throw new Error('No se pudo recuperar la suscripción de Stripe.');
  }
  const plan = await resolveSubscriptionPlan(session, subscription);
  const entitlementEnd = subscription.current_period_end || subscription.trial_end;
  const planExpiresAt = entitlementEnd ? new Date(entitlementEnd * 1000).toISOString() : null;

  let q = admin.from('profiles');
  if (storeId) {
    q = q.eq('id', storeId);
  } else if (email) {
    q = q.eq('email', email);
  }

  const status = subscription.status || 'active';
  const update = {
    stripe_customer_id: session.customer,
    subscription_status: status,
    current_plan: plan,
    updated_at: new Date().toISOString(),
  };
  // Only active, trialing, or past_due subscriptions grant paid access.
  if (['active', 'trialing', 'past_due'].includes(status) && plan) {
    update.plan_type = plan;
  } else {
    update.plan_type = 'free';
  }
  if (planExpiresAt) update.plan_expires_at = planExpiresAt;

  const { data: updatedProfiles, error: updateError } = await q.update(update).select('id');
  if (updateError) {
    console.error('[webhook] No se pudo actualizar perfil de suscripción:', updateError.message);
    throw new Error('No se pudo actualizar la suscripción.');
  }
  if (!updatedProfiles?.length) {
    throw new Error('No se encontró el perfil asociado a la suscripción.');
  }
}

/**
 * Sincroniza el estado autoritativo de Stripe con el perfil asociado al customer.
 * `cancel_at_period_end` no altera `status`: Stripe mantiene active/trialing
 * hasta que la cancelación sea efectiva y emite subscription.deleted entonces.
 */
async function syncSubscriptionProfile(subscriptionEvent, admin) {
  const customerId = subscriptionEvent?.customer;
  if (!customerId) {
    console.warn('[webhook] Suscripción sin customer; no se puede sincronizar el perfil.');
    return;
  }

  // Stripe puede entregar eventos antiguos después de eventos nuevos. No usar
  // el snapshot recibido: resolver el estado actual de todas las suscripciones
  // del customer evita que una cancelación antigua revoque una nueva alta.
  const stripe = await getStripe();
  if (!stripe) throw new Error('Stripe no disponible para sincronizar la suscripción.');
  const { data: subscriptions = [] } = await stripe.subscriptions.list({
    customer: customerId,
    status: 'all',
    limit: 100,
  });
  const priority = (status) => {
    if (['active', 'trialing', 'past_due'].includes(status)) return 3;
    if (['unpaid', 'incomplete', 'paused'].includes(status)) return 2;
    if (status === 'canceled') return 1;
    return 0;
  };
  const currentSubscription = [...subscriptions]
    .sort((a, b) => priority(b.status) - priority(a.status) || (b.created || 0) - (a.created || 0))[0];
  if (!currentSubscription) {
    throw new Error('Stripe no devolvió suscripciones para el customer asociado.');
  }

  const stripePriceId = currentSubscription?.items?.data?.[0]?.price?.id;
  const plan = stripePriceId ? planFromPriceId(stripePriceId) : null;
  const periodEnd = currentSubscription?.current_period_end || currentSubscription?.trial_end;
  const status = currentSubscription?.status || 'inactive';
  const update = {
    subscription_status: status,
    current_plan: ['canceled', 'incomplete_expired'].includes(status) ? null : plan,
    updated_at: new Date().toISOString(),
  };
  // Only active/trialing and past_due (payment retry grace) retain paid access.
  if (['active', 'trialing', 'past_due'].includes(status) && plan) {
    update.plan_type = plan;
  } else {
    update.plan_type = 'free';
  }
  if (periodEnd) update.plan_expires_at = new Date(periodEnd * 1000).toISOString();

  const { data: updatedProfiles, error } = await admin
    .from('profiles')
    .update(update)
    .eq('stripe_customer_id', customerId)
    .select('id');
  if (error) {
    console.error('[webhook] No se pudo sincronizar el ciclo de vida de suscripción:', error.message);
    throw new Error('No se pudo sincronizar el ciclo de vida de suscripción.');
  }
  if (!updatedProfiles?.length) {
    throw new Error('No se encontró un perfil para el customer de Stripe.');
  }
}

/**
 * Solo facturas vinculadas a una suscripción afectan el estado SaaS. La
 * sincronización consulta Stripe y no aplica el snapshot potencialmente viejo
 * del evento ni degrada el perfil si Stripe no está disponible.
 */
async function handleSubscriptionPaymentFailed(invoice, admin) {
  if (!invoice?.subscription) return; // Factura one-time: no altera el plan SaaS.
  if (!invoice?.customer) {
    throw new Error('Factura de suscripción sin customer asociado.');
  }
  await syncSubscriptionProfile({ customer: invoice.customer }, admin);
}

async function handleSubscriptionRenewal(invoice, admin) {
  const customerId = invoice?.customer;
  if (!customerId) return;
  if (!invoice?.subscription) return; // Factura sin suscripción: no es una renovación SaaS.
  const subscription = await stripeGetSubscription(invoice.subscription);
  if (!subscription) {
    throw new Error('No se pudo recuperar la suscripción para confirmar la renovación.');
  }

  await syncSubscriptionProfile(subscription, admin);
}

/**
 * Reembolsa un cobro que no puede asociarse de forma segura a una orden válida.
 * La clave de idempotencia evita duplicar reembolsos si Stripe reenvía el evento.
 */
async function refundUnexpectedPayment(session, idempotencyKey) {
  const paymentIntentId = typeof session?.payment_intent === 'string'
    ? session.payment_intent
    : session?.payment_intent?.id;
  if (!paymentIntentId) {
    throw new Error('Pago inesperado sin payment_intent; requiere conciliación manual.');
  }
  const stripe = await getStripe();
  if (!stripe) throw new Error('Stripe no disponible para reembolsar un pago inesperado.');
  await stripe.refunds.create({
    payment_intent: paymentIntentId,
    reason: 'duplicate',
  }, { idempotencyKey });
}

/** Obtiene una suscripción de Stripe (helper aislado para try/catch). */
async function stripeGetSubscription(subscriptionId) {
  const stripe = await getStripeQuiet();
  if (!stripe) return null;
  try {
    return await stripe.subscriptions.retrieve(subscriptionId);
  } catch (err) {
    console.warn('[webhook] stripe.subscriptions.retrieve falló:', err?.message);
    return null;
  }
}

async function getStripeQuiet() {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  try {
    const StripeModule = await import('stripe');
    const Stripe = StripeModule.default || StripeModule;
    return new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-18' });
  } catch {
    return null;
  }
}
