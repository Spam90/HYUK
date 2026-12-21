import { getStripe, stripeConfigured } from '@/lib/stripe';
import { detectPaymentProvider, normalizeCurrency, SUBSCRIPTION_PLANS } from '@/lib/payments';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service-role';
import { RateLimiters, clientIp, rateLimitResponse } from '@/lib/rate-limit';
import {
  round2,
  isValidQuantity,
  expectedUnitPrice,
} from '@/lib/checkout-core';
import { isHomeDeliveryMethod } from '@/lib/delivery-method.mjs';
import {
  MAX_CHECKOUT_BODY_BYTES,
  parseCheckoutRequest,
  readBoundedCheckoutBody,
} from '@/lib/checkout-request-validation.mjs';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json' }, 
  });
}

/**
 * Recalcula el TOTAL AUTORITATIVO de una orden desde la BD.
 * @returns {Promise<{ok:true,total:number}|{ok:false,status:number,error:string}>}
 */
async function recomputeAuthoritativeTotal(admin, order) {
  const rawItems = Array.isArray(order.items) ? order.items : [];
  if (!rawItems.length) {
    return { ok: false, status: 400, error: 'La orden no tiene ítems válidos.' };
  }

  // 1) Productos reales de ESTA tienda
  const ids = [...new Set(rawItems.map((i) => i?.id).filter(Boolean))];
  if (!ids.length) return { ok: false, status: 400, error: 'Ítems sin identificador de producto.' };

  const { data: products, error: pErr } = await admin
    .from('products')
    .select('id, price, options, flash_sale_end, flash_sale_price')
    .in('id', ids)
    .eq('store_id', order.store_id);
  if (pErr) return { ok: false, status: 500, error: 'Error leyendo productos de la orden.' };

  const byId = new Map((products || []).map((p) => [p.id, p]));

  // 2) Verificación línea por línea
  let subtotal = 0;
  for (const it of rawItems) {
    const prod = byId.get(it?.id);
    if (!prod) {
      return { ok: false, status: 400, error: 'El pedido incluye productos inexistentes o de otra tienda. Vuelve a armar tu pedido.' };
    }
    // PROMPT 7: validacion estricta de cantidad (entero 1..99).
    const qty = it?.quantity;
    if (!isValidQuantity(qty)) {
      return { ok: false, status: 400, error: 'Cantidad invalida para un producto del pedido.' };
    }
    const unit = expectedUnitPrice(it, prod);
    if (unit == null) {
      return { ok: false, status: 400, error: 'Las opciones elegidas ya no coinciden con el catalogo. Vuelve a armar tu pedido.' };
    }
    subtotal += unit * qty;
  }
  subtotal = round2(subtotal);
  // 3) Descuento confirmado al crear la orden.
  // La BD ya validó cupón, expiración, cupo y compra mínima en el trigger.
  // Releer el cupón vivo aquí introduciría diferencias si se edita después
  // de que el cliente confirmó el pedido.
  const discount = Number(order.discount_amount ?? 0);
  if (!Number.isFinite(discount) || discount < 0 || discount > subtotal) {
    return { ok: false, status: 400, error: 'El descuento guardado en el pedido no es válido.' };
  }

  // 4) Envío: usar el snapshot validado por el trigger al crear la orden.
  // No releer la configuración viva: el dueño podría cambiar la tarifa
  // después de que el cliente confirmó el pedido.
  const isHome = isHomeDeliveryMethod(order.delivery_method);
  const fee = Number(order.delivery_fee ?? 0);
  const hasDeliveryZone = Boolean(String(order.delivery_zone || '').trim());
  if (!Number.isFinite(fee) || fee < 0 || fee > 1_000_000
      || (isHome && !hasDeliveryZone)
      || (!isHome && (fee !== 0 || hasDeliveryZone))) {
    return { ok: false, status: 400, error: 'Los datos de entrega guardados en el pedido no son válidos.' };
  }

  return { ok: true, total: round2(Math.max(0, subtotal - discount + fee)) };
}

