export const MAX_ANALYTICS_BODY_BYTES = 16 * 1024;
const MAX_METADATA_BYTES = 4 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_EVENTS = new Set([
  'page_view',
  'view_product',
  'add_to_cart',
  'checkout_start',
  'purchase',
  'whatsapp_click',
]);


export async function readBoundedAnalyticsBody(request) {
  if (!request?.body || typeof request.body.getReader !== 'function') return null;

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_ANALYTICS_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export function parseAnalyticsPayload(raw) {
  if (typeof raw !== 'string' || new TextEncoder().encode(raw).byteLength > MAX_ANALYTICS_BODY_BYTES) {
    return { ok: false };
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false };
  }

  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    typeof body.storeId !== 'string' ||
    !UUID_PATTERN.test(body.storeId) ||
    typeof body.event !== 'string' ||
    !ALLOWED_EVENTS.has(body.event)
  ) {
    return { ok: false };
  }

  const sessionId = body.sessionId ?? null;
  if (sessionId !== null && (typeof sessionId !== 'string' || sessionId.length > 128)) {
    return { ok: false };
  }

  const metadata = body.metadata ?? {};
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return { ok: false };
  }

  try {
    if (new TextEncoder().encode(JSON.stringify(metadata)).byteLength > MAX_METADATA_BYTES) {
      return { ok: false };
    }
  } catch {
    return { ok: false };
  }

  return {
    ok: true,
    value: {
      storeId: body.storeId,
      event: body.event,
      sessionId,
      metadata,
    },
  };
}
