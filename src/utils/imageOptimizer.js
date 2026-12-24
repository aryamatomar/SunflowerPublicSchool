// Validates and gently optimizes photographs before uploading to Cloudinary.
// Preserves original visual quality while keeping oversized smartphone photos fast
// to upload on mobile/school Wi-Fi and within Cloudinary's 10 MB per-file limit.

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];
export const MAX_ORIGINAL_FILE_SIZE = 20 * 1024 * 1024; // 20 MB before optimization
export const MAX_UPLOAD_FILE_SIZE = 10 * 1024 * 1024; // 10 MB Cloudinary upload limit
export const MAX_DIMENSION = 2048;
export const KEEP_ORIGINAL_UNDER_BYTES = 3.5 * 1024 * 1024; // Keep crisp original bytes if already compact
export const OPTIMIZE_QUALITY = 0.88;

export function formatBytes(bytes) {
  const num = Number(bytes || 0);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateImageFile(file) {
  if (!file) {
    return { valid: false, error: 'No file selected.' };
  }

  const nameLower = String(file.name || '').toLowerCase();
  const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => nameLower.endsWith(ext));
  const hasValidMime = ALLOWED_IMAGE_TYPES.includes(file.type?.toLowerCase());

  if (!hasValidMime && !hasValidExt) {
    return {
      valid: false,
      error: `"${file.name}" is not supported. Please select JPG, JPEG, PNG, or WebP photos.`,
    };
  }

  if (file.size === 0) {
    return {
      valid: false,
      error: `"${file.name}" appears to be empty.`,
    };
  }

  if (file.size > MAX_ORIGINAL_FILE_SIZE) {
    return {
      valid: false,
      error: `"${file.name}" (${formatBytes(file.size)}) is too large (max 20 MB).`,
    };
  }

  return { valid: true, error: null };
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Unable to read image "${file.name}".`));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas, mimeType, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function replaceExtension(fileName, ext) {
  const base = String(fileName || 'photo').replace(/\.[^.]+$/, '');
  return `${base}.${ext}`;
}

/**
 * Optimizes oversized photographs while preserving quality for normal-sized uploads.
 * Returns { blob, fileName, mimeType, fileSizeBytes, originalSizeBytes }.
 */
export async function optimizeImageForUpload(file) {
  const origMime = ALLOWED_IMAGE_TYPES.includes(file.type?.toLowerCase())
    ? file.type.toLowerCase()
    : file.name?.toLowerCase().endsWith('.png')
    ? 'image/png'
    : file.name?.toLowerCase().endsWith('.webp')
    ? 'image/webp'
    : 'image/jpeg';

  const img = await loadImageElement(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  // If image is already compact and within 2048px, preserve original file untouched
  // (Cloudinary applies f_auto,q_auto:good automatically on delivery).
  if (Math.max(srcWidth, srcHeight) <= MAX_DIMENSION && file.size <= KEEP_ORIGINAL_UNDER_BYTES) {
    return {
      blob: file,
      fileName: file.name,
      mimeType: origMime,
      fileSizeBytes: file.size,
      originalSizeBytes: file.size,
    };
  }

  let targetWidth = srcWidth;
  let targetHeight = srcHeight;

  if (Math.max(srcWidth, srcHeight) > MAX_DIMENSION) {
    const scale = MAX_DIMENSION / Math.max(srcWidth, srcHeight);
    targetWidth = Math.round(srcWidth * scale);
    targetHeight = Math.round(srcHeight * scale);
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      blob: file,
      fileName: file.name,
      mimeType: origMime,
      fileSizeBytes: file.size,
      originalSizeBytes: file.size,
    };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  // Preserve format feel: keep WebP/JPEG as WebP or JPEG at high quality (0.88)
  let outputMime = origMime === 'image/png' && file.size <= MAX_UPLOAD_FILE_SIZE ? 'image/webp' : 'image/jpeg';
  let outputExt = outputMime === 'image/webp' ? 'webp' : 'jpg';
  let blob = await canvasToBlob(canvas, outputMime, OPTIMIZE_QUALITY);

  if (!blob || (outputMime === 'image/webp' && blob.type !== 'image/webp')) {
    outputMime = 'image/jpeg';
    outputExt = 'jpg';
    blob = await canvasToBlob(canvas, outputMime, OPTIMIZE_QUALITY);
  }

  if (blob && blob.size > MAX_UPLOAD_FILE_SIZE) {
    outputMime = 'image/jpeg';
    outputExt = 'jpg';
    blob = await canvasToBlob(canvas, outputMime, 0.78);
  }

  if (!blob || blob.size > MAX_UPLOAD_FILE_SIZE) {
    throw new Error(`"${file.name}" exceeds the 10 MB upload limit even after compression.`);
  }

  // Keep original if optimization didn't save space and original is under limit
  if (blob.size >= file.size && file.size <= MAX_UPLOAD_FILE_SIZE) {
    return {
      blob: file,
      fileName: file.name,
      mimeType: origMime,
      fileSizeBytes: file.size,
      originalSizeBytes: file.size,
    };
  }

  return {
    blob,
    fileName: replaceExtension(file.name, outputExt),
    mimeType: outputMime,
    fileSizeBytes: blob.size,
    originalSizeBytes: file.size,
  };
}
