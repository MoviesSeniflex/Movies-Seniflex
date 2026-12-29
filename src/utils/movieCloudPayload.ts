import type { AdminMovieItem } from '../types/admin.ts';
import type { QualityBadge } from '../types/movie.ts';

export function safeCloudId(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return cleaned.length >= 2 ? cleaned : fallback;
}

export function safeStr(raw: unknown, maxLen: number): string {
  return String(raw ?? '').trim().slice(0, maxLen);
}

export function safeStringList(raw: unknown, maxItems: number, maxItemLen = 100): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => safeStr(entry, maxItemLen))
    .filter((entry) => entry.length > 0)
    .slice(0, maxItems);
}

export function normalizeUrlForCloud(raw: unknown): string {
  const trimmed = safeStr(raw, 1000);
  if (!trimmed) return '';
  // Rewrite local/ephemeral preview-origin upload links to portable relative /api/uploads/img-... paths
  const uploadMatch = trimmed.match(/\/api\/uploads\/(img-[a-f0-9]{12})$/i);
  if (uploadMatch) {
    const winOrigin =
      typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
    if (
      trimmed.startsWith('/api/uploads/') ||
      (winOrigin && trimmed.startsWith(winOrigin)) ||
      /https?:\/\/ais-(?:dev|pre)-[^/]+\/api\/uploads\//i.test(trimmed)
    ) {
      return `/api/uploads/${uploadMatch[1].toLowerCase()}`;
    }
  }
  return trimmed;
}

export function normalizeCloudQuality(raw: unknown): QualityBadge {
  const q = String(raw || '').toUpperCase();
  if (q === 'HD-CAM' || q === 'CAM' || q === 'HD') return q;
  return 'HD';
}

export function buildMovieCloudFields(movie: AdminMovieItem): Record<string, unknown> {
  const videos = Array.isArray(movie.videos) ? movie.videos : [];
  const primary = videos.find((v) => v.is_primary === 1) || videos[0];
  const remaining = videos.filter((v) => v !== primary);
  const s2 = remaining.find((v) => String(v.source_name || '').includes('Server 2')) || remaining[0];
  const s3 =
    remaining.find((v) => v !== s2 && String(v.source_name || '').includes('Server 3')) ||
    remaining.find((v) => v !== s2);

  const pickStream = (v: typeof primary | undefined) =>
    v ? normalizeUrlForCloud(v.hls_url || v.mp4_url || '') : '';

  const downloadLinks = videos
    .filter((v) => typeof v.download_url === 'string' && v.download_url.trim().length > 0)
    .slice(0, 10)
    .map((v) => ({
      videoId: safeStr(v.id || '', 120),
      label: safeStr(v.source_name || 'Download', 120),
      quality: safeStr(v.quality || 'HD', 40),
      url: normalizeUrlForCloud(v.download_url),
    }));

  const yearNum = Math.round(Number(movie.releaseYear) || new Date().getFullYear());
  const clampedYear = Math.max(1900, Math.min(2100, yearNum));
  const rawAddedAt = Number(movie.addedAt);
  const fallbackAddedAt = Number(new Date().toISOString().slice(0, 10).replace(/-/g, ''));
  const addedAtNum = Math.max(
    0,
    Math.min(99999999, Math.round(Number.isFinite(rawAddedAt) && rawAddedAt > 0 ? rawAddedAt : fallbackAddedAt))
  );

  const fields: Record<string, unknown> = {
    title: safeStr(movie.title || 'Untitled Movie', 200) || 'Untitled Movie',
    languageLabel: safeStr(movie.languageLabel || '', 100),
    year: clampedYear,
    quality: normalizeCloudQuality(movie.quality),
    posterUrl: normalizeUrlForCloud(movie.posterUrl),
    sections: safeStringList(movie.sections, 20, 80),
    categories: safeStringList(movie.categories, 20, 80),
    genres: safeStringList(movie.genres, 20, 80),
    cast: safeStringList(movie.cast, 40, 80),
    duration: safeStr(movie.duration || '', 60),
    synopsis: safeStr(movie.description || '', 2500),
    server1: pickStream(primary),
    server2: pickStream(s2),
    server3: pickStream(s3),
    downloadLinks,
    addedAt: addedAtNum,
    publishStatus: movie.publishStatus === 'draft' ? 'draft' : 'published',
  };

  if (typeof movie.imdbRating === 'number' && Number.isFinite(movie.imdbRating)) {
    fields.rating = Math.max(0, Math.min(10, movie.imdbRating));
  }
  if (typeof movie.releasedDate === 'string' && movie.releasedDate.trim()) {
    fields.releasedDate = safeStr(movie.releasedDate, 60);
  }

  return fields;
}

const PENDING_CLOUD_MOVIES_KEY = 'seniflex_pending_cloud_movie_ids';

export function parsePendingIdList(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .map((item) => String(item ?? '').trim())
          .filter((item) => /^[a-zA-Z0-9_-]{2,128}$/.test(item))
      )
    );
  } catch {
    return [];
  }
}

export function getPendingCloudMovieIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    return parsePendingIdList(window.localStorage.getItem(PENDING_CLOUD_MOVIES_KEY));
  } catch {
    return [];
  }
}

export function markMoviesPendingCloudSync(ids: string[]): string[] {
  if (typeof window === 'undefined') return [];
  const next = Array.from(
    new Set([
      ...getPendingCloudMovieIds(),
      ...ids.map((id) => String(id || '').trim()).filter((id) => /^[a-zA-Z0-9_-]{2,128}$/.test(id)),
    ])
  ).slice(-500);
  try {
    window.localStorage.setItem(PENDING_CLOUD_MOVIES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearPendingCloudMovieIds(ids: string[]): string[] {
  if (typeof window === 'undefined') return [];
  const removeSet = new Set(ids.map((id) => String(id || '').trim()));
  const next = getPendingCloudMovieIds().filter((id) => !removeSet.has(id));
  try {
    if (next.length === 0) {
      window.localStorage.removeItem(PENDING_CLOUD_MOVIES_KEY);
    } else {
      window.localStorage.setItem(PENDING_CLOUD_MOVIES_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage errors
  }
  return next;
}
