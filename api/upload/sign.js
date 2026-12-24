import {
  checkRateLimit,
  getClientIp,
  readJsonBody,
  requireUploadAuth,
  sendJson,
} from '../_lib/auth.js';
import { createSignedUploadTicket, getCloudinaryConfig } from '../_lib/cloudinary.js';
import {
  ALLOWED_MIME_TYPES,
  isAllowedExtension,
  MAX_UPLOAD_SIZE_BYTES,
  sanitizeText,
} from '../_lib/validation.js';

const MAX_SIGNS_PER_WINDOW = 80;
const SIGN_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  if (!requireUploadAuth(req, res)) {
    return;
  }

  const { cloudinaryConfigured } = getCloudinaryConfig();
  if (!cloudinaryConfigured) {
    return sendJson(res, 503, {
      error:
        'Cloudinary is not configured yet. Please set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in Vercel Environment Variables.',
    });
  }

  const rate = checkRateLimit(`sign:${getClientIp(req)}`, MAX_SIGNS_PER_WINDOW, SIGN_WINDOW_MS);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    return sendJson(res, 429, {
      error: 'Upload rate limit reached. Please wait a couple of minutes before uploading more photographs.',
    });
  }

  const body = await readJsonBody(req);
  if (!body) {
    return sendJson(res, 400, { error: 'Invalid JSON payload.' });
  }

  const fileName = sanitizeText(body.fileName, 180);
  const contentType = sanitizeText(body.contentType, 50).toLowerCase();
  const fileSize = Number(body.fileSize || 0);
  const eventName = sanitizeText(body.eventName, 120);
  const eventId = sanitizeText(body.eventId, 80);
  const eventDate = sanitizeText(body.eventDate, 40);

  if (!ALLOWED_MIME_TYPES[contentType] && !isAllowedExtension(fileName)) {
    return sendJson(res, 400, {
      error: 'Unsupported file type. Only JPG, JPEG, PNG, and WebP photographs are allowed.',
    });
  }

  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_UPLOAD_SIZE_BYTES) {
    return sendJson(res, 400, {
      error: 'Photograph file size must be between 1 byte and 10 MB.',
    });
  }

  if (!eventName && !eventId) {
    return sendJson(res, 400, {
      error: 'Please enter an event name for these photographs.',
    });
  }

  try {
    const ticket = createSignedUploadTicket({ eventName, eventId, eventDate });
    return sendJson(res, 200, ticket);
  } catch (err) {
    console.error('[api/upload/sign] Error:', err?.message);
    return sendJson(res, 500, {
      error: 'Unable to authorize upload right now. Please try again.',
    });
  }
}

