import { sendJson } from '../_lib/auth.js';
import { fetchCloudinaryGalleryAlbums } from '../_lib/cloudinary.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  try {
    const bypassCache = req.query?.fresh === '1';
    const result = await fetchCloudinaryGalleryAlbums({ bypassCache });

    if (!result.configured) {
      res.setHeader('Cache-Control', 'no-store');
      return sendJson(res, 200, {
        configured: false,
        albums: [],
      });
    }

    if (bypassCache) {
      res.setHeader('Cache-Control', 'no-store');
    } else {
      // Short edge cache so newly uploaded photos show up promptly without
      // exhausting Cloudinary's free-tier Admin API quota.
      res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=20');
    }

    return sendJson(res, 200, {
      configured: true,
      albums: result.albums,
    });
  } catch (err) {
    console.error('[api/gallery] Error:', err?.message);
    return sendJson(res, 500, {
      configured: true,
      error: 'Unable to load latest gallery photographs.',
      albums: [],
    });
  }
}
