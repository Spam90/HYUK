import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_AI_IMAGE_BODY_BYTES,
  MAX_AI_TEXT_BODY_BYTES,
  readBoundedJsonBody,
  validateGeneratedTheme,
} from '../lib/ai-request-validation.mjs';

function request(body, headers = {}) {
  return new Request('http://localhost/api/ai/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });
}

test('reads a valid JSON object within the configured limit', async () => {
  const response = await readBoundedJsonBody(request(JSON.stringify({ productName: 'Café' })), MAX_AI_TEXT_BODY_BYTES);
  assert.deepEqual(response, { ok: true, value: { productName: 'Café' } });
});

test('rejects malformed JSON, arrays, primitives and empty bodies', async () => {
  for (const body of ['{', '[]', 'null', '42', '']) {
    const result = await readBoundedJsonBody(request(body), MAX_AI_TEXT_BODY_BYTES);
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  }
});

test('rejects a body exceeding the limit based on Content-Length', async () => {
  const result = await readBoundedJsonBody(
    request('{}', { 'content-length': String(MAX_AI_TEXT_BODY_BYTES + 1) }),
    MAX_AI_TEXT_BODY_BYTES,
  );
  assert.deepEqual(result, { ok: false, status: 413 });
});

test('rejects a streamed body exceeding the limit without parsing it', async () => {
  const result = await readBoundedJsonBody(
    request(JSON.stringify({ imageBase64: 'x'.repeat(MAX_AI_IMAGE_BODY_BYTES) })),
    MAX_AI_IMAGE_BODY_BYTES,
  );
  assert.deepEqual(result, { ok: false, status: 413 });
});

test('allows an image request body within the image limit', async () => {
  const result = await readBoundedJsonBody(
    request(JSON.stringify({ imageBase64: 'x'.repeat(1024) })),
    MAX_AI_IMAGE_BODY_BYTES,
  );
  assert.equal(result.ok, true);
  assert.equal(result.value.imageBase64.length, 1024);
});


const validTheme = {
  primaryColor: '#112233',
  secondaryColor: '#223344',
  backgroundColor: '#334455',
  cardBackgroundColor: '#445566',
  textColor: '#556677',
  accentColor: '#667788',
  fontFamily: 'font-sans',
  borderRadius: 'rounded-xl',
};

test('accepts generated themes with six hex colors and supported design tokens', () => {
  assert.deepEqual(validateGeneratedTheme(validTheme), { ok: true, value: validTheme });
});

test('rejects CSS injection, unsupported tokens and incomplete generated themes', () => {
  assert.equal(validateGeneratedTheme({ ...validTheme, primaryColor: 'red; background:url(javascript:alert(1))' }).ok, false);
  assert.equal(validateGeneratedTheme({ ...validTheme, fontFamily: 'system-ui; color:red' }).ok, false);
  assert.equal(validateGeneratedTheme({ ...validTheme, borderRadius: '9999px' }).ok, false);
  const { accentColor, ...missingColor } = validTheme;
  assert.equal(validateGeneratedTheme(missingColor).ok, false);
  assert.equal(validateGeneratedTheme({ ...validTheme, extra: 'unexpected' }).ok, false);
});
