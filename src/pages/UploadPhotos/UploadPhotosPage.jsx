import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Lock,
  Eye,
  EyeOff,
  UploadCloud,
  Image as ImageIcon,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  LogOut,
  ExternalLink,
  RotateCcw,
  Plus,
  Info,
} from 'lucide-react';
import { GALLERY_EVENTS } from '../../data/galleryData';
import {
  fetchUploadSession,
  loginWithUploadPassword,
  logoutUploadSession,
  requestCloudinaryUploadSignature,
  uploadImageToCloudinary,
} from '../../utils/galleryApi';
import {
  validateImageFile,
  optimizeImageForUpload,
  formatBytes,
} from '../../utils/imageOptimizer';

export default function UploadPhotosPage() {
  const fileInputRef = useRef(null);

  // Auth state
  const [checkingSession, setCheckingSession] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  // Upload form state
  const [eventName, setEventName] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [selectedPhotos, setSelectedPhotos] = useState([]);
  // [{ id, file, name, originalSize, optimizedSize, previewUrl, status, progress, error }]
  const [isUploading, setIsUploading] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'error', message }
  const [uploadedCount, setUploadedCount] = useState(0);

  // Prevent search engines from indexing /upload-photos
  useEffect(() => {
    let meta = document.querySelector('meta[name="robots"]');
    const created = !meta;
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'robots');
      document.head.appendChild(meta);
    }
    const prevContent = meta.getAttribute('content');
    meta.setAttribute('content', 'noindex, nofollow');

    let active = true;
    fetchUploadSession()
      .then((res) => {
        if (!active) return;
        setConfigured(res?.configured !== false);
        setAuthenticated(Boolean(res?.authenticated));
      })
      .catch(() => {
        if (!active) return;
        setAuthenticated(false);
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });

    return () => {
      active = false;
      if (created && meta.parentNode) {
        meta.parentNode.removeChild(meta);
      } else if (prevContent !== null) {
        meta.setAttribute('content', prevContent);
      }
    };
  }, []);

  // Revoke object URLs on unmount
  const photosRef = useRef([]);
  useEffect(() => {
    photosRef.current = selectedPhotos;
  }, [selectedPhotos]);
  useEffect(() => {
    return () => {
      photosRef.current.forEach((p) => {
        if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
      });
    };
  }, []);

  // Suggested existing event names for quick selection / grouping
  const existingEventSuggestions = useMemo(
    () => GALLERY_EVENTS.map((evt) => ({ id: evt.id, title: evt.title })),
    []
  );

  // Check if typed event name matches one of the 9 existing static events
  const matchedExistingEvent = useMemo(() => {
    const clean = eventName.trim().toLowerCase();
    if (!clean) return null;
    return existingEventSuggestions.find((e) => e.title.toLowerCase() === clean) || null;
  }, [eventName, existingEventSuggestions]);

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');

    if (!password) {
      setAuthError('Please enter the school upload password.');
      return;
    }

    setSigningIn(true);
    try {
      const res = await loginWithUploadPassword(password);
      if (res?.authenticated) {
        setAuthenticated(true);
        setPassword('');
        setConfigured(true);
      } else {
        setAuthError('Unable to sign in. Please try again.');
      }
    } catch (err) {
      setAuthError(err?.message || 'Incorrect password. Please try again.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logoutUploadSession();
    } catch {
      // Clear local state regardless
    }
    setAuthenticated(false);
    setPassword('');
    setFeedback(null);
    setUploadedCount(0);
    selectedPhotos.forEach((p) => {
      if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
    });
    setSelectedPhotos([]);
  };

  const handleFilesSelected = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    const valid = [];
    const errors = [];

    for (const file of incoming) {
      const check = validateImageFile(file);
      if (!check.valid) {
        errors.push(check.error);
        continue;
      }

      valid.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        file,
        name: file.name,
        originalSize: file.size,
        optimizedSize: null,
        previewUrl: URL.createObjectURL(file),
        status: 'ready', // 'ready' | 'optimizing' | 'uploading' | 'done' | 'error'
        progress: 0,
        error: null,
      });
    }

    if (valid.length > 0) {
      setSelectedPhotos((prev) => [...prev, ...valid]);
      setFeedback(null);
    }

    if (errors.length > 0) {
      setFeedback({ type: 'error', message: errors.join(' ') });
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removePhoto = (id) => {
    if (isUploading) return;
    setSelectedPhotos((prev) => {
      const found = prev.find((p) => p.id === id);
      if (found?.previewUrl) URL.revokeObjectURL(found.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const clearAllPhotos = () => {
    if (isUploading) return;
    selectedPhotos.forEach((p) => {
      if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
    });
    setSelectedPhotos([]);
  };

  const updatePhotoState = (id, patch) => {
    setSelectedPhotos((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleUploadPhotos = async (retryFailedOnly = false) => {
    const cleanEventName = eventName.trim();
    if (!cleanEventName) {
      setFeedback({
        type: 'error',
        message: 'Please enter an event name before uploading (for example: "Annual Sports Day 2026").',
      });
      return;
    }

    const targets = selectedPhotos.filter((p) =>
      retryFailedOnly ? p.status === 'error' : p.status === 'ready' || p.status === 'error'
    );

    if (targets.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Please select at least one photograph to upload.',
      });
      return;
    }

    setIsUploading(true);
    setFeedback(null);

    let successCount = 0;
    let failCount = 0;
    let lastError = '';

    for (const item of targets) {
      try {
        updatePhotoState(item.id, { status: 'optimizing', progress: 5, error: null });
        const optimized = await optimizeImageForUpload(item.file);

        updatePhotoState(item.id, {
          status: 'uploading',
          progress: 15,
          optimizedSize: optimized.fileSizeBytes,
        });

        const ticket = await requestCloudinaryUploadSignature({
          fileName: optimized.fileName,
          contentType: optimized.mimeType,
          fileSize: optimized.fileSizeBytes,
          eventName: cleanEventName,
          eventId: matchedExistingEvent?.id || '',
        });

        await uploadImageToCloudinary(
          ticket,
          optimized.blob,
          optimized.fileName,
          (pct) => {
            const scaled = 15 + Math.round(pct * 0.85);
            updatePhotoState(item.id, { progress: scaled });
          }
        );

        updatePhotoState(item.id, { status: 'done', progress: 100, error: null });
        successCount += 1;
      } catch (err) {
        if (err?.status === 401) {
          setIsUploading(false);
          setAuthenticated(false);
          setAuthError('Your session expired. Please enter the password again.');
          return;
        }
        failCount += 1;
        lastError = err?.message || 'Upload failed.';
        updatePhotoState(item.id, { status: 'error', progress: 0, error: lastError });
      }
    }

    setIsUploading(false);
    setUploadedCount((prev) => prev + successCount);

    if (successCount > 0 && failCount === 0) {
      setFeedback({
        type: 'success',
        message: `${successCount} photograph${successCount === 1 ? '' : 's'} uploaded successfully under "${cleanEventName}". They will appear automatically on the Gallery page!`,
      });
      // Remove completed previews so teachers can immediately upload another batch
      setSelectedPhotos((prev) => {
        prev.forEach((p) => {
          if (p.status === 'done' && p.previewUrl) URL.revokeObjectURL(p.previewUrl);
        });
        return prev.filter((p) => p.status !== 'done');
      });
    } else if (successCount > 0 && failCount > 0) {
      setFeedback({
        type: 'error',
        message: `Uploaded ${successCount} photo(s), but ${failCount} failed (${lastError}). Tap "Retry Failed" to try again.`,
      });
    } else {
      setFeedback({
        type: 'error',
        message: `Upload failed: ${lastError}`,
      });
    }
  };

  const overallProgress = useMemo(() => {
    if (selectedPhotos.length === 0) return 0;
    const sum = selectedPhotos.reduce((acc, p) => acc + (p.progress || 0), 0);
    return Math.round(sum / selectedPhotos.length);
  }, [selectedPhotos]);

  const readyOrErrorCount = selectedPhotos.filter(
    (p) => p.status === 'ready' || p.status === 'error'
  ).length;
  const hasErrors = selectedPhotos.some((p) => p.status === 'error');

  if (checkingSession) {
    return (
      <div className="min-h-[65vh] flex items-center justify-center bg-slate-50 px-4">
        <div className="flex items-center gap-3 text-[#10457B] font-semibold text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-[#E9931C]" />
          <span>Loading upload page...</span>
        </div>
      </div>
    );
  }

  // ==================== PASSWORD GATE ====================
  if (!authenticated) {
    return (
      <div className="bg-slate-50 min-h-[75vh] py-12 sm:py-16 px-4 sm:px-6 flex items-center justify-center">
        <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-slate-100 overflow-hidden">
          <div className="bg-gradient-to-br from-[#0B3560] via-[#10457B] to-blue-900 px-8 py-7 text-center text-white border-b-4 border-[#E9931C]">
            <div className="w-14 h-14 mx-auto mb-3 bg-white/15 border border-white/25 rounded-2xl flex items-center justify-center shadow-inner">
              <Lock className="w-7 h-7 text-[#E9931C]" />
            </div>
            <h1 className="text-2xl font-black tracking-tight">Upload School Photos</h1>
            <p className="text-xs sm:text-sm text-blue-100/90 mt-1">
              Sunflower Public School • Teacher Access
            </p>
          </div>

          <form onSubmit={handlePasswordSubmit} className="p-6 sm:p-8 space-y-5" noValidate>
            {!configured && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed">
                <Info className="w-4 h-4 text-[#E9931C] flex-shrink-0 mt-0.5" />
                <span>
                  Upload service is not configured yet. Please add the 4 required environment variables in Vercel (see <strong>GALLERY_SETUP.md</strong>).
                </span>
              </div>
            )}

            {authError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs sm:text-sm font-medium"
              >
                <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="school-upload-password"
                className="block text-xs font-bold text-[#10457B] uppercase tracking-wider"
              >
                School Upload Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="school-upload-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter shared school password"
                  className="w-full pl-10 pr-11 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#E9931C] focus:bg-white transition-all"
                  disabled={signingIn}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#10457B] p-1 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={signingIn}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#10457B] hover:bg-[#0B3560] text-white font-bold text-sm shadow-md transition-all disabled:opacity-60 cursor-pointer"
            >
              {signingIn ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#E9931C]" />
                  <span>Verifying...</span>
                </>
              ) : (
                <>
                  <UploadCloud className="w-4 h-4 text-[#E9931C]" />
                  <span>Continue to Photo Upload</span>
                </>
              )}
            </button>

            <div className="text-center pt-1">
              <Link
                to="/activities"
                className="text-xs font-semibold text-slate-500 hover:text-[#10457B] transition-colors"
              >
                ← Back to Public Gallery
              </Link>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // ==================== SIMPLE TEACHER UPLOAD INTERFACE ====================
  return (
    <div className="bg-slate-50 min-h-screen pb-16">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#0B3560] via-[#10457B] to-blue-900 text-white py-8 px-4 sm:px-6 lg:px-8 border-b-4 border-[#E9931C]">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-block text-[11px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#E9931C] text-[#0B3560]">
              Gallery Upload
            </span>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              Upload School Photographs
            </h1>
            <p className="text-xs sm:text-sm text-blue-100/90">
              Add an event name, select your photos, and tap <strong>Upload Photos</strong>.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Link
              to="/activities"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs transition-all"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>View Gallery</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-500/20 hover:bg-red-500/35 border border-red-300/30 text-white font-bold text-xs transition-all cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Card */}
      <div className="max-w-4xl mx-auto px-4 sm:px-6 mt-8 space-y-6">
        {feedback && (
          <div
            role="status"
            className={`flex items-start justify-between gap-3 p-4 rounded-2xl border text-xs sm:text-sm font-medium ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <p className="leading-relaxed">{feedback.message}</p>
                {feedback.type === 'success' && (
                  <Link
                    to="/activities"
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#10457B] hover:text-[#E9931C] underline"
                  >
                    <span>Open Public Gallery</span>
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="p-1 rounded-lg hover:bg-black/5 flex-shrink-0 cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-slate-100 space-y-6">
          {/* Step 1: Event Name */}
          <div className="space-y-2">
            <label
              htmlFor="event-name-input"
              className="block text-sm font-black text-[#10457B]"
            >
              1. Event Name
            </label>
            <input
              id="event-name-input"
              type="text"
              list="existing-school-events"
              value={eventName}
              onChange={(e) => setEventName(e.target.value)}
              placeholder="e.g., Annual Sports Day 2026 or Independence Day"
              disabled={isUploading}
              className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#E9931C] focus:bg-white transition-all"
            />
            <datalist id="existing-school-events">
              {existingEventSuggestions.map((evt) => (
                <option key={evt.id} value={evt.title} />
              ))}
            </datalist>
            <p className="text-xs text-slate-500">
              {matchedExistingEvent
                ? `Photos will be added to the front of the existing "${matchedExistingEvent.title}" album.`
                : 'Photos with the same event name are automatically grouped together in the gallery.'}
            </p>
          </div>

          {/* Step 2: Select / Drag-and-Drop Photos */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-black text-[#10457B]">
                2. Choose Photographs
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#10457B] hover:bg-[#0B3560] text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#E9931C]" />
                <span>Select Photos</span>
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={(e) => handleFilesSelected(e.target.files)}
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!isUploading) setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (!isUploading) handleFilesSelected(e.dataTransfer.files);
              }}
              onClick={() => !isUploading && fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-8 sm:p-10 text-center transition-all cursor-pointer ${
                isDragging
                  ? 'border-[#E9931C] bg-amber-50 scale-[1.01]'
                  : 'border-slate-300 hover:border-[#10457B] hover:bg-blue-50/40 bg-slate-50/70'
              } ${isUploading ? 'opacity-60 cursor-not-allowed' : ''}`}
            >
              <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-blue-50 flex items-center justify-center shadow-inner">
                <UploadCloud className="w-7 h-7 text-[#E9931C]" />
              </div>
              <p className="text-sm sm:text-base font-bold text-[#10457B]">
                Tap here or drag & drop photos to add them
              </p>
              <p className="text-xs text-slate-500 mt-1.5">
                You can select multiple photos at once • JPG, JPEG, PNG, or WebP
              </p>
            </div>
          </div>

          {/* Step 3: Previews & Upload Action */}
          {selectedPhotos.length > 0 && (
            <div className="space-y-4 pt-2 border-t border-slate-100">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black text-[#10457B]">
                    3. Review & Upload ({selectedPhotos.length} selected)
                  </h2>
                  {isUploading && (
                    <p className="text-xs font-semibold text-[#E9931C] mt-0.5">
                      Uploading photographs… {overallProgress}% complete
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {!isUploading && (
                    <button
                      type="button"
                      onClick={clearAllPhotos}
                      className="px-3 py-2 text-xs font-bold text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors cursor-pointer"
                    >
                      Remove All
                    </button>
                  )}
                  {hasErrors && !isUploading && (
                    <button
                      type="button"
                      onClick={() => handleUploadPhotos(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-xs transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retry Failed</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isUploading || readyOrErrorCount === 0}
                    onClick={() => handleUploadPhotos(false)}
                    className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-[#E9931C] hover:bg-amber-400 text-[#0B3560] font-extrabold text-sm shadow-md transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isUploading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Uploading {overallProgress}%</span>
                      </>
                    ) : (
                      <>
                        <UploadCloud className="w-4 h-4" />
                        <span>Upload Photos ({readyOrErrorCount})</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Overall Upload Progress Bar */}
              {isUploading && (
                <div className="space-y-1">
                  <div className="w-full bg-slate-200 rounded-full h-3 overflow-hidden">
                    <div
                      className="bg-gradient-to-r from-[#10457B] to-[#E9931C] h-full rounded-full transition-all duration-300"
                      style={{ width: `${overallProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Preview Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
                {selectedPhotos.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-2xl overflow-hidden border bg-slate-50 flex flex-col ${
                      item.status === 'error'
                        ? 'border-red-300 ring-1 ring-red-200'
                        : item.status === 'done'
                        ? 'border-emerald-300 ring-1 ring-emerald-200'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="relative aspect-4/3 bg-slate-100 overflow-hidden">
                      <img
                        src={item.previewUrl}
                        alt={item.name}
                        className="w-full h-full object-cover"
                      />

                      {!isUploading && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removePhoto(item.id);
                          }}
                          className="absolute top-2 right-2 p-1.5 rounded-full bg-slate-900/75 hover:bg-red-600 text-white shadow-md transition-colors cursor-pointer"
                          aria-label={`Remove ${item.name}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {item.status !== 'ready' && (
                        <div className="absolute inset-0 bg-slate-950/55 flex flex-col items-center justify-center p-2 text-center text-white">
                          {item.status === 'done' ? (
                            <>
                              <CheckCircle2 className="w-6 h-6 text-emerald-400 mb-1" />
                              <span className="text-[11px] font-bold">Uploaded</span>
                            </>
                          ) : item.status === 'error' ? (
                            <>
                              <AlertCircle className="w-6 h-6 text-red-400 mb-1" />
                              <span className="text-[11px] font-bold">Failed</span>
                            </>
                          ) : (
                            <>
                              <Loader2 className="w-5 h-5 animate-spin text-[#E9931C] mb-1" />
                              <span className="text-[11px] font-bold">
                                {item.status === 'optimizing' ? 'Preparing…' : `${item.progress}%`}
                              </span>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="p-2.5 space-y-1">
                      <p className="text-[11px] font-semibold text-slate-700 truncate" title={item.name}>
                        {item.name}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {formatBytes(item.originalSize)}
                        {item.optimizedSize && item.optimizedSize < item.originalSize && (
                          <span className="text-emerald-700 font-semibold">
                            {' '}
                            → {formatBytes(item.optimizedSize)}
                          </span>
                        )}
                      </p>
                      {item.error && (
                        <p className="text-[10px] text-red-600 leading-tight">{item.error}</p>
                      )}
                      {(item.status === 'optimizing' || item.status === 'uploading') && (
                        <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                          <div
                            className="bg-[#E9931C] h-full transition-all duration-200"
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {selectedPhotos.length === 0 && uploadedCount > 0 && (
            <div className="flex items-center justify-center gap-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl py-3 px-4">
              <ImageIcon className="w-4 h-4" />
              <span>
                Total uploaded in this session: {uploadedCount} photograph{uploadedCount === 1 ? '' : 's'}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

