# Sunflower Public School — Photo Gallery Setup Guide (Vercel + Cloudinary)

The gallery upload system uses **Vercel Serverless Functions (`/api/*`)**, **Cloudinary** for permanent cloud image storage, and **one shared school upload password** — with **no database** and **no user accounts**.

All 9 existing static events and 303 archive photographs remain safely preserved inside `public/gallery/` and `src/data/galleryData.js`.

---

## 1. Create a Free Cloudinary Account

1. Go to [https://cloudinary.com](https://cloudinary.com) and click **Sign Up for Free**.
2. Verify your email and open your **Cloudinary Console / Dashboard**.

---

## 2. Obtain Your Cloudinary Credentials

In the Cloudinary Dashboard:
1. Click **Settings (gear icon) → API Keys** (or check the **Product Environment Credentials** panel on the Home screen).
2. Copy these 3 values:
   - **Cloud Name** (`CLOUDINARY_CLOUD_NAME`)
   - **API Key** (`CLOUDINARY_API_KEY`)
   - **API Secret** (`CLOUDINARY_API_SECRET`) — *keep this secret and never put it in frontend code!*

*(You do NOT need to create any upload preset or database — uploads use secure server-side SHA-1 signed requests automatically.)*

---

## 3. Add the 4 Environment Variables in Vercel

1. Open your project in **Vercel Dashboard**.
2. Go to **Settings → Environment Variables**.
3. Add these exact 4 variables for **Production, Preview, and Development**:

| Variable Name | Value |
| --- | --- |
| `CLOUDINARY_CLOUD_NAME` | Your Cloudinary Cloud Name |
| `CLOUDINARY_API_KEY` | Your Cloudinary API Key |
| `CLOUDINARY_API_SECRET` | Your Cloudinary API Secret |
| `GALLERY_UPLOAD_PASSWORD` | Choose a strong shared password for school teachers |

> **Important:** Do **NOT** add a `VITE_` prefix to any of these variables. They must remain strictly server-side.

---

## 4. Redeploy the Existing Website

After saving all 4 environment variables:
1. Go to **Vercel → Deployments**.
2. Open the menu (`...`) on the latest deployment and click **Redeploy** (or push your latest Git commit to trigger an automatic deploy).

---

## 5. Access `/upload-photos`

Open your live site at:

```text
https://YOUR-DOMAIN.com/upload-photos
```

- Teachers enter the shared `GALLERY_UPLOAD_PASSWORD` once to start a secure 24-hour HttpOnly cookie session.
- Teachers type an **Event Name** (or pick an existing event from the dropdown suggestions), select/drag multiple **JPG, JPEG, PNG, or WebP** photos, review previews, and tap **Upload Photos**.
- Click **Logout** anytime to end the session.

---

## 6. Set or Change the Shared Upload Password

1. Go to **Vercel → Settings → Environment Variables**.
2. Edit `GALLERY_UPLOAD_PASSWORD` to the new password and save.
3. Click **Redeploy** in Vercel.
4. All previously logged-in browser sessions are **automatically invalidated** as soon as the password changes.

---

## 7. Test Photo Uploads & Public Gallery Updates

1. Visit `/upload-photos` without signing in and confirm the password screen blocks uploads.
2. Sign in using `GALLERY_UPLOAD_PASSWORD`.
3. Enter a test event name (e.g., `Test Upload`) and upload 2–3 photos.
4. Confirm each photo's progress bar reaches 100% and a success message appears.
5. Open `/activities` (refresh after ~10 seconds if needed for CDN cache). Confirm:
   - Your new event album appears at the **top** of Event Albums.
   - Your newly uploaded photos appear **first** in All Photos.
   - Clicking a photo opens the lightbox viewer cleanly.
   - All 9 existing static events and 303 archive photos remain intact.
6. To remove a test photo, delete it directly from your **Cloudinary Media Library → `sunflower-gallery/<event-folder>`** — no public deletion API exists, preventing unauthorized deletions.

---

## Local Development (Optional)

1. Copy `.env.example` to `.env` and fill in the 4 variables (`.env` is gitignored).
2. Run:
   ```bash
   npx vercel dev
   ```
3. Visit `http://localhost:3000/upload-photos` and `http://localhost:3000/activities`.

---

## API Endpoints Summary

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Reports whether env vars are configured (never leaks secrets) |
| `GET` | `/api/gallery` | Public | Lists latest Cloudinary uploads grouped by event (`s-maxage=10`) |
| `GET` | `/api/upload/auth/session` | Cookie | Checks whether the teacher session cookie is valid |
| `POST` | `/api/upload/auth/login` | Public | Verifies `GALLERY_UPLOAD_PASSWORD` (rate-limited, constant-time) & sets HttpOnly cookie |
| `POST` | `/api/upload/auth/logout` | Cookie | Clears the session cookie |
| `POST` | `/api/upload/sign` | Protected | Validates format/size/event name & returns signed Cloudinary upload parameters |
