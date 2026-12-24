import { sendJson } from './_lib/auth.js';
import { getCloudinaryConfig } from './_lib/cloudinary.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  const { cloudinaryConfigured, uploadPasswordSet, fullyConfigured } = getCloudinaryConfig();
  return sendJson(res, 200, {
    ok: true,
    configured: fullyConfigured,
    cloudinaryConfigured,
    uploadPasswordSet,
  });
}
