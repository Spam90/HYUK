const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function detectImageMime(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }

  return null;
}

/**
 * Returns null for a valid image or a stable validation reason.
 * Only reads the first 12 bytes; the full upload remains streamed to Storage.
 */
export async function validateImageFile(file, maxSize) {
  if (!file || typeof file.slice !== 'function' || typeof file.type !== 'string') {
    return 'invalid_file';
  }

  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return 'invalid_type';
  }

  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > maxSize) {
    return 'invalid_size';
  }

  try {
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    return detectImageMime(header) === file.type ? null : 'invalid_signature';
  } catch {
    return 'invalid_signature';
  }
}
