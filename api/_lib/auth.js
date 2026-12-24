import crypto from 'node:crypto';

export const SESSION_COOKIE = 'sf_upload_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24; // 24 hours

// Lightweight in-memory rate limiter (effective on warm serverless instances)
const rateBuckets = new Map();

export function getClientIp(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.headers?.['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
}

export function checkRateLimit(bucketKey, maxRequests, windowMs) {
  const now = Date.now();
  const entry = rateBuckets.get(bucketKey);

  if (!entry || now > entry.resetAt) {
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    // Keep map bounded on long-lived warm instances
    if (rateBuckets.size > 500) {
      for (const [k, v] of rateBuckets.entries()) {
        if (now > v.resetAt) rateBuckets.delete(k);
      }
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (entry.count >= maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  entry.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

export function resetRateLimit(bucketKey) {
  rateBuckets.delete(bucketKey);
}

export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }

  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 256 * 1024) {
        resolve(null);
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

export function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function isSecureRequest(req) {
  const proto = req.headers?.['x-forwarded-proto'];
  if (proto) {
    return String(proto).split(',')[0].trim() === 'https';
  }
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

function serializeCookie(name, value, { maxAge, secure }) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function checkSameOrigin(req) {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const origin = req.headers?.origin;
  if (!origin) return true;

  const host = req.headers?.['x-forwarded-host'] || req.headers?.host;
  if (!host) return false;

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function isAuthConfigured() {
  return Boolean(process.env.GALLERY_UPLOAD_PASSWORD);
}

/**
 * Constant-time password verification using SHA-256 digests so comparison
 * never leaks password length or prefix matches.
 */
export function verifySharedPassword(providedPassword) {
  const expected = process.env.GALLERY_UPLOAD_PASSWORD;
  if (!expected || typeof providedPassword !== 'string' || providedPassword.length === 0) {
    return false;
  }

  const expectedHash = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const providedHash = crypto.createHash('sha256').update(providedPassword, 'utf8').digest();
  return crypto.timingSafeEqual(expectedHash, providedHash);
}

/**
 * Derives a stateless signing key bound to the current GALLERY_UPLOAD_PASSWORD
 * and CLOUDINARY_API_SECRET. Changing the shared password immediately invalidates
 * all previously issued session cookies.
 */
function getSigningKey() {
  const password = process.env.GALLERY_UPLOAD_PASSWORD || '';
  const apiSecret = process.env.CLOUDINARY_API_SECRET || '';
  return crypto
    .createHmac('sha256', `${password}|${apiSecret}`)
    .update('sunflower-gallery-upload-session-v1')
    .digest();
}

export function createSessionToken() {
  const now = Date.now();
  const payload = {
    role: 'uploader',
    iat: now,
    exp: now + SESSION_MAX_AGE_SECONDS * 1000,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningKey())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token) {
  if (!isAuthConfigured() || typeof token !== 'string') return false;

  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;

  const encodedPayload = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) return false;

  const expectedSig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encodedPayload)
    .digest('base64url');

  const a = Buffer.from(expectedSig, 'utf8');
  const b = Buffer.from(providedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (payload?.role !== 'uploader') return false;
    if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}

export function setSessionCookie(req, res) {
  const token = createSessionToken();
  res.setHeader(
    'Set-Cookie',
    serializeCookie(SESSION_COOKIE, token, {
      maxAge: SESSION_MAX_AGE_SECONDS,
      secure: isSecureRequest(req),
    })
  );
}

export function clearSessionCookie(req, res) {
  res.setHeader(
    'Set-Cookie',
    serializeCookie(SESSION_COOKIE, '', {
      maxAge: 0,
      secure: isSecureRequest(req),
    })
  );
}

export function isUploadAuthenticated(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  return verifySessionToken(token);
}

export function requireUploadAuth(req, res) {
  if (!checkSameOrigin(req)) {
    sendJson(res, 403, { error: 'Invalid request origin.' });
    return false;
  }

  if (!isUploadAuthenticated(req)) {
    sendJson(res, 401, {
      error: 'Unauthorized. Please enter the school upload password first.',
    });
    return false;
  }

  return true;
}

