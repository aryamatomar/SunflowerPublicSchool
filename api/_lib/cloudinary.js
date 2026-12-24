import crypto from 'node:crypto';
import {
  ALLOWED_FORMATS,
  escapeCloudinaryContextValue,
  formatReadableDate,
  getCurrentAcademicYear,
  slugify,
  titleFromSlug,
} from './validation.js';

export const CLOUDINARY_ROOT_FOLDER = 'sunflower-gallery';
export const CLOUDINARY_ROOT_TAG = 'sunflower-gallery';

// Micro-cache for public gallery reads (prevents exhausting Cloudinary Admin API quota
// while keeping newly uploaded photos visible within ~10 seconds).
let cachedAlbums = null;
let cacheExpiresAt = 0;
const CACHE_TTL_MS = 10_000;

export function getCloudinaryConfig() {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
  const uploadPasswordSet = Boolean(process.env.GALLERY_UPLOAD_PASSWORD);

  return {
    cloudName,
    apiKey,
    apiSecret,
    cloudinaryConfigured: Boolean(cloudName && apiKey && apiSecret),
    uploadPasswordSet,
    fullyConfigured: Boolean(cloudName && apiKey && apiSecret && uploadPasswordSet),
  };
}

/**
 * Generates a Cloudinary SHA-1 signature for direct signed uploads.
 * Parameters must be sorted alphabetically and joined with `&` before appending apiSecret.
 */
export function signCloudinaryParams(params, apiSecret) {
  const sortedEntries = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && String(v) !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  return crypto
    .createHash('sha1')
    .update(`${sortedEntries}${apiSecret}`, 'utf8')
    .digest('hex');
}

