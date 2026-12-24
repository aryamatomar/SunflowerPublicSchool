import { GALLERY_EVENTS } from '../data/galleryData.js';

/**
 * Merges live Cloudinary albums/photos with the existing 9 static events / 303 archive photos.
 *
 * - Newly uploaded Cloudinary event albums appear FIRST (newest upload first).
 * - If photos were uploaded to an existing static event (matching `id`),
 *   new cloud photos are prepended at the front (deduplicating any matching `src`/`id`).
 * - All 303 existing archive photographs are preserved untouched.
 */
export function mergeGalleryEvents(cloudAlbums = []) {
  const staticMap = new Map(GALLERY_EVENTS.map((evt) => [evt.id, evt]));
  const mergedCloudEvents = [];
  const consumedStaticIds = new Set();

  for (const cloud of cloudAlbums) {
    const cloudImages = Array.isArray(cloud.images) ? cloud.images : [];
    if (cloudImages.length === 0) continue;

    const staticMatch = staticMap.get(cloud.id);

    if (staticMatch) {
      consumedStaticIds.add(staticMatch.id);
      const seenSrc = new Set(cloudImages.map((img) => img.src));
      const uniqueStaticImages = staticMatch.images.filter((img) => !seenSrc.has(img.src));

      mergedCloudEvents.push({
        ...staticMatch,
        coverImage: cloudImages[0]?.thumbSrc || cloudImages[0]?.src || staticMatch.coverImage,
        isCloud: true,
        latestUploadTime: new Date(
          cloudImages[0]?.uploadedAt || cloud.latestUploadTime || 0
        ).getTime(),
        images: [...cloudImages, ...uniqueStaticImages],
      });
    } else {
      mergedCloudEvents.push({
        ...cloud,
        coverImage: cloudImages[0]?.thumbSrc || cloudImages[0]?.src || cloud.coverImage,
        isCloud: true,
        latestUploadTime: new Date(
          cloudImages[0]?.uploadedAt || cloud.latestUploadTime || 0
        ).getTime(),
        images: cloudImages,
      });
    }
  }

  mergedCloudEvents.sort((a, b) => b.latestUploadTime - a.latestUploadTime);

  const untouchedStatic = GALLERY_EVENTS.filter((evt) => !consumedStaticIds.has(evt.id)).map(
    (evt) => ({
      ...evt,
      isCloud: false,
    })
  );

  return [...mergedCloudEvents, ...untouchedStatic];
}

export function flattenGalleryPhotos(events = []) {
  const cloudPhotos = [];
  const staticPhotos = [];
  const seenSrc = new Set();

  for (const evt of events) {
    for (const img of evt.images || []) {
      if (!img?.src || seenSrc.has(img.src)) continue;
      seenSrc.add(img.src);

      const normalized = {
        ...img,
        eventId: evt.id,
        eventTitle: evt.title,
        category: evt.category,
        academicYear: evt.academicYear,
        date: img.date || evt.date,
      };
      if (img.isCloud) {
        cloudPhotos.push(normalized);
      } else {
        staticPhotos.push(normalized);
      }
    }
  }

  // Latest uploaded photographs always appear first
  cloudPhotos.sort(
    (a, b) => new Date(b.uploadedAt || 0).getTime() - new Date(a.uploadedAt || 0).getTime()
  );

  return [...cloudPhotos, ...staticPhotos];
}

export function getGalleryFilterOptions(events = []) {
  const categories = [
    'All',
    ...Array.from(new Set(events.map((evt) => evt.category).filter(Boolean))),
  ];
  const years = [
    'All Years',
    ...Array.from(new Set(events.map((evt) => evt.academicYear).filter(Boolean))),
  ];
  return { categories, years };
}
