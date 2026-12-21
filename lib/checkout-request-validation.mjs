export const MAX_CHECKOUT_BODY_BYTES = 16 * 1024;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function optionalString(value, maxLength, field) {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') return { ok: false, error: `${field}_invalid` };
  const normalized = value.trim();
  if (normalized.length > maxLength) return { ok: false, error: `${field}_too_long` };
  return { ok: true, value: normalized || null };
}

function optionalUuid(value, field) {
  const parsed = optionalString(value, 36, field);
  if (!parsed.ok) return parsed;
  if (parsed.value && !UUID_PATTERN.test(parsed.value)) {
    return { ok: false, error: `${field}_invalid` };
  }
  return parsed;
}

export function parseCheckoutRequest(raw) {
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'invalid_json' };
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'invalid_body' };
  }

  const mode = body.mode === undefined ? 'payment' : body.mode;
  if (typeof mode !== 'string' || !['payment', 'subscription'].includes(mode)) {
    return { ok: false, error: 'mode_invalid' };
  }

  const storeId = optionalUuid(body.storeId, 'store_id');
  const orderId = optionalUuid(body.orderId, 'order_id');
  const description = optionalString(body.description, 120, 'description');
  const priceTier = optionalString(body.priceTier ?? 'pro', 32, 'price_tier');
  const currency = optionalString(body.currency ?? 'DOP', 3, 'currency');

  for (const result of [storeId, orderId, description, priceTier, currency]) {
    if (!result.ok) return result;
  }

  const normalizedCurrency = (currency.value || 'DOP').toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
    return { ok: false, error: 'currency_invalid' };
  }
  if (mode === 'payment' && !orderId.value) {
    return { ok: false, error: 'order_id_required' };
  }

  const rawCustomer = body.customer ?? {};
  if (!rawCustomer || typeof rawCustomer !== 'object' || Array.isArray(rawCustomer)) {
    return { ok: false, error: 'customer_invalid' };
  }

  const customer = {};
  for (const [field, maxLength] of [
    ['name', 120],
    ['phone', 32],
    ['email', 254],
    ['address', 500],
    ['notes', 1000],
  ]) {
    const parsed = optionalString(rawCustomer[field], maxLength, `customer_${field}`);
    if (!parsed.ok) return parsed;
    if (parsed.value !== null) customer[field] = parsed.value;
  }

  if (customer.email && !EMAIL_PATTERN.test(customer.email)) {
    return { ok: false, error: 'customer_email_invalid' };
  }

  return {
    ok: true,
    value: {
      mode,
      storeId: storeId.value,
      orderId: orderId.value,
      description: description.value,
      priceTier: priceTier.value || 'pro',
      currency: normalizedCurrency,
      customer,
    },
  };
}

export async function readBoundedCheckoutBody(request) {
  const contentLength = request.headers.get('content-length');
  if (contentLength && /^\d+$/.test(contentLength)
      && Number(contentLength) > MAX_CHECKOUT_BODY_BYTES) {
    return null;
  }
  if (!request.body) return '';

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_CHECKOUT_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