/**
 * Endpoint de creación de preferencia de pago.
 *
 * Flujo:
 *  1. Detecta provider (Stripe/MP) por entorno.
 *  2. Si no hay pasarela → 402 graceful (el cliente hace fallback a WhatsApp).
 *  3. La orden ya fue creada cliente-side (orderId) → enlazamos metadata.
 *  4. Devuelve la URL de checkout de Stripe (redirección en cliente).
 *
 * HARDENING PROMPT:
 *   - No confiamos en successUrl/cancelUrl externos del cliente.
 *   - Construimos URLs seguras de mismo origen.
 *   - Incluimos tracking_token real de la orden para que /pedido/[id] funcione después del pago.
 *   - Rechazamos órdenes ya pagadas/canceladas.
 *   - Validamos que el storeId corresponde al pedido.
 */
export async function POST(req) {
  try {
    // Rate limit por IP (endpoint público; evita creación masiva de sesiones
    // de checkout / scraping del cálculo server-side).
    const rl = RateLimiters.checkout.check(`ip:${clientIp(req)}`);
    if (!rl.ok) return rateLimitResponse(rl.retryAfter);

    const rawBody = await readBoundedCheckoutBody(req);
    if (rawBody === null) {
      return json({
        ok: false,
        error: 'La solicitud de checkout supera el tamaño permitido.',
        code: 'request_too_large',
        maxBytes: MAX_CHECKOUT_BODY_BYTES,
      }, 413);
    }

    const parsedBody = parseCheckoutRequest(rawBody);
    if (!parsedBody.ok) {
      return json({
        ok: false,
        error: 'Los datos enviados para iniciar el checkout no son válidos.',
        code: parsedBody.error,
      }, 400);
    }

    const {
      mode,
      storeId,
      orderId,
      currency,
      priceTier,
    } = parsedBody.value;

    const provider = detectPaymentProvider();
    if (!provider) {
      return json(
        { ok: false, error: 'No hay pasarela de pago configurada.', code: 'payment_not_configured' },
        402
      );
    }

    // Mercado Pago: driver no implementado (graceful).
    if (provider === 'mercadopago') {
      return json(
        { ok: false, error: 'Mercado Pago no está implementado aún.', code: 'mp_not_implemented' },
        501
      );
    }

    // ---- Stripe ----
    if (!stripeConfigured()) {
      return json({ ok: false, error: 'Stripe no configurado.', code: 'stripe_not_configured' }, 402);
    }
    const stripe = await getStripe();
    if (!stripe) {
      return json({ ok: false, error: 'Error inicializando Stripe.', code: 'stripe_init_error' }, 500);
    }

    const baseUrl =
      process.env.NEXT_PUBLIC_APP_URL ||
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : process.env.NEXT_PUBLIC_SITE_URL) ||
      new URL(req.url).origin;
    const normCurrency = normalizeCurrency(currency);

    // SaaS subscription checkout: tenant identity comes only from the authenticated session.
    if (mode === 'subscription') {
      const supabase = createClient();
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        return json({ ok: false, error: 'Debes iniciar sesión para suscribirte.', code: 'auth_required' }, 401);
      }

      const canonicalPriceId = SUBSCRIPTION_PLANS[priceTier]?.priceId;
      if (!canonicalPriceId) {
        return json({ ok: false, error: 'Plan de suscripción inválido.', code: 'invalid_price_tier' }, 400);
      }

      const admin = createServiceClient();
      if (!admin) {
        return json({ ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY no configurada', code: 'service_role_missing' }, 503);
      }

      const { data: profile, error: profileError } = await admin
        .from('profiles')
        .select('email, full_name, stripe_customer_id, stripe_subscription_checkout_session_id')
        .eq('id', user.id)
        .maybeSingle();
      if (profileError) {
        console.error('[checkout] No se pudo leer el perfil de billing:', profileError.message);
        return json({ ok: false, error: 'No se pudo validar el perfil de facturación.', code: 'profile_lookup_failed' }, 500);
      }
      if (!profile) {
        return json({ ok: false, error: 'Perfil no encontrado.', code: 'profile_not_found' }, 404);
      }

      const email = profile.email || user.email;
      let customerId = profile.stripe_customer_id || null;
      if (!customerId && email) {
        // Nunca reutilizar customers por email: un correo compartido o un
        // registro antiguo podría vincular el perfil a otro tenant de Stripe.
        const created = await stripe.customers.create({
          email,
          name: profile.full_name || user.user_metadata?.name || undefined,
          metadata: { storeId: user.id },
        }, { idempotencyKey: `hyuk-customer-${user.id}` });
        customerId = created.id;
        const { error: updateError } = await admin
          .from('profiles')
          .update({ stripe_customer_id: customerId, updated_at: new Date().toISOString() })
          .eq('id', user.id);
        if (updateError) {
          console.error('[checkout] No se pudo guardar stripe_customer_id:', updateError.message);
          throw new Error('No se pudo vincular el customer de Stripe al perfil.');
        }
      }

      // Evitar múltiples suscripciones simultáneas para el mismo tenant.
      // En estados recuperables (past_due/unpaid/incomplete), el usuario debe
      // gestionar la suscripción existente desde el Customer Portal.
      if (customerId) {
        const existingSubscriptions = await stripe.subscriptions.list({
          customer: customerId,
          status: 'all',
          limit: 100,
        });
        const blockingStatuses = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete']);
        const hasExistingSubscription = (existingSubscriptions.data || []).some((subscription) =>
          blockingStatuses.has(subscription.status)
        );
        if (hasExistingSubscription) {
          return json({
            ok: false,
            error: 'Ya existe una suscripción asociada a esta cuenta. Adminístrala desde tu panel de facturación.',
            code: 'subscription_already_exists',
          }, 409);
        }
      }

      // Persistir el último intento permite que los reintentos recuperen la
      // misma sesión y que una compra posterior use una clave nueva. Una clave
      // fija por usuario quedaría asociada a los parámetros del primer plan.
      const previousSessionId = profile.stripe_subscription_checkout_session_id || null;
      let idempotencyKey = `hyuk-subscription-${user.id}`;
      if (previousSessionId) {
        let previousSession;
        try {
          previousSession = await stripe.checkout.sessions.retrieve(previousSessionId);
        } catch (retrieveError) {
          console.error('[checkout] No se pudo recuperar la sesión de suscripción existente:', retrieveError?.message);
          return json({ ok: false, error: 'No se pudo verificar el checkout anterior.', code: 'subscription_session_unavailable' }, 503);
        }

        if (previousSession.status === 'open' && previousSession.url) {
          if (previousSession.metadata?.priceTier !== priceTier) {
            return json({ ok: false, error: 'Ya hay un checkout abierto para otro plan. Termínalo o espera a que expire.', code: 'subscription_checkout_pending' }, 409);
          }
          return json({ ok: true, provider: 'stripe', url: previousSession.url, sessionId: previousSession.id, mode: 'subscription' });
        }
        if (!['expired', 'complete'].includes(previousSession.status)) {
          return json({ ok: false, error: 'El checkout anterior todavía no puede reemplazarse.', code: 'subscription_session_not_reusable' }, 409);
        }
        idempotencyKey = `hyuk-subscription-${user.id}-after-${previousSessionId}`;
      }

      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        payment_method_types: ['card'],
        ...(customerId ? { customer: customerId } : email ? { customer_email: email } : {}),
        line_items: [{ price: canonicalPriceId, quantity: 1 }],
        metadata: { storeId: user.id, priceTier, email: email || '' },
        subscription_data: { trial_period_days: 28 },
        success_url: `${baseUrl}/pricing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${baseUrl}/pricing?checkout=cancelled`,
        allow_promotion_codes: true,
      }, { idempotencyKey });

      // CAS para que dos pestañas no puedan asociar intentos distintos.
      let linkQuery = admin
        .from('profiles')
        .update({ stripe_subscription_checkout_session_id: session.id, updated_at: new Date().toISOString() })
        .eq('id', user.id);
      linkQuery = previousSessionId
        ? linkQuery.eq('stripe_subscription_checkout_session_id', previousSessionId)
        : linkQuery.is('stripe_subscription_checkout_session_id', null);
      const { data: linkedProfiles, error: linkError } = await linkQuery.select('id');
      if (linkError) {
        console.error('[checkout] No se pudo guardar la sesión de suscripción:', linkError.message);
        return json({ ok: false, error: 'No se pudo guardar el checkout. Reintenta.', code: 'subscription_session_link_failed' }, 503);
      }
      if (!linkedProfiles?.length) {
        const { data: currentProfile, error: currentProfileError } = await admin
          .from('profiles')
          .select('stripe_subscription_checkout_session_id')
          .eq('id', user.id)
          .maybeSingle();
        if (currentProfileError || currentProfile?.stripe_subscription_checkout_session_id !== session.id) {
          return json({ ok: false, error: 'Otro checkout de suscripción quedó asociado a esta cuenta.', code: 'subscription_session_link_conflict' }, 409);
        }
      }

      return json({ ok: true, provider: 'stripe', url: session.url, sessionId: session.id, mode: 'subscription' });
    }

    if (!storeId && !orderId) {
      return json({ ok: false, error: 'Falta storeId u orderId.', code: 'missing_context' }, 400);
    }

    // ---- Validate order and extract required data ----
    const adminClient = createServiceClient();
    if (!adminClient) {
      return json({ ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY no configurada', code: 'service_role_missing' }, 503);
    }

    const { data: orderRow, error: orderErr } = await adminClient
      .from('orders')
      .select('id, store_id, items, total_amount, discount_amount, currency, delivery_method, delivery_zone, delivery_fee, status, payment_status, tracking_token, stripe_session_id')
      .eq('id', orderId)
      .maybeSingle();
    if (orderErr || !orderRow) {
      return json({ ok: false, error: 'Pedido no encontrado.', code: 'order_not_found' }, 404);
    }

    // Coherencia de tenancy: si el cliente declara storeId, debe coincidir
    // con la tienda real de la orden (evita sesiones cruzadas/analytics falsos).
    if (storeId && String(storeId) !== String(orderRow.store_id)) {
      return json({ ok: false, error: 'La orden no pertenece a esa tienda.', code: 'store_mismatch' }, 403);
    }

    // Rechazar órdenes ya pagadas o canceladas
    if (orderRow.payment_status === 'paid') {
      return json({ ok: false, error: 'Esta orden ya ha sido pagada.', code: 'order_already_paid' }, 400);
    }
    if (orderRow.status === 'cancelled') {
      return json({ ok: false, error: 'Esta orden ha sido cancelada.', code: 'order_cancelled' }, 400);
    }

    // Recomputar total autoritativo desde la BD
    const verified = await recomputeAuthoritativeTotal(adminClient, orderRow);
    if (!verified.ok) {
      return json({ ok: false, error: verified.error, code: 'order_validation_failed' }, verified.status);
    }

    // El total confiable es el RECALCULADO; si además difiere del almacenado,
    // se rechaza explícitamente (la orden quedó desactualizada/tamperada).
    const expectedTotal = verified.total;
    const storedTotal = round2(orderRow.total_amount);
    if (Math.abs(expectedTotal - storedTotal) > 0.01) {
      return json(
        { ok: false, error: 'El total del pedido cambió. Vuelve a confirmar tu pedido con los precios actuales.', code: 'order_total_mismatch' },
        400
      );
    }

    const normCurrencyRow = orderRow.currency || currency;

    const unitAmount = Math.round(expectedTotal * 100);
    if (!unitAmount || unitAmount <= 0) {
      return json({ ok: false, error: 'El total es 0 o inválido.', code: 'empty_cart' }, 400);
    }

    // Construir URLs seguras de mismo origen (NUNCA usar los valores enviados por el cliente)
    // Incluir tracking_token para que /pedido/[id] funcione después del pago
    const trackingToken = orderRow.tracking_token;
    const successUrl = `${baseUrl}/pedido/${orderRow.id}?t=${trackingToken}&paid=1&storeId=${orderRow.store_id}`;
    const cancelUrl = `${baseUrl}/`;

    // Reutilizar una sesión existente mientras siga abierta. Si expiró,
    // la siguiente sesión usa una clave derivada de la anterior para que
    // peticiones concurrentes compartan exactamente la misma creación.
    let previousSessionId = orderRow.stripe_session_id || null;
    let idempotencyKey = `hyuk-order-${orderRow.id}`;
    if (previousSessionId) {
      let previousSession;
      try {
        previousSession = await stripe.checkout.sessions.retrieve(previousSessionId);
      } catch (retrieveError) {
        console.error('[checkout] No se pudo recuperar la sesión existente:', retrieveError?.message);
        return json({ ok: false, error: 'No se pudo verificar la sesión de pago existente.', code: 'existing_session_unavailable' }, 503);
      }
      if (previousSession.status === 'open' && previousSession.url) {
        return json({ ok: true, provider: 'stripe', url: previousSession.url, sessionId: previousSession.id, mode: 'payment' });
      }
      if (previousSession.status !== 'expired') {
        return json({ ok: false, error: 'El pago de este pedido ya está en proceso. Espera la confirmación antes de intentarlo de nuevo.', code: 'checkout_session_not_reusable' }, 409);
      }
      idempotencyKey = `hyuk-order-${orderRow.id}-after-${previousSessionId}`;
    }

    // Parámetros totalmente derivados de la orden: mismo payload para todas
    // las peticiones concurrentes que compartan la clave de idempotencia.
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      line_items: [{
        price_data: {
          currency: normalizeCurrency(normCurrencyRow),
          unit_amount: unitAmount,
          product_data: { name: `Pedido #${orderRow.id}` },
        },
        quantity: 1,
      }],
      metadata: {
        storeId: orderRow.store_id,
        orderId: orderRow.id,
        currency: normalizeCurrency(normCurrencyRow),
      },
      success_url: successUrl,
      cancel_url: cancelUrl,
    }, { idempotencyKey });

    // Enlace condicional: no sobrescribe una sesión que otra petición haya
    // asociado. Si otra petición ganó la carrera, ambas deben apuntar a la
    // misma sesión Stripe gracias a la clave de idempotencia.
    let linkQuery = adminClient
      .from('orders')
      .update({ stripe_session_id: session.id, payment_provider: 'stripe' })
      .eq('id', orderRow.id);
    linkQuery = previousSessionId
      ? linkQuery.eq('stripe_session_id', previousSessionId)
      : linkQuery.is('stripe_session_id', null);
    const { data: linkedRows, error: linkError } = await linkQuery.select('stripe_session_id');
    if (linkError) {
      console.error('[checkout] No se pudo enlazar stripe_session_id:', linkError.message);
      return json({ ok: false, error: 'No se pudo guardar la sesión de pago. Reintenta el checkout.', code: 'session_link_failed' }, 503);
    }
    if (!linkedRows?.length) {
      const { data: currentOrder, error: currentOrderError } = await adminClient
        .from('orders')
        .select('stripe_session_id')
        .eq('id', orderRow.id)
        .maybeSingle();
      if (currentOrderError || currentOrder?.stripe_session_id !== session.id) {
        return json({ ok: false, error: 'Otra sesión de pago está asociada a este pedido.', code: 'session_link_conflict' }, 409);
      }
    }

    return json({ ok: true, provider: 'stripe', url: session.url, sessionId: session.id, mode: 'payment' });

  } catch (err) {
    console.error('[checkout] create-preference error:', err?.message);
    return json(
      { ok: false, error: 'Error creando la preferencia de pago. Intenta de nuevo.', code: 'checkout_error' },
      500
    );
  }
}
