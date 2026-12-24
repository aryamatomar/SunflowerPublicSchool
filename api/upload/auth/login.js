import {
  checkRateLimit,
  checkSameOrigin,
  getClientIp,
  isAuthConfigured,
  readJsonBody,
  resetRateLimit,
  sendJson,
  setSessionCookie,
  verifySharedPassword,
} from '../../_lib/auth.js';

const MAX_FAILED_ATTEMPTS = 10;
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  if (!checkSameOrigin(req)) {
    return sendJson(res, 403, { error: 'Invalid request origin.' });
  }

  if (!isAuthConfigured()) {
    return sendJson(res, 503, {
      error:
        'Upload password is not configured yet. Set GALLERY_UPLOAD_PASSWORD in Vercel Environment Variables.',
    });
  }

  const rateKey = `login:${getClientIp(req)}`;
  const rate = checkRateLimit(rateKey, MAX_FAILED_ATTEMPTS, RATE_WINDOW_MS);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    return sendJson(res, 429, {
      error: 'Too many password attempts. Please wait a few minutes and try again.',
    });
  }

  const body = await readJsonBody(req);
  if (!body) {
    return sendJson(res, 400, { error: 'Invalid JSON payload.' });
  }

  const password = typeof body.password === 'string' ? body.password : '';
  if (!password) {
    return sendJson(res, 400, { error: 'Please enter the school upload password.' });
  }

  if (!verifySharedPassword(password)) {
    return sendJson(res, 401, { error: 'Incorrect password. Please try again.' });
  }

  resetRateLimit(rateKey);
  setSessionCookie(req, res);

  return sendJson(res, 200, {
    authenticated: true,
  });
}

