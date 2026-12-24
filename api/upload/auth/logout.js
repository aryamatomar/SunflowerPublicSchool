import { checkSameOrigin, clearSessionCookie, sendJson } from '../../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  if (!checkSameOrigin(req)) {
    return sendJson(res, 403, { error: 'Invalid request origin.' });
  }

  clearSessionCookie(req, res);
  return sendJson(res, 200, { ok: true, authenticated: false });
}