export function createSignedUploadTicket({ eventName, eventId, eventDate }) {
  const { cloudName, apiKey, apiSecret, cloudinaryConfigured } = getCloudinaryConfig();
  if (!cloudinaryConfigured) {
    throw new Error(
      'Cloudinary is not configured yet. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.'
    );
  }

  const resolvedTitle = escapeCloudinaryContextValue(eventName || 'School Gallery Updates', 120);
  const resolvedSlug = slugify(eventId || resolvedTitle || 'school-gallery-updates');
  const resolvedDate = escapeCloudinaryContextValue(formatReadableDate(eventDate), 60);
  const academicYear = escapeCloudinaryContextValue(getCurrentAcademicYear(), 20);

  const folder = `${CLOUDINARY_ROOT_FOLDER}/${resolvedSlug}`;
  const tags = [CLOUDINARY_ROOT_TAG, `event:${resolvedSlug}`].join(',');
  const context = [
    `event_id=${resolvedSlug}`,
    `event_title=${resolvedTitle}`,
    `event_date=${resolvedDate}`,
    `academic_year=${academicYear}`,
  ].join('|');

  const timestamp = Math.floor(Date.now() / 1000);
  const allowedFormats = ALLOWED_FORMATS.join(',');

  // Signed parameters — overwrite is never enabled, so existing photos cannot be replaced.
  const paramsToSign = {
    allowed_formats: allowedFormats,
    context,
    folder,
    tags,
    timestamp,
  };

  const signature = signCloudinaryParams(paramsToSign, apiSecret);

  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`,
    apiKey,
    timestamp,
    signature,
    folder,
    tags,
    context,
    allowedFormats,
    eventId: resolvedSlug,
    eventTitle: resolvedTitle,
    eventDate: resolvedDate,
    academicYear,
  };
}

/**
 * Inserts Cloudinary automatic format/quality optimization transformations
 * (`f_auto,q_auto:good,c_limit,w_1920`) while keeping original crisp quality.
 */
export function buildOptimizedUrl(secureUrl, widthLimit = 1920) {
  if (!secureUrl || typeof secureUrl !== 'string') return '';
  const marker = '/image/upload/';
  const idx = secureUrl.indexOf(marker);
  if (idx === -1) return secureUrl;
  const prefix = secureUrl.slice(0, idx + marker.length);
  const suffix = secureUrl.slice(idx + marker.length);
  if (/^(f_auto|q_auto|c_limit)/.test(suffix)) return secureUrl;
  return `${prefix}f_auto,q_auto:good,c_limit,w_${widthLimit}/${suffix}`;
}

function extractEventSlug(resource) {
  const ctxEventId = resource?.context?.custom?.event_id;
  if (ctxEventId) return slugify(ctxEventId);

  const assetFolder = resource?.asset_folder || resource?.folder || '';
  if (assetFolder.startsWith(`${CLOUDINARY_ROOT_FOLDER}/`)) {
    const part = assetFolder.slice(CLOUDINARY_ROOT_FOLDER.length + 1).split('/')[0];
    if (part) return slugify(part);
  }

  const publicId = resource?.public_id || '';
  if (publicId.startsWith(`${CLOUDINARY_ROOT_FOLDER}/`)) {
    const parts = publicId.split('/');
    if (parts.length >= 3 && parts[1]) return slugify(parts[1]);
  }

  return 'school-gallery-updates';
}

export async function fetchCloudinaryGalleryAlbums({ bypassCache = false } = {}) {
  const { cloudName, apiKey, apiSecret, cloudinaryConfigured } = getCloudinaryConfig();
  if (!cloudinaryConfigured) {
    return { configured: false, albums: [] };
  }

  const now = Date.now();
  if (!bypassCache && cachedAlbums && now < cacheExpiresAt) {
    return { configured: true, albums: cachedAlbums };
  }

  const authHeader = `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString('base64')}`;
  const allResources = [];
  let nextCursor = null;

  // Paginate up to 5 pages (2,500 images safety cap)
  for (let page = 0; page < 5; page++) {
    const params = new URLSearchParams({
      prefix: `${CLOUDINARY_ROOT_FOLDER}/`,
      max_results: '500',
      context: 'true',
      tags: 'true',
    });
    if (nextCursor) {
      params.set('next_cursor', nextCursor);
    }

    const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
      cloudName
    )}/resources/image/upload?${params.toString()}`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Cloudinary listing failed (HTTP ${response.status}): ${errText.slice(0, 160)}`);
    }

    const data = await response.json();
    const resources = Array.isArray(data?.resources) ? data.resources : [];
    allResources.push(...resources);

    if (!data?.next_cursor) break;
    nextCursor = data.next_cursor;
  }

  // Sort all fetched resources newest first
  allResources.sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );

  const albumsMap = new Map();

  for (const res of allResources) {
    const slug = extractEventSlug(res);
    const custom = res?.context?.custom || {};
    const title = custom.event_title || titleFromSlug(slug);
    const academicYear = custom.academic_year || getCurrentAcademicYear();
    const formattedDate =
      custom.event_date ||
      (res.created_at
        ? new Date(res.created_at).toLocaleDateString('en-US', {
            month: 'long',
            day: 'numeric',
            year: 'numeric',
          })
        : '');

    const src = buildOptimizedUrl(res.secure_url, 1920);
    const thumbSrc = buildOptimizedUrl(res.secure_url, 800);

    const photo = {
      id: res.asset_id || res.public_id,
      publicId: res.public_id,
      src,
      thumbSrc,
      title,
      date: formattedDate,
      academicYear,
      uploadedAt: res.created_at || new Date().toISOString(),
      isCloud: true,
    };

    if (!albumsMap.has(slug)) {
      albumsMap.set(slug, {
        id: slug,
        title,
        category: custom.category || 'School Events',
        academicYear,
        date: formattedDate,
        bannerMotto: `Sunflower Public School, Agra — ${title}`,
        description: `Official photographs from ${title} at Sunflower Public School.`,
        coverImage: thumbSrc || src,
        isCloud: true,
        latestUploadTime: new Date(photo.uploadedAt).getTime(),
        images: [photo],
      });
    } else {
      albumsMap.get(slug).images.push(photo);
    }
  }

  const albums = Array.from(albumsMap.values()).sort(
    (a, b) => b.latestUploadTime - a.latestUploadTime
  );

  cachedAlbums = albums;
  cacheExpiresAt = now + CACHE_TTL_MS;

  return { configured: true, albums };
}

