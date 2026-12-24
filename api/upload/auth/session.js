import { isUploadAuthenticated, sendJson } from '../../_lib/auth.js';
import { getCloudinaryConfig } from '../../_lib/cloudinary.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');

  const { fullyConfigured, cloudinaryConfigured, uploadPasswordSet } = getCloudinaryConfig();
  const authenticated = fullyConfigured ? isUploadAuthenticated(req) : false;

  return sendJson(res, 200, {
    authenticated,
    configured: fullyConfigured,
    cloudinaryConfigured,
    uploadPasswordSet,
  });
}

