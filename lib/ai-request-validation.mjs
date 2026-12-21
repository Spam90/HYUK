export const MAX_AI_IMAGE_BODY_BYTES = 6_900_000;
export const MAX_AI_TEXT_BODY_BYTES = 4 * 1024;

export async function readBoundedJsonBody(request, maxBytes) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new TypeError('maxBytes debe ser un entero positivo');
  }

  const contentLength = Number(request?.headers?.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, status: 413 };
  }

  if (!request?.body || typeof request.body.getReader !== 'function') {
    return { ok: false, status: 400 };
  }

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400 };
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
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, status: 400 };
    }
    return { ok: true, value };
  } catch {
    return { ok: false, status: 400 };
  }
}

const THEME_COLORS = [
  'primaryColor',
  'secondaryColor',
  'backgroundColor',
  'cardBackgroundColor',
  'textColor',
  'accentColor',
];
const THEME_FONTS = new Set([
  'font-sans',
  'font-poppins',
  'font-montserrat',
  'font-playfair',
  'font-outfit',
  'font-space-grotesk',
]);
const THEME_RADII = new Set([
  'rounded-none',
  'rounded-lg',
  'rounded-xl',
  'rounded-2xl',
  'rounded-full',
]);

export function validateGeneratedTheme(theme) {
  if (!theme || typeof theme !== 'object' || Array.isArray(theme)) {
    return { ok: false };
  }

  const expectedKeys = [...THEME_COLORS, 'fontFamily', 'borderRadius'];
  if (
    Object.keys(theme).length !== expectedKeys.length ||
    expectedKeys.some((key) => !Object.hasOwn(theme, key))
  ) {
    return { ok: false };
  }

  if (
    THEME_COLORS.some((key) => typeof theme[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(theme[key])) ||
    !THEME_FONTS.has(theme.fontFamily) ||
    !THEME_RADII.has(theme.borderRadius)
  ) {
    return { ok: false };
  }

  return { ok: true, value: theme };
}
