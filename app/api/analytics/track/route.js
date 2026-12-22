// =============================================================
// /api/analytics/track — Ingesta pública de eventos con validación,
// límite por IP y escritura privilegiada exclusivamente en servidor.
// =============================================================
import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/service-role';
import { RateLimiters, clientIp, rateLimitResponse } from '@/lib/rate-limit';
import { MAX_ANALYTICS_BODY_BYTES, parseAnalyticsPayload, readBoundedAnalyticsBody } from '@/lib/analytics-validation.mjs';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const rl = RateLimiters.analytics.check(`ip:${clientIp(request)}`);
    if (!rl.ok) return rateLimitResponse(rl.retryAfter);

    const contentLength = Number(request.headers.get('content-length'));
    if (Number.isFinite(contentLength) && contentLength > MAX_ANALYTICS_BODY_BYTES) {
      return new NextResponse(null, { status: 204 });
    }

    const rawBody = await readBoundedAnalyticsBody(request);
    if (rawBody === null) return new NextResponse(null, { status: 204 });

    const parsed = parseAnalyticsPayload(rawBody);
    if (!parsed.ok) return new NextResponse(null, { status: 204 });

    const { storeId, event, sessionId, metadata } = parsed.value;
    const supabase = createServiceClient();

    // No degradar a anon: el INSERT público se revoca en la BD.
    if (!supabase) {
      console.error('[analytics] service role no configurado');
      return new NextResponse(null, { status: 204 });
    }

    const { error } = await supabase.from('analytics_events').insert({
      store_id: storeId,
      event,
      session_id: sessionId,
      metadata,
    });

    if (error) {
      console.warn('[analytics] no se pudo registrar evento:', event, error.message);
    }

    return new NextResponse(null, { status: 204 });
  } catch {
    return new NextResponse(null, { status: 204 });
  }
}
