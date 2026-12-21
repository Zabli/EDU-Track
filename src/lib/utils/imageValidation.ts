export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

export const MAX_PAYMENT_PROOF_BYTES = 4 * 1024 * 1024; // 4 MB
export const PAYMENT_PROOF_CLIENT_SHRINK_THRESHOLD_BYTES = 1.5 * 1024 * 1024; // 1.5 MB
export const PAYMENT_PROOF_MAX_DIMENSION = 1600;
export const PAYMENT_PROOF_BUCKET = 'payment-proofs';
export const PAYMENT_PROOF_SIGNED_URL_TTL_SECONDS = 300; // 5 minutes

export interface DetectedImageFormat {
  ext: 'png' | 'jpg' | 'webp';
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
}

/**
 * Detects real PNG, JPG, or WebP format from magic bytes (never trusts file name).
 */
export function detectRealImageFormat(buffer: Buffer | Uint8Array): DetectedImageFormat | null {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 && // R
    buffer[1] === 0x49 && // I
    buffer[2] === 0x46 && // F
    buffer[3] === 0x46 && // F
    buffer[8] === 0x57 && // W
    buffer[9] === 0x45 && // E
    buffer[10] === 0x42 && // B
    buffer[11] === 0x50 // P
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

export function isMatchingDeclaredMime(
  declaredMime: string,
  detectedExt: 'png' | 'jpg' | 'webp'
): boolean {
  const normalized = declaredMime.toLowerCase();
  if (detectedExt === 'png') return normalized === 'image/png';
  if (detectedExt === 'jpg') return normalized === 'image/jpeg' || normalized === 'image/jpg';
  if (detectedExt === 'webp') return normalized === 'image/webp';
  return false;
}

/**
 * Validates an uploaded image file against maxBytes, declared MIME, and real magic bytes.
 */
export function validateImageUploadBytes(params: {
  size: number;
  declaredMime?: string | null;
  buffer: Buffer | Uint8Array;
  maxBytes: number;
  maxLabel?: string;
}): { ok: true; format: DetectedImageFormat } | { ok: false; message: string } {
  const { size, buffer, maxBytes } = params;
  const maxLabel = params.maxLabel || `${Math.round(maxBytes / (1024 * 1024))} MB`;
  const declaredMime = (params.declaredMime || '').trim().toLowerCase();

  if (size <= 0 || buffer.length === 0) {
    return { ok: false, message: 'No image file provided.' };
  }

  if (size > maxBytes || buffer.length > maxBytes) {
    return {
      ok: false,
      message: `Image file is too large. Maximum allowed size is ${maxLabel}.`,
    };
  }

  if (declaredMime.includes('svg')) {
    return {
      ok: false,
      message: 'Wrong file type. Only PNG, JPG, and WebP images are allowed (SVG is not supported).',
    };
  }

  if (declaredMime && !ALLOWED_IMAGE_MIME_TYPES.has(declaredMime)) {
    return {
      ok: false,
      message: 'Wrong file type. Only PNG, JPG, and WebP images are allowed.',
    };
  }

  const detected = detectRealImageFormat(buffer);
  if (!detected) {
    const headerSlice = buffer.subarray(0, 256);
    const headerText = Buffer.from(headerSlice).toString('utf8').trimStart().toLowerCase();
    if (headerText.includes('<svg')) {
      return {
        ok: false,
        message: 'Wrong file type. SVG files are not allowed; please upload a PNG, JPG, or WebP image.',
      };
    }
    return {
      ok: false,
      message: 'Wrong file type. Only real PNG, JPG, and WebP image files are allowed.',
    };
  }

  if (declaredMime && !isMatchingDeclaredMime(declaredMime, detected.ext)) {
    return {
      ok: false,
      message: 'File content does not match the image type. Only valid PNG, JPG, and WebP images are allowed.',
    };
  }

  return { ok: true, format: detected };
}
