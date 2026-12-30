import React, { useEffect, useRef, useState } from 'react';
import { Activity, ArrowLeft, Check, Film, ImagePlus, Loader2, Save, Trash2, Upload, X } from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import {
  deleteMovieFromCloud,
  syncMoviesBatchToCloud,
  syncMovieToCloud,
  waitForCloudOwnerConnection,
} from '../../lib/catalogSync';
import {
  clearPendingCloudMovieIds,
  markMoviesPendingCloudSync,
} from '../../utils/movieCloudPayload';
import { uploadMovieImageFromComputer } from '../../utils/imageUpload';
import {
  AdminHomepageSection,
  AdminMovieItem,
  CategoryItem,
  GenreItem,
  MovieFormPayload,
  VideoProbeResponse,
} from '../../types/admin';
import {
  sanitizeSafeImageSrc,
  slugifyTitle,
  validateAdminMovieForm,
} from '../../utils/adminLogic';
import { AdminConfirmDialog } from './AdminConfirmDialog';

interface AdminMovieFormProps {
  editingMovie: AdminMovieItem | null;
  canManageMovies: boolean;
  cloudConnected?: boolean;
  cloudBusy?: boolean;
  onConnectCloudSync?: () => void;
  onSaved: (result?: { cloudSynced: boolean; title: string; syncedDuplicateCount?: number }) => void;
  onDeleted?: () => void;
  onCancel: () => void;
}

const SECTION_OPTIONS = [
  { id: 'recently-added', label: 'Recently Added & Updated' },
  { id: 'hollywood', label: 'Hollywood Latest' },
  { id: 'bollywood', label: 'Bollywood Latest' },
  { id: 'south-regional', label: 'South & Regional Dubbed' },
  { id: 'trending', label: 'Top Trending' },
];

