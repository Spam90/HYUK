// =============================================================
// /api/analytics/track — Registra un evento de análisis (visitas,
// vista de producto, add_to_cart, checkout_start, purchase, wa_click).
//
// POST { storeId, event, sessionId?, metadata? }
// Este endpoint usa el cliente del SERVIDOR con RLS pública de INSERT,
// así el visitante anónimo puede registrar eventos sin exponer nada.
// Los errores de esquema/res o de red se tragan silenciosamente para
// NUNCA romper la experiencia ni ensuciar la consola del navegador.
// =============================================================
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { RateLimiters, clientIp, rateLimitResponse } from '@/lib/rate-limit';
import { MAX_ANALYTICS_BODY_BYTES, parseAnalyticsPayload, readBoundedAnalyticsBody } from '@/lib/analytics-validation.mjs';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    // Rate limit por IP (ingestión pública; evita inflar la BD de eventos).
    const rl = RateLimiters.analytics.check(`ip:${clientIp(request)}`);
    if (!rl.ok) return rateLimitResponse(rl.retryAfter);

    const contentLength = Number(request.headers.get('content-length'));
    if (Number.isFinite(contentLength) && contentLength > MAX_ANALYTICS_BODY_BYTES) {
      return new NextResponse(null, { status: 204 });
    }

    const rawBody = await readBoundedAnalyticsBody(request);
    if (rawBody === null) return new NextResponse(null, { status: 204 });
    const parsed = parseAnalyticsPayload(rawBody);
    if (!parsed.ok) {
      // No es un evento válido: responder 204 sin drama (nunca romper UX).
      return new NextResponse(null, { status: 204 });
    }

    const { storeId, event, sessionId, metadata } = parsed.value;

    const supabase = createClient();
    const { error } = await supabase.from('analytics_events').insert({
      store_id: storeId,
      event,
      session_id: sessionId,
      metadata,
    });

    if (error) {
      // Tabla no existe / RLS → no romper nada, log en servidor.
      console.warn('[analytics] no se pudo registrar evento:', event, error.message);
    }

    return new NextResponse(null, { status: 204 });
  } catch {
    return new NextResponse(null, { status: 204 });
  }
}