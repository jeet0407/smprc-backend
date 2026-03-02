import { Transform } from 'class-transformer';

/**
 * Strip HTML tags, script content, event handlers, and dangerous URI schemes
 * from a string value. Used as server-side defense against XSS.
 */
export function stripHtml(value: string): string {
  if (!value || typeof value !== 'string') return value;

  return (
    value
      // Remove script tags and their content
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      // Remove iframe tags and their content
      .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
      // Remove style tags and their content
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
      // Remove event handlers (on*)
      .replace(/\s*on\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]*)/gi, '')
      // Remove javascript: and data: URIs
      .replace(/(?:javascript|data)\s*:/gi, '')
      // Remove all remaining HTML tags
      .replace(/<\/?[^>]+(>|$)/g, '')
      .trim()
  );
}

/**
 * Class-transformer decorator that sanitizes a string DTO field.
 * Apply to any @IsString() field to auto-strip XSS payloads.
 *
 * @example
 *   @SanitizeHtml()
 *   @IsString()
 *   subject: string;
 */
export function SanitizeHtml(): PropertyDecorator {
  return Transform(({ value }) => {
    if (typeof value === 'string') {
      return stripHtml(value);
    }
    return value as unknown;
  });
}

/**
 * Validate image file magic bytes on the server side.
 * Returns true if the buffer starts with a valid PNG, JPEG, or WebP signature.
 */
export function isValidImageBuffer(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 12) return false;

  // PNG: 89 50 4E 47
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;

  // JPEG: FF D8 FF
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;

  // WebP: RIFF....WEBP
  const isWebp =
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50;

  return isPng || isJpeg || isWebp;
}

/**
 * Check whether a filename contains suspicious characters that might
 * indicate path traversal or injection attacks.
 */
export function isSafeFilename(filename: string): boolean {
  // Reject path traversal attempts
  if (
    filename.includes('..') ||
    filename.includes('/') ||
    filename.includes('\\')
  ) {
    return false;
  }
  // Reject special shell/HTML characters
  const suspiciousPattern = /[<>'";&|`$(){}[\]]/;
  return !suspiciousPattern.test(filename);
}
