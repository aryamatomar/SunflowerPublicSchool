import crypto from 'node:crypto';

export const ALLOWED_MIME_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export const ALLOWED_FORMATS = ['jpg', 'jpeg', 'png', 'webp'];
export const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per photo (Cloudinary free-tier limit)

export function sanitizeText(value, maxLength = 120) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export function slugify(value, fallback = 'school-gallery-updates') {
  const cleaned = String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  return cleaned || fallback;
}

export function titleFromSlug(slug) {
  return String(slug || 'School Gallery Updates')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

export function isAllowedExtension(fileName) {
  if (typeof fileName !== 'string') return false;
  const lower = fileName.toLowerCase().trim();
  return ALLOWED_FORMATS.some((ext) => lower.endsWith(`.${ext}`));
}

/**
 * Escapes values for Cloudinary `context` parameter (`key=value|key=value`).
 */
export function escapeCloudinaryContextValue(value, maxLength = 140) {
  return sanitizeText(String(value || ''), maxLength)
    .replace(/\\/g, '')
    .replace(/\|/g, ' ')
    .replace(/=/g, ':');
}

export function getCurrentAcademicYear() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const start = month >= 4 ? year : year - 1;
  return `${start}–${String(start + 1).slice(-2)}`;
}

export function formatReadableDate(dateInput) {
  if (!dateInput) {
    return new Date().toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }
  const parsed = new Date(dateInput);
  if (Number.isNaN(parsed.getTime())) {
    return sanitizeText(dateInput, 60);
  }
  return parsed.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function generateShortId() {
  return crypto.randomBytes(4).toString('hex');
}
