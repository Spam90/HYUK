import test from 'node:test';
import assert from 'node:assert/strict';
import { validateImageFile } from '../lib/image-validation.mjs';

const MAX_SIZE = 1024;
const signatures = {
  'image/jpeg': [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/webp': [0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50],
  'image/gif': [0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
};

function makeFile(type, bytes) {
  const data = Uint8Array.from(bytes);
  return {
    type,
    size: data.length,
    slice(start, end) {
      return new Blob([data.slice(start, end)]);
    },
  };
}

for (const [mime, signature] of Object.entries(signatures)) {
  test(`accepts ${mime} when its binary signature matches`, async () => {
    assert.equal(await validateImageFile(makeFile(mime, signature), MAX_SIZE), null);
  });
}

test('rejects an allowed MIME type with a mismatched binary signature', async () => {
  assert.equal(
    await validateImageFile(makeFile('image/png', signatures['image/jpeg']), MAX_SIZE),
    'invalid_signature'
  );
});

test('rejects unsupported MIME types even when the bytes resemble an image', async () => {
  assert.equal(
    await validateImageFile(makeFile('image/svg+xml', signatures['image/png']), MAX_SIZE),
    'invalid_type'
  );
});

test('rejects empty and oversized files', async () => {
  assert.equal(await validateImageFile(makeFile('image/png', []), MAX_SIZE), 'invalid_size');
  assert.equal(
    await validateImageFile(makeFile('image/png', signatures['image/png']), 4),
    'invalid_size'
  );
});

test('rejects objects that are not file-like', async () => {
  assert.equal(await validateImageFile({ type: 'image/png', size: 8 }, MAX_SIZE), 'invalid_file');
});
