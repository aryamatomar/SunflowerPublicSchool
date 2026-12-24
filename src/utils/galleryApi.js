// Client utilities for the Sunflower Public School Cloudinary Gallery APIs.
// Authentication uses a server-issued HttpOnly session cookie (`credentials: 'include'`).
// Zero passwords, API secrets, or Cloudinary credentials exist in frontend code.

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json().catch(() => null);
  }

  if (!response.ok) {
    const message =
      data?.error ||
      (response.status === 404
        ? 'Upload API endpoint not found. Make sure the site is deployed on Vercel or running with `vercel dev`.'
        : response.status === 401
        ? 'Your session has expired. Please enter the school upload password again.'
        : `Request failed (HTTP ${response.status}).`);
    const err = new Error(message);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

// ---------- Public Gallery ----------

export async function fetchPublicGallery({ fresh = false } = {}) {
  const url = fresh ? `/api/gallery?fresh=1&_=${Date.now()}` : '/api/gallery';
  return requestJson(url, { method: 'GET' });
}

// ---------- Shared Password Session ----------

export async function fetchUploadSession() {
  return requestJson('/api/upload/auth/session', { method: 'GET' });
}

export async function loginWithUploadPassword(password) {
  return requestJson('/api/upload/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export async function logoutUploadSession() {
  return requestJson('/api/upload/auth/logout', { method: 'POST' });
}

// ---------- Signed Direct Upload to Cloudinary ----------

export async function requestCloudinaryUploadSignature({
  fileName,
  contentType,
  fileSize,
  eventName,
  eventId,
  eventDate,
}) {
  return requestJson('/api/upload/sign', {
    method: 'POST',
    body: JSON.stringify({
      fileName,
      contentType,
      fileSize,
      eventName,
      eventId,
      eventDate,
    }),
  });
}

export function uploadImageToCloudinary(ticket, fileOrBlob, fileName, onProgress) {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', fileOrBlob, fileName || 'photo.jpg');
    formData.append('api_key', ticket.apiKey);
    formData.append('timestamp', String(ticket.timestamp));
    formData.append('signature', ticket.signature);
    formData.append('folder', ticket.folder);
    formData.append('tags', ticket.tags);
    formData.append('context', ticket.context);
    formData.append('allowed_formats', ticket.allowedFormats);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', ticket.uploadUrl, true);

    if (xhr.upload && typeof onProgress === 'function') {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };
    }

    xhr.onload = () => {
      let json = null;
      try {
        json = JSON.parse(xhr.responseText || '{}');
      } catch {
        json = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && json?.secure_url) {
        if (typeof onProgress === 'function') onProgress(100);
        resolve(json);
      } else {
        reject(
          new Error(
            json?.error?.message || `Photo upload failed (HTTP ${xhr.status}). Please retry.`
          )
        );
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading photo. Please check your internet connection.'));
    };

    xhr.ontimeout = () => {
      reject(new Error('Upload timed out. Please retry this photograph.'));
    };

    xhr.timeout = 120000;
    xhr.send(formData);
  });
}