export const AdminMovieForm: React.FC<AdminMovieFormProps> = ({
  editingMovie,
  canManageMovies,
  cloudConnected = true,
  cloudBusy = false,
  onConnectCloudSync,
  onSaved,
  onDeleted,
  onCancel,
}) => {
  const [categoriesList, setCategoriesList] = useState<CategoryItem[]>([]);
  const [genresList, setGenresList] = useState<GenreItem[]>([]);
  const [sectionsList, setSectionsList] = useState<AdminHomepageSection[]>([]);
  const [sectionsLoaded, setSectionsLoaded] = useState(false);
  const [slugEditedManually, setSlugEditedManually] = useState(Boolean(editingMovie));
  const [downloadOnly, setDownloadOnly] = useState<boolean>(() => {
    if (!editingMovie) return false;
    const videos = editingMovie.videos || [];
    if (videos.length === 0) return true;
    return videos.every((v) => !(v.mp4_url || '').trim() && !(v.hls_url || '').trim());
  });

  const [form, setForm] = useState<MovieFormPayload>(() => {
    if (editingMovie) {
      const videos = editingMovie.videos || [];
      const primaryVideo = videos.find((v) => v.is_primary === 1) || videos[0];
      const mirror2Video = videos.find((v) => v.source_name.includes('Server 2')) || videos[1];
      const mirror3Video = videos.find((v) => v.source_name.includes('Server 3')) || videos[2];
      return {
        title: editingMovie.title,
        originalTitle: editingMovie.originalTitle || editingMovie.title,
        slug: editingMovie.slug,
        posterUrl: editingMovie.posterUrl,
        backdropUrl: editingMovie.backdropUrl || editingMovie.posterUrl,
        releaseYear: editingMovie.releaseYear,
        releasedDate: editingMovie.releasedDate || '',
        duration: editingMovie.duration || '2h 15m',
        genres: editingMovie.genres || ['Drama'],
        categories: editingMovie.categories || ['Movies'],
        sections: editingMovie.sections || ['recently-added'],
        languageLabel: editingMovie.languageLabel || 'Hindi + English',
        country: editingMovie.country || 'India',
        director: editingMovie.director || '',
        cast: (editingMovie.cast || []).join(', '),
        description: editingMovie.description || '',
        imdbRating: editingMovie.imdbRating !== null ? String(editingMovie.imdbRating) : '',
        quality: editingMovie.quality || 'HD',
        isFeatured: editingMovie.isFeatured,
        publishStatus: editingMovie.publishStatus || 'published',
        mp4Url: primaryVideo?.mp4_url || '',
        hlsUrl: primaryVideo?.hls_url || '',
        subtitleUrl: primaryVideo?.subtitle_url || '',
        downloadUrl: primaryVideo?.download_url || '',
        downloadUrl2: mirror2Video?.download_url || '',
        downloadUrl3: mirror3Video?.download_url || '',
      };
    }
    return {
      title: '',
      originalTitle: '',
      slug: '',
      posterUrl: '',
      backdropUrl: '',
      releaseYear: 2026,
      releasedDate: '18 Nov 2026',
      duration: '2h 18m',
      genres: ['Action', 'Thriller'],
      categories: ['New release', 'Movies'],
      sections: ['recently-added'],
      languageLabel: 'Hindi + English',
      country: 'India',
      director: '',
      cast: '',
      description: '',
      imdbRating: '8.4',
      quality: 'HD',
      isFeatured: false,
      publishStatus: 'published',
      mp4Url: '',
      hlsUrl: '',
      subtitleUrl: '',
      downloadUrl: '',
      downloadUrl2: '',
      downloadUrl3: '',
    };
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testingUrl, setTestingUrl] = useState(false);
  const [urlTestResult, setUrlTestResult] = useState<VideoProbeResponse | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [uploadingKind, setUploadingKind] = useState<'poster' | 'backdrop' | null>(null);
  const [uploadError, setUploadError] = useState<{ poster?: string; backdrop?: string }>({});
  const [uploadNote, setUploadNote] = useState<{ poster?: string; backdrop?: string }>({});
  const [dragTarget, setDragTarget] = useState<'poster' | 'backdrop' | null>(null);
  const posterFileRef = useRef<HTMLInputElement>(null);
  const backdropFileRef = useRef<HTMLInputElement>(null);

  const handleDirectImageUpload = async (file: File | undefined | null, kind: 'poster' | 'backdrop') => {
    if (!file || !canManageMovies) return;
    setUploadError((prev) => ({ ...prev, [kind]: undefined }));
    setUploadNote((prev) => ({ ...prev, [kind]: undefined }));
    setUploadingKind(kind);
    try {
      const uploaded = await uploadMovieImageFromComputer(file, kind);
      setForm((prev) => ({
        ...prev,
        ...(kind === 'poster' ? { posterUrl: uploaded.url } : { backdropUrl: uploaded.url }),
      }));
      setUploadNote((prev) => ({
        ...prev,
        [kind]: uploaded.cloudSaved
          ? `Uploaded permanently to Cloud (${(uploaded.byteSize / 1024).toFixed(0)} KB)`
          : `Uploaded locally (${(uploaded.byteSize / 1024).toFixed(0)} KB) — sign in with Google to save permanently across restarts.`,
      }));
    } catch (err) {
      setUploadError((prev) => ({
        ...prev,
        [kind]: err instanceof Error ? err.message : 'Failed to upload image.',
      }));
    } finally {
      setUploadingKind(null);
      if (kind === 'poster' && posterFileRef.current) posterFileRef.current.value = '';
      if (kind === 'backdrop' && backdropFileRef.current) backdropFileRef.current.value = '';
    }
  };

  const handleDeleteMovie = async () => {
    if (!editingMovie || !canManageMovies) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await adminApi.deleteMovie(editingMovie.id);
      clearPendingCloudMovieIds([editingMovie.id]);
      if (await waitForCloudOwnerConnection()) {
        await deleteMovieFromCloud(editingMovie.id);
      }
      setDeleteDialogOpen(false);
      if (onDeleted) {
        onDeleted();
      } else {
        onSaved();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete movie.';
      setDeleteError(msg);
      setError(msg);
    } finally {
      setDeleting(false);
    }
  };

  const handleTestPlaybackUrl = async () => {
    const targetUrl = form.hlsUrl.trim() || form.mp4Url.trim();
    if (!targetUrl) return;
    setTestingUrl(true);
    setUrlTestResult(null);
    try {
      const res = await adminApi.probeVideo(targetUrl);
      setUrlTestResult(res);
    } catch (err) {
      setUrlTestResult({
        ok: false,
        status: 'broken',
        kind: 'invalid',
        message: err instanceof Error ? err.message : 'Unable to test playback URL.',
      });
    } finally {
      setTestingUrl(false);
    }
  };

  useEffect(() => {
    Promise.all([
      adminApi.getCategories(),
      adminApi.getGenres(),
      adminApi.getSections().catch(() => null),
    ])
      .then(([catRes, genRes, secRes]) => {
        setCategoriesList(catRes.categories);
        setGenresList(genRes.genres);
        if (secRes && Array.isArray(secRes.sections)) {
          setSectionsList(secRes.sections);
          setSectionsLoaded(true);
        }
      })
      .catch(() => {});
  }, []);

  const handleTitleChange = (val: string) => {
    setForm((prev) => ({
      ...prev,
      title: val,
      originalTitle: prev.originalTitle === prev.title || !prev.originalTitle ? val : prev.originalTitle,
      slug: slugEditedManually ? prev.slug : slugifyTitle(val),
    }));
  };

  const toggleArrayValue = (key: 'genres' | 'categories' | 'sections', value: string) => {
    setForm((prev) => {
      const current = prev[key];
      const next = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      return { ...prev, [key]: next };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!canManageMovies) {
      setError('Your current role has read-only access for catalog entries.');
      return;
    }

    const effectiveDownloadOnly =
      downloadOnly || (!form.mp4Url.trim() && !form.hlsUrl.trim());
    const payload: MovieFormPayload = {
      ...form,
      mp4Url: effectiveDownloadOnly ? '' : form.mp4Url.trim(),
      hlsUrl: effectiveDownloadOnly ? '' : form.hlsUrl.trim(),
      downloadOnly: effectiveDownloadOnly,
    };

    const validationError = validateAdminMovieForm(payload);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      let savedId = editingMovie?.id || '';
      let savedMovieItem: AdminMovieItem | undefined;
      let syncedMovies: AdminMovieItem[] = [];
      let syncedIds: string[] = [];
      let syncedDuplicateCount = 0;
      if (editingMovie) {
        const res = await adminApi.updateMovie(editingMovie.id, payload);
        savedId = res.id || editingMovie.id;
        savedMovieItem = res.movie;
        syncedDuplicateCount = Number(res.syncedDuplicateCount || 0);
        if (Array.isArray(res.syncedMovies) && res.syncedMovies.length > 0) {
          syncedMovies = res.syncedMovies;
        }
        if (Array.isArray(res.syncedIds) && res.syncedIds.length > 0) {
          syncedIds = res.syncedIds;
        }
      } else {
        const res = await adminApi.createMovie(payload);
        savedId = res.id;
        savedMovieItem = res.movie;
      }

      if (!savedId) {
        throw new Error('Server did not return a valid movie ID.');
      }

      if (syncedIds.length === 0) {
        syncedIds = [savedId];
      }

      const cloudReady = await waitForCloudOwnerConnection();
      if (cloudReady) {
        let moviesToSync = syncedMovies;
        if (moviesToSync.length === 0 && savedMovieItem) {
          moviesToSync = [savedMovieItem];
        }
        if (moviesToSync.length === 0) {
          const allRecent = await adminApi.getMovies({ pageSize: 500 });
          const idSet = new Set(syncedIds);
          moviesToSync = allRecent.items.filter((m) => idSet.has(m.id));
        }
        if (moviesToSync.length === 0) {
          markMoviesPendingCloudSync(syncedIds);
          throw new Error(
            'Movie saved locally, but could not load it for Cloud sync. Click Cloud Sync to retry.'
          );
        }
        try {
          let synced = false;
          if (moviesToSync.length > 1) {
            synced = (await syncMoviesBatchToCloud(moviesToSync)) > 0;
          } else {
            synced = await syncMovieToCloud(moviesToSync[0]);
          }
          if (!synced) {
            markMoviesPendingCloudSync(syncedIds);
            onSaved({ cloudSynced: false, title: payload.title, syncedDuplicateCount });
            return;
          }
          clearPendingCloudMovieIds(syncedIds);
          onSaved({ cloudSynced: true, title: payload.title, syncedDuplicateCount });
          return;
        } catch (cloudErr) {
          markMoviesPendingCloudSync(syncedIds);
          throw new Error(
            cloudErr instanceof Error
              ? `Cloud sync failed (movie saved locally & queued for retry): ${cloudErr.message}`
              : 'Cloud sync failed. Click Cloud Sync to retry.'
          );
        }
      }

      // Cloud Sync not connected: keep track of unsynced IDs so reconnect pushes every copy automatically
      markMoviesPendingCloudSync(syncedIds);
      onSaved({ cloudSynced: false, title: payload.title, syncedDuplicateCount });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save movie.');
    } finally {
      setSubmitting(false);
    }
  };

  const previewPoster = sanitizeSafeImageSrc(form.posterUrl);
  const previewBackdrop = sanitizeSafeImageSrc(form.backdropUrl);

  return (
    <div className="space-y-5 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="p-2 rounded-lg bg-[#131a29] hover:bg-[#1b2436] border border-white/10 text-[#cbd5e1] cursor-pointer"
            aria-label="Back to movies list"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <div>
            <h2 className="font-display text-lg font-bold text-[#f8fafc]">
              {editingMovie ? `Edit Movie: ${editingMovie.title}` : 'Add New Movie'}
            </h2>
            <p className="text-xs text-[#94a3b8]">
              Complete metadata, taxonomy tags, and stream links saved permanently to Cloud &amp; local database.
            </p>
          </div>
        </div>
      </div>

      {!cloudConnected && (
        <div
          role="alert"
          className="rounded-lg bg-[#f5b915]/10 border border-[#f5b915]/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#fde68a]"
        >
          <span>
            Cloud Sync is off. Connect your owner Google account before saving so this movie stays saved permanently.
          </span>
          {onConnectCloudSync && (
            <button
              type="button"
              disabled={cloudBusy}
              onClick={onConnectCloudSync}
              className="px-3 py-1 rounded-md bg-[#f5b915] text-[#0e131f] font-bold cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {cloudBusy ? 'Connecting...' : 'Connect Google'}
            </button>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs font-medium text-red-300">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Main Metadata Column */}
        <div className="lg:col-span-2 space-y-5">
          <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">
              Core Information
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="mov-title" className="block text-xs font-semibold text-[#cbd5e1]">
                  Movie Title *
                </label>
                <input
                  id="mov-title"
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder="Echoes of Midnight"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-sm text-[#f8fafc] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="mov-original-title" className="block text-xs font-semibold text-[#cbd5e1]">
                  Original Title
                </label>
                <input
                  id="mov-original-title"
                  type="text"
                  value={form.originalTitle}
                  onChange={(e) => setForm((p) => ({ ...p, originalTitle: e.target.value }))}
                  placeholder="Original release title"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-sm text-[#f8fafc] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="mov-slug" className="block text-xs font-semibold text-[#cbd5e1]">
                  Movie Slug
                </label>
                <input
                  id="mov-slug"
                  type="text"
                  value={form.slug}
                  onChange={(e) => {
                    setSlugEditedManually(true);
                    setForm((p) => ({ ...p, slug: e.target.value }));
                  }}
                  placeholder="echoes-of-midnight"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-sm text-[#f8fafc] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="mov-language" className="block text-xs font-semibold text-[#cbd5e1]">
                  Language *
                </label>
                <input
                  id="mov-language"
                  type="text"
                  required
                  value={form.languageLabel}
                  onChange={(e) => setForm((p) => ({ ...p, languageLabel: e.target.value }))}
                  placeholder="Hindi + English"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-sm text-[#f8fafc] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="mov-year" className="block text-xs font-semibold text-[#cbd5e1]">
                  Release Year *
                </label>
                <input
                  id="mov-year"
                  type="number"
                  min={1900}
                  max={2100}
                  required
                  value={form.releaseYear}
                  onChange={(e) => setForm((p) => ({ ...p, releaseYear: Number(e.target.value) }))}
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-sm text-[#f8fafc] tabular-nums focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="mov-released-date" className="block text-xs font-semibold text-[#cbd5e1]">
                  Release Date Label
                </label>
                <input
                  id="mov-released-date"
                  type="text"
                  value={form.releasedDate}
                  onChange={(e) => setForm((p) => ({ ...p, releasedDate: e.target.value }))}
                  placeholder="18 Nov 2026"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-sm text-[#f8fafc] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="mov-duration" className="block text-xs font-semibold text-[#cbd5e1]">
                  Duration
                </label>
                <input
                  id="mov-duration"
                  type="text"
                  value={form.duration}
                  onChange={(e) => setForm((p) => ({ ...p, duration: e.target.value }))}
                  placeholder="2h 18m"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-sm text-[#f8fafc] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="mov-country" className="block text-xs font-semibold text-[#cbd5e1]">
                  Country
                </label>
                <input
                  id="mov-country"
                  type="text"
                  value={form.country}
                  onChange={(e) => setForm((p) => ({ ...p, country: e.target.value }))}
                  placeholder="India / United States"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-sm text-[#f8fafc] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="mov-director" className="block text-xs font-semibold text-[#cbd5e1]">
                  Director
                </label>
                <input
                  id="mov-director"
                  type="text"
                  value={form.director}
                  onChange={(e) => setForm((p) => ({ ...p, director: e.target.value }))}
                  placeholder="Director name"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-sm text-[#f8fafc] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="mov-imdb" className="block text-xs font-semibold text-[#cbd5e1]">
                  IMDb Rating (Optional)
                </label>
                <input
                  id="mov-imdb"
                  type="text"
                  value={form.imdbRating}
                  onChange={(e) => setForm((p) => ({ ...p, imdbRating: e.target.value }))}
                  placeholder="8.6"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-sm text-[#f8fafc] tabular-nums focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="mov-cast" className="block text-xs font-semibold text-[#cbd5e1]">
                Cast (comma-separated)
              </label>
              <input
                id="mov-cast"
                type="text"
                value={form.cast}
                onChange={(e) => setForm((p) => ({ ...p, cast: e.target.value }))}
                placeholder="Shah Rukh Khan, Deepika Padukone, Vicky Kaushal"
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-sm text-[#f8fafc] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="mov-description" className="block text-xs font-semibold text-[#cbd5e1]">
                Description / Synopsis
              </label>
              <textarea
                id="mov-description"
                rows={4}
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Enter movie storyline, audio highlights, and viewer overview..."
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-sm text-[#f8fafc] focus:outline-none"
              />
            </div>
          </div>

          {/* Genres & Categories */}
          <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">
              Genres, Categories & Homepage Sections
            </h3>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#94a3b8]">Genres</p>
              <div className="flex flex-wrap gap-2">
                {(genresList.length > 0
                  ? genresList.map((g) => g.name)
                  : ['Action', 'Thriller', 'Crime', 'Drama', 'Sci-Fi', 'Comedy', 'Romance', 'Horror']
                ).map((genreName) => {
                  const active = form.genres.includes(genreName);
                  return (
                    <button
                      key={genreName}
                      type="button"
                      onClick={() => toggleArrayValue('genres', genreName)}
                      aria-pressed={active}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#14b8a6]/15 border-[#14b8a6] text-[#14b8a6]'
                          : 'bg-[#0e131f] border-white/10 text-[#94a3b8] hover:text-[#f8fafc]'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" aria-hidden="true" />}
                      <span>{genreName}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#94a3b8]">Categories</p>
              <div className="flex flex-wrap gap-2">
                {(categoriesList.length > 0
                  ? categoriesList.map((c) => c.name)
                  : ['New release', 'Hollywood', 'Bollywood', 'South', 'Trending', 'Series', 'Movies']
                ).map((catName) => {
                  const active = form.categories.includes(catName);
                  return (
                    <button
                      key={catName}
                      type="button"
                      onClick={() => toggleArrayValue('categories', catName)}
                      aria-pressed={active}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#f5b915]/15 border-[#f5b915] text-[#f5b915]'
                          : 'bg-[#0e131f] border-white/10 text-[#94a3b8] hover:text-[#f8fafc]'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" aria-hidden="true" />}
                      <span>{catName}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#94a3b8]">Storefront Sliders</p>
              {(() => {
                const assignableSections = sectionsLoaded
                  ? [...sectionsList]
                      .sort((a, b) => a.sortOrder - b.sortOrder)
                      .map((s) => ({
                        id: s.ruleType === 'section' ? s.ruleValue || s.id : s.id,
                        label: s.title,
                        ruleType: s.ruleType,
                        isActive: s.isActive,
                      }))
                  : SECTION_OPTIONS.map((s) => ({
                      ...s,
                      ruleType: 'section' as const,
                      isActive: true,
                    }));
                if (assignableSections.length === 0) {
                  return (
                    <p className="text-[11px] text-[#64748b] rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2">
                      No homepage sections found. Create one in Homepage Sections Manager to assign movies here.
                    </p>
                  );
                }
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {assignableSections.map((sec) => (
                      <label
                        key={sec.id}
                        className="flex items-center gap-2 rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#cbd5e1] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={form.sections.includes(sec.id)}
                          onChange={() => toggleArrayValue('sections', sec.id)}
                          className="accent-[#14b8a6]"
                        />
                        <span className="truncate">{sec.label}</span>
                        {sec.ruleType !== 'section' && (
                          <span className="ml-auto text-[10px] text-[#64748b] shrink-0">
                            {sec.ruleType}
                          </span>
                        )}
                        {!sec.isActive && (
                          <span className="text-[10px] text-[#f5b915] shrink-0">
                            hidden
                          </span>
                        )}
                      </label>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>

          <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-sm font-bold text-[#f8fafc]">
                    Video Streams &amp; Downloading Links
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                      downloadOnly || (!form.mp4Url.trim() && !form.hlsUrl.trim())
                        ? 'bg-[#f5b915]/15 text-[#f5b915] border border-[#f5b915]/30'
                        : 'bg-[#14b8a6]/15 text-[#14b8a6] border border-[#14b8a6]/30'
                    }`}
                  >
                    {downloadOnly || (!form.mp4Url.trim() && !form.hlsUrl.trim())
                      ? 'Download-Only'
                      : 'Streaming + Download'}
                  </span>
                </div>
                <p className="text-[11px] text-[#94a3b8] mt-0.5">
                  Leave streaming URLs blank (or enable Download-Only) to hide the player and show only download links.
                </p>
              </div>
              <button
                type="button"
                disabled={testingUrl || downloadOnly || (!form.mp4Url.trim() && !form.hlsUrl.trim())}
                onClick={handleTestPlaybackUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1b2436] hover:bg-[#233048] border border-white/10 text-xs font-semibold text-[#14b8a6] cursor-pointer disabled:opacity-50"
              >
                <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{testingUrl ? 'Testing...' : 'Test Playback URL'}</span>
              </button>
            </div>

            <label className="flex items-start gap-2.5 rounded-lg bg-[#0e131f] border border-white/10 px-3.5 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={downloadOnly}
                onChange={(e) => {
                  const next = e.target.checked;
                  setDownloadOnly(next);
                  setUrlTestResult(null);
                  if (next) {
                    setForm((p) => ({ ...p, mp4Url: '', hlsUrl: '' }));
                  }
                }}
                className="accent-[#f5b915] mt-0.5 w-4 h-4 shrink-0"
              />
              <span className="text-xs leading-snug">
                <span className="font-semibold text-[#f8fafc] block">
                  Download-Only Mode (No Streaming)
                </span>
                <span className="text-[11px] text-[#94a3b8]">
                  Clears all streaming URLs for this movie so visitors only see the Download button and options.
                </span>
              </span>
            </label>

            {(() => {
              const hasPrimaryStream = !downloadOnly && Boolean(form.mp4Url.trim());
              const hasHlsStream = !downloadOnly && Boolean(form.hlsUrl.trim());
              const hasAnyStream = hasPrimaryStream || hasHlsStream;
              const downloadEntries = [
                form.downloadUrl.trim() ? '1080p' : '',
                (form.downloadUrl2 || '').trim() ? '720p' : '',
                (form.downloadUrl3 || '').trim() ? '480p' : '',
              ].filter(Boolean);
              const hasAnySavedLinks = Boolean(
                editingMovie &&
                  editingMovie.videos.some(
                    (v) =>
                      String(v.mp4_url || '').trim() ||
                      String(v.hls_url || '').trim() ||
                      String(v.download_url || '').trim()
                  )
              );
              return (
                <>
                  <div className="rounded-lg bg-[#0e131f] border border-white/10 px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                    <span
                      className={`inline-flex items-center gap-1.5 font-semibold ${
                        hasAnyStream ? 'text-[#5eead4]' : 'text-[#64748b]'
                      }`}
                    >
                      {hasAnyStream && <Check className="w-3.5 h-3.5 text-[#14b8a6]" aria-hidden="true" />}
                      <span>
                        Stream Link: {hasAnyStream ? 'Added' : 'Not Added'}
                      </span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 font-semibold ${
                        downloadEntries.length > 0 ? 'text-[#fde68a]' : 'text-[#64748b]'
                      }`}
                    >
                      {downloadEntries.length > 0 && (
                        <Check className="w-3.5 h-3.5 text-[#f5b915]" aria-hidden="true" />
                      )}
                      <span>
                        Download Links:{' '}
                        {downloadEntries.length > 0
                          ? `${downloadEntries.length} Added (${downloadEntries.join(', ')})`
                          : 'Not Added'}
                      </span>
                    </span>
                    {hasAnySavedLinks && (
                      <span className="ml-auto text-[11px] font-medium text-[#14b8a6]">
                        Saved manual links detected
                      </span>
                    )}
                  </div>

                  {urlTestResult && (
                    <div
                      role="status"
                      className={`rounded-lg border px-3 py-2 text-xs ${
                        urlTestResult.ok
                          ? 'bg-[#16a34a]/10 border-[#16a34a]/30 text-[#86efac]'
                          : 'bg-red-500/10 border-red-500/30 text-red-300'
                      }`}
                    >
                      {urlTestResult.message}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="mov-mp4" className="flex items-center justify-between gap-2 text-xs font-semibold text-[#cbd5e1]">
                        <span>Primary Video / Embed URL (Optional)</span>
                        {hasPrimaryStream && (
                          <span className="text-[10px] font-bold text-[#14b8a6] uppercase">Added</span>
                        )}
                      </label>
                      <input
                        id="mov-mp4"
                        type="text"
                        disabled={downloadOnly}
                        value={form.mp4Url}
                        onChange={(e) => setForm((p) => ({ ...p, mp4Url: e.target.value }))}
                        placeholder={downloadOnly ? 'Disabled in Download-Only mode' : 'Leave blank for Download-Only, or enter https://...'}
                        className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none disabled:opacity-50"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="mov-hls" className="flex items-center justify-between gap-2 text-xs font-semibold text-[#cbd5e1]">
                        <span>HLS M3U8 Playback URL (Optional)</span>
                        {hasHlsStream && (
                          <span className="text-[10px] font-bold text-[#14b8a6] uppercase">Added</span>
                        )}
                      </label>
                      <input
                        id="mov-hls"
                        type="text"
                        disabled={downloadOnly}
                        value={form.hlsUrl}
                        onChange={(e) => setForm((p) => ({ ...p, hlsUrl: e.target.value }))}
                        placeholder={downloadOnly ? 'Disabled in Download-Only mode' : 'https://cdn.example.com/master.m3u8'}
                        className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none disabled:opacity-50"
                      />
                    </div>
                  </div>

                  <div className="pt-2 border-t border-white/10 space-y-3">
                    <p className="text-xs font-semibold text-[#f5b915]">
                      Downloading Links (For Downloading Only)
                    </p>
                    <div className="space-y-1.5">
                      <label htmlFor="mov-download-url" className="flex items-center justify-between gap-2 text-xs font-semibold text-[#cbd5e1]">
                        <span>Primary Download Link (1080p HD)</span>
                        {form.downloadUrl.trim() && (
                          <span className="text-[10px] font-bold text-[#f5b915] uppercase">Added</span>
                        )}
                      </label>
                      <input
                        id="mov-download-url"
                        type="text"
                        value={form.downloadUrl}
                        onChange={(e) => setForm((p) => ({ ...p, downloadUrl: e.target.value }))}
                        placeholder="https://download.example.com/movie-1080p.mp4 or file link"
                        className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label htmlFor="mov-download-url-2" className="flex items-center justify-between gap-2 text-xs font-semibold text-[#cbd5e1]">
                          <span>Download Mirror 2 (720p — Optional)</span>
                          {(form.downloadUrl2 || '').trim() && (
                            <span className="text-[10px] font-bold text-[#f5b915] uppercase">Added</span>
                          )}
                        </label>
                        <input
                          id="mov-download-url-2"
                          type="text"
                          value={form.downloadUrl2 || ''}
                          onChange={(e) => setForm((p) => ({ ...p, downloadUrl2: e.target.value }))}
                          placeholder="https://download.example.com/movie-720p.mp4"
                          className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor="mov-download-url-3" className="flex items-center justify-between gap-2 text-xs font-semibold text-[#cbd5e1]">
                          <span>Download Mirror 3 (480p — Optional)</span>
                          {(form.downloadUrl3 || '').trim() && (
                            <span className="text-[10px] font-bold text-[#f5b915] uppercase">Added</span>
                          )}
                        </label>
                        <input
                          id="mov-download-url-3"
                          type="text"
                          value={form.downloadUrl3 || ''}
                          onChange={(e) => setForm((p) => ({ ...p, downloadUrl3: e.target.value }))}
                          placeholder="https://download.example.com/movie-480p.mp4"
                          className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>

        {/* Right Sidebar Column: Artwork & Publish Controls */}
        <div className="space-y-5">
          <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-5">
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">
              Poster &amp; Backdrop Media
            </h3>

            {/* Poster Section */}
            <div className="space-y-2.5">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (canManageMovies) setDragTarget('poster');
                }}
                onDragLeave={() => setDragTarget((t) => (t === 'poster' ? null : t))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragTarget(null);
                  const file = e.dataTransfer.files?.[0];
                  handleDirectImageUpload(file, 'poster');
                }}
                className={`relative w-40 aspect-[2/3] rounded-lg overflow-hidden bg-[#0e131f] border-2 mx-auto flex items-center justify-center transition-colors ${
                  dragTarget === 'poster'
                    ? 'border-[#14b8a6] border-dashed'
                    : 'border-white/10'
                }`}
              >
                {previewPoster ? (
                  <img
                    src={previewPoster}
                    alt="Poster preview"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Film className="w-8 h-8 text-[#64748b]" aria-hidden="true" />
                )}
                {uploadingKind === 'poster' && (
                  <div className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center gap-1.5 text-[#14b8a6]">
                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                    <span className="text-[11px] font-semibold">Uploading...</span>
                  </div>
                )}
              </div>

              <input
                ref={posterFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => handleDirectImageUpload(e.target.files?.[0], 'poster')}
                className="hidden"
                aria-label="Upload poster image from computer"
                data-testid="poster-file-input"
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!canManageMovies || uploadingKind !== null}
                  onClick={() => posterFileRef.current?.click()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#14b8a6]/15 hover:bg-[#14b8a6]/25 border border-[#14b8a6]/40 text-xs font-bold text-[#14b8a6] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {uploadingKind === 'poster' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Upload Poster</span>
                </button>
                {form.posterUrl && (
                  <button
                    type="button"
                    disabled={!canManageMovies}
                    onClick={() => {
                      setForm((p) => ({ ...p, posterUrl: '' }));
                      setUploadNote((p) => ({ ...p, poster: undefined }));
                    }}
                    title="Clear poster image"
                    aria-label="Clear poster image"
                    className="p-2 rounded-lg bg-[#0e131f] hover:bg-red-500/15 border border-white/10 text-[#94a3b8] hover:text-red-300 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {uploadNote.poster && (
                <p className="text-[11px] font-medium text-[#14b8a6]">{uploadNote.poster}</p>
              )}
              {uploadError.poster && (
                <p role="alert" className="text-[11px] font-medium text-red-300">
                  {uploadError.poster}
                </p>
              )}

              <div className="space-y-1">
                <label htmlFor="mov-poster" className="block text-xs font-semibold text-[#cbd5e1]">
                  Poster Image URL
                </label>
                <input
                  id="mov-poster"
                  type="text"
                  value={form.posterUrl}
                  onChange={(e) => setForm((p) => ({ ...p, posterUrl: e.target.value }))}
                  placeholder="https://... or upload from computer"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
                />
              </div>
            </div>

            {/* Backdrop Section */}
            <div className="pt-4 border-t border-white/10 space-y-2.5">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (canManageMovies) setDragTarget('backdrop');
                }}
                onDragLeave={() => setDragTarget((t) => (t === 'backdrop' ? null : t))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragTarget(null);
                  const file = e.dataTransfer.files?.[0];
                  handleDirectImageUpload(file, 'backdrop');
                }}
                className={`relative w-full aspect-video rounded-lg overflow-hidden bg-[#0e131f] border-2 flex items-center justify-center transition-colors ${
                  dragTarget === 'backdrop'
                    ? 'border-[#14b8a6] border-dashed'
                    : 'border-white/10'
                }`}
              >
                {previewBackdrop ? (
                  <img
                    src={previewBackdrop}
                    alt="Backdrop preview"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1 text-[#64748b] text-[11px]">
                    <ImagePlus className="w-6 h-6" aria-hidden="true" />
                    <span>Drop wide banner or upload below</span>
                  </div>
                )}
                {uploadingKind === 'backdrop' && (
                  <div className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center gap-1.5 text-[#14b8a6]">
                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                    <span className="text-[11px] font-semibold">Uploading...</span>
                  </div>
                )}
              </div>

              <input
                ref={backdropFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => handleDirectImageUpload(e.target.files?.[0], 'backdrop')}
                className="hidden"
                aria-label="Upload backdrop image from computer"
                data-testid="backdrop-file-input"
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!canManageMovies || uploadingKind !== null}
                  onClick={() => backdropFileRef.current?.click()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1b2436] hover:bg-[#233048] border border-white/15 text-xs font-semibold text-[#f8fafc] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {uploadingKind === 'backdrop' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="w-3.5 h-3.5 text-[#14b8a6]" aria-hidden="true" />
                  )}
                  <span>Upload Backdrop</span>
                </button>
                {form.backdropUrl && (
                  <button
                    type="button"
                    disabled={!canManageMovies}
                    onClick={() => {
                      setForm((p) => ({ ...p, backdropUrl: '' }));
                      setUploadNote((p) => ({ ...p, backdrop: undefined }));
                    }}
                    title="Clear backdrop image"
                    aria-label="Clear backdrop image"
                    className="p-2 rounded-lg bg-[#0e131f] hover:bg-red-500/15 border border-white/10 text-[#94a3b8] hover:text-red-300 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {uploadNote.backdrop && (
                <p className="text-[11px] font-medium text-[#14b8a6]">{uploadNote.backdrop}</p>
              )}
              {uploadError.backdrop && (
                <p role="alert" className="text-[11px] font-medium text-red-300">
                  {uploadError.backdrop}
                </p>
              )}

              <div className="space-y-1">
                <label htmlFor="mov-backdrop" className="block text-xs font-semibold text-[#cbd5e1]">
                  Backdrop Image URL
                </label>
                <input
                  id="mov-backdrop"
                  type="text"
                  value={form.backdropUrl}
                  onChange={(e) => setForm((p) => ({ ...p, backdropUrl: e.target.value }))}
                  placeholder="Optional wide banner URL or upload"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
                />
              </div>
            </div>

            <p className="text-[11px] text-[#64748b] leading-relaxed">
              JPG, PNG, WebP, or GIF supported. Uploaded images are compressed automatically and saved permanently in the database.
            </p>
          </div>

          <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">
              Publishing & Visibility
            </h3>

            <div className="space-y-1.5">
              <label htmlFor="mov-quality" className="block text-xs font-semibold text-[#cbd5e1]">
                Release Quality Badge
              </label>
              <select
                id="mov-quality"
                value={form.quality}
                onChange={(e) =>
                  setForm((p) => ({ ...p, quality: e.target.value as 'HD' | 'HD-CAM' | 'CAM' }))
                }
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
              >
                <option value="HD">HD</option>
                <option value="HD-CAM">HD-CAM</option>
                <option value="CAM">CAM</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="mov-publish-status" className="block text-xs font-semibold text-[#cbd5e1]">
                Publish Status
              </label>
              <select
                id="mov-publish-status"
                value={form.publishStatus}
                onChange={(e) =>
                  setForm((p) => ({ ...p, publishStatus: e.target.value as 'published' | 'draft' }))
                }
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
              >
                <option value="published">Published (Live on Storefront)</option>
                <option value="draft">Draft (Hidden from Public)</option>
              </select>
            </div>

            <label className="flex items-center justify-between gap-3 rounded-lg bg-[#0e131f] border border-white/10 px-3.5 py-2.5 cursor-pointer">
              <span className="text-xs font-semibold text-[#cbd5e1]">Featured Movie</span>
              <input
                type="checkbox"
                checked={form.isFeatured}
                onChange={(e) => setForm((p) => ({ ...p, isFeatured: e.target.checked }))}
                className="accent-[#f5b915] w-4 h-4"
              />
            </label>

            <div className="pt-2 flex flex-col gap-2">
              <button
                type="submit"
                disabled={submitting || !canManageMovies}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#14b8a6] hover:brightness-110 text-[#0e131f] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>
                  {submitting
                    ? 'Saving...'
                    : editingMovie
                    ? 'Update Movie'
                    : 'Publish / Save Movie'}
                </span>
              </button>

              <button
                type="button"
                onClick={onCancel}
                className="w-full py-2 px-4 rounded-lg bg-[#1b2436] hover:bg-[#1f293d] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer"
              >
                Cancel
              </button>

              {editingMovie && canManageMovies && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteDialogOpen(true);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-4 rounded-lg bg-red-600/15 hover:bg-red-600/25 border border-red-500/30 text-xs font-bold text-red-300 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Delete Movie</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </form>

      <AdminConfirmDialog
        open={deleteDialogOpen}
        title="Delete Movie"
        description={
          editingMovie
            ? `Permanently delete "${editingMovie.title}" and all linked video sources, reviews, and reports?`
            : ''
        }
        confirmLabel="Delete Movie"
        busy={deleting}
        error={deleteError}
        onConfirm={handleDeleteMovie}
        onCancel={() => {
          setDeleteDialogOpen(false);
          setDeleteError(null);
        }}
      />
    </div>
  );
};
