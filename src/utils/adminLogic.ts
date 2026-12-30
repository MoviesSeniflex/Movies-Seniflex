import type { AdminRole, MovieFormPayload } from '../types/admin.ts';

export const REPORT_ISSUE_OPTIONS = [
  'Video not playing',
  'Audio not working',
  'Image not showing',
  'Share not working',
] as const;

export function validateUserReportInput(input: {
  issues: string[];
  details: string;
  email?: string;
}): string | null {
  const hasIssue = input.issues.some((i) => i.trim().length > 0);
  const hasDetails = input.details.trim().length > 0;
  if (!hasIssue && !hasDetails) {
    return 'Please select at least one issue or describe your problem.';
  }
  const email = (input.email || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Please enter a valid email address or leave it blank.';
  }
  return null;
}

const CLOUD_SHARE_PAGE_HOSTS = new Set([
  'drive.google.com',
  'docs.google.com',
  'dropbox.com',
  'www.dropbox.com',
  'mega.nz',
  'mediafire.com',
  'www.mediafire.com',
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
  'vimeo.com',
  'terabox.com',
  'www.terabox.com',
]);

export function slugifyTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function validateDownloadUrlFormat(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) {
    if (trimmed.includes('..')) {
      return 'Invalid local download path.';
    }
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return 'Download link must be a valid https:// URL or local /videos/... path.';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'Only HTTP/HTTPS download links are allowed.';
  }
  return null;
}

export function validateAdminMovieForm(form: Pick<
  MovieFormPayload,
  'title' | 'releaseYear' | 'languageLabel' | 'imdbRating' | 'mp4Url' | 'hlsUrl'
> & { downloadUrl?: string; downloadUrl2?: string; downloadUrl3?: string }): string | null {
  if (!form.title.trim()) {
    return 'Movie Title is required.';
  }
  if (!Number.isFinite(form.releaseYear) || form.releaseYear < 1900 || form.releaseYear > 2100) {
    return 'Release Year must be between 1900 and 2100.';
  }
  if (!form.languageLabel.trim()) {
    return 'Language is required.';
  }
  if (form.imdbRating.trim() !== '') {
    const num = Number(form.imdbRating);
    if (!Number.isFinite(num) || num < 0 || num > 10) {
      return 'IMDb Rating must be between 0.0 and 10.0.';
    }
  }
  if (form.mp4Url.trim()) {
    const resolved = resolvePlaybackSource(form.mp4Url);
    if (resolved.mode === 'invalid') {
      return 'Enter a valid https:// playback/embed URL or local /videos/*.mp4 path.';
    }
  }
  if (form.hlsUrl.trim()) {
    const resolved = resolvePlaybackSource(form.hlsUrl);
    if (resolved.mode === 'invalid') {
      return 'Enter a valid https:// HLS (.m3u8) or embed URL.';
    }
  }
  for (const dl of [form.downloadUrl, form.downloadUrl2, form.downloadUrl3]) {
    if (dl && dl.trim()) {
      const dlErr = validateDownloadUrlFormat(dl);
      if (dlErr) return dlErr;
    }
  }
  return null;
}

export function validateVideoSourceUrlFormat(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return 'Stream URL is required.';
  }
  if (trimmed.startsWith('/videos/')) {
    if (trimmed.includes('..')) {
      return 'Invalid local video path.';
    }
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return 'Enter a valid https:// direct MP4/M3U8 URL or local /videos/*.mp4 stream path.';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'Only HTTP/HTTPS stream URLs are allowed.';
  }
  if (CLOUD_SHARE_PAGE_HOSTS.has(parsed.hostname.toLowerCase())) {
    return `Cloud share page (${parsed.hostname}) is not a direct playable MP4 or HLS stream URL.`;
  }
  return null;
}

export interface RolePermissions {
  canManageMovies: boolean;
  canManageTaxonomy: boolean;
  canManageVideos: boolean;
  canModerateUsersAndComments: boolean;
  canManageAdminsAndSettings: boolean;
}

export function computeRolePermissions(role: AdminRole): RolePermissions {
  switch (role) {
    case 'super_admin':
      return {
        canManageMovies: true,
        canManageTaxonomy: true,
        canManageVideos: true,
        canModerateUsersAndComments: true,
        canManageAdminsAndSettings: true,
      };
    case 'content_manager':
      return {
        canManageMovies: true,
        canManageTaxonomy: true,
        canManageVideos: true,
        canModerateUsersAndComments: false,
        canManageAdminsAndSettings: false,
      };
    case 'moderator':
      return {
        canManageMovies: false,
        canManageTaxonomy: false,
        canManageVideos: false,
        canModerateUsersAndComments: true,
        canManageAdminsAndSettings: false,
      };
  }
}

export function formatWatchHours(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return '0h';
  if (totalMinutes < 60) return `${Math.round(totalMinutes)}m`;
  const hours = totalMinutes / 60;
  return hours >= 100
    ? `${Math.round(hours).toLocaleString()}h`
    : `${hours.toFixed(1)}h`;
}

export function sanitizeSafeImageSrc(rawUrl: string, fallback = ''): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export type PlaybackMode = 'mp4' | 'hls' | 'iframe' | 'invalid';

export interface ResolvedPlaybackSource {
  mode: PlaybackMode;
  src: string;
  externalUrl: string;
  youtubeVideoId?: string;
}

export function extractYouTubeVideoId(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '';
  }
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();
  if (
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtube-nocookie.com' ||
    host === 'www.youtube-nocookie.com' ||
    host === 'youtu.be'
  ) {
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
    } else if (pathname.startsWith('/embed/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    } else if (pathname.startsWith('/shorts/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    } else if (pathname.startsWith('/live/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    } else {
      videoId = parsed.searchParams.get('v') || '';
    }
    if (/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return videoId;
    }
  }
  return '';
}

export function resolvePlaybackSource(rawUrl: string): ResolvedPlaybackSource {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { mode: 'invalid', src: '', externalUrl: '' };
  }

  if (trimmed.startsWith('/')) {
    if (trimmed.includes('..')) {
      return { mode: 'invalid', src: '', externalUrl: '' };
    }
    const cleanPath = trimmed.split('?')[0].toLowerCase();
    return {
      mode: cleanPath.endsWith('.m3u8') ? 'hls' : 'mp4',
      src: trimmed,
      externalUrl: trimmed,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { mode: 'invalid', src: '', externalUrl: '' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { mode: 'invalid', src: '', externalUrl: '' };
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();

  // Direct HLS manifests
  if (pathname.endsWith('.m3u8') || trimmed.toLowerCase().includes('.m3u8')) {
    return { mode: 'hls', src: trimmed, externalUrl: trimmed };
  }

  // Direct HTML5 video files
  if (/\.(mp4|m4v|webm|mov|ogg|ogv)$/i.test(pathname)) {
    return { mode: 'mp4', src: trimmed, externalUrl: trimmed };
  }

  // YouTube watch / short / live / embed links
  const ytVideoId = extractYouTubeVideoId(trimmed);
  if (ytVideoId) {
    return {
      mode: 'iframe',
      src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytVideoId)}?autoplay=1&rel=0&iv_load_policy=3&cc_load_policy=0&playsinline=1`,
      externalUrl: trimmed,
      youtubeVideoId: ytVideoId,
    };
  }

  // Vimeo links
  if (host === 'vimeo.com' || host === 'www.vimeo.com' || host === 'player.vimeo.com') {
    const match = parsed.pathname.match(/\/(?:video\/)?(\d+)/);
    if (match?.[1]) {
      return {
        mode: 'iframe',
        src: `https://player.vimeo.com/video/${match[1]}?autoplay=1`,
        externalUrl: trimmed,
      };
    }
  }

  // Google Drive file preview
  if (host === 'drive.google.com') {
    const match = parsed.pathname.match(/\/file\/d\/([^/]+)/);
    if (match?.[1]) {
      return {
        mode: 'iframe',
        src: `https://drive.google.com/file/d/${match[1]}/preview`,
        externalUrl: trimmed,
      };
    }
  }

  // Watch / embed / player webpages (e.g. moviesbazar.video/watch/..., /embed/..., ?play=true)
  if (
    pathname.includes('/watch') ||
    pathname.includes('/embed') ||
    pathname.includes('/player') ||
    pathname.endsWith('.html') ||
    pathname.endsWith('.php') ||
    parsed.searchParams.has('play') ||
    !pathname.includes('.')
  ) {
    return {
      mode: 'iframe',
      src: trimmed,
      externalUrl: trimmed,
    };
  }

  return {
    mode: 'mp4',
    src: trimmed,
    externalUrl: trimmed,
  };
}

export const DEFAULT_OWNER_ADMIN_EMAIL = 'aronoroy50255@gmail.com';

export function isAuthorizedOwnerEmail(
  candidateEmail: string | null | undefined,
  ownerEmail: string = DEFAULT_OWNER_ADMIN_EMAIL
): boolean {
  if (!candidateEmail || !ownerEmail) return false;
  return candidateEmail.trim().toLowerCase() === ownerEmail.trim().toLowerCase();
}

export type MovieLinkFilterValue =
  | ''
  | 'has-stream'
  | 'has-download'
  | 'has-both'
  | 'has-any'
  | 'no-links';

export interface MovieVideoLinkLike {
  mp4_url?: string | null;
  hls_url?: string | null;
  download_url?: string | null;
  quality?: string | null;
  mp4Url?: string | null;
  hlsUrl?: string | null;
  downloadUrl?: string | null;
}

export interface MovieLinkSummary {
  hasStream: boolean;
  hasDownload: boolean;
  streamCount: number;
  downloadCount: number;
  downloadQualities: string[];
  mode: 'both' | 'stream' | 'download' | 'none';
}

export function summarizeMovieLinks(
  videos: MovieVideoLinkLike[] | null | undefined
): MovieLinkSummary {
  let streamCount = 0;
  let downloadCount = 0;
  const qualitySet = new Set<string>();

  if (Array.isArray(videos)) {
    for (const v of videos) {
      if (!v) continue;
      const mp4 = String(v.mp4_url ?? v.mp4Url ?? '').trim();
      const hls = String(v.hls_url ?? v.hlsUrl ?? '').trim();
      const dl = String(v.download_url ?? v.downloadUrl ?? '').trim();
      if (mp4 || hls) streamCount += 1;
      if (dl) {
        downloadCount += 1;
        const q = String(v.quality || '').trim();
        if (q) qualitySet.add(q);
      }
    }
  }

  const hasStream = streamCount > 0;
  const hasDownload = downloadCount > 0;
  const mode: MovieLinkSummary['mode'] =
    hasStream && hasDownload
      ? 'both'
      : hasStream
      ? 'stream'
      : hasDownload
      ? 'download'
      : 'none';

  return {
    hasStream,
    hasDownload,
    streamCount,
    downloadCount,
    downloadQualities: Array.from(qualitySet),
    mode,
  };
}

export function matchesMovieLinkFilter(
  videos: MovieVideoLinkLike[] | null | undefined,
  filter: string | null | undefined
): boolean {
  const f = String(filter || '').trim().toLowerCase();
  if (!f) return true;
  const summary = summarizeMovieLinks(videos);
  switch (f) {
    case 'has-stream':
      return summary.hasStream;
    case 'has-download':
      return summary.hasDownload;
    case 'has-both':
      return summary.hasStream && summary.hasDownload;
    case 'has-any':
      return summary.hasStream || summary.hasDownload;
    case 'no-links':
      return !summary.hasStream && !summary.hasDownload;
    default:
      return true;
  }
}

export interface SectionRuleLike {
  id: string;
  ruleType: string;
  ruleValue?: string;
  movieIds?: string[];
}

export interface MovieSectionMatchInput {
  id: string;
  sections: string[];
  categories: string[];
  genres: string[];
  hasStream: boolean;
}

export function matchesHomepageSection(
  movie: MovieSectionMatchInput,
  section: SectionRuleLike
): boolean {
  const ruleVal = (section.ruleValue || '').trim().toLowerCase();
  switch (section.ruleType) {
    case 'all-recent':
      return true;
    case 'download-only':
      return !movie.hasStream;
    case 'category':
      return (
        movie.sections.includes(section.id) ||
        (Boolean(ruleVal) &&
          (movie.categories.some((c) => c.toLowerCase() === ruleVal) ||
            movie.genres.some((g) => g.toLowerCase() === ruleVal)))
      );
    case 'genre':
      return (
        movie.sections.includes(section.id) ||
        (Boolean(ruleVal) && movie.genres.some((g) => g.toLowerCase() === ruleVal))
      );
    case 'manual': {
      const manualIds = Array.isArray(section.movieIds) ? section.movieIds : [];
      return manualIds.includes(movie.id) || movie.sections.includes(section.id);
    }
    case 'section':
    default: {
      const target = section.ruleValue || section.id;
      return movie.sections.includes(target);
    }
  }
}

export function normalizeMovieMatchTitle(title: string | null | undefined): string {
  return String(title || '')
    .toLowerCase()
    .replace(/[:\-_.,'"!&()[\]/\\|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface MovieIdentityLike {
  id: string;
  title: string;
  originalTitle?: string | null;
  releaseYear: number;
}

export function findMatchingDuplicateMovieIds(
  target: MovieIdentityLike,
  candidates: MovieIdentityLike[]
): string[] {
  const targetYear = Math.round(Number(target.releaseYear) || 0);
  const targetKeys = new Set<string>();
  const normTitle = normalizeMovieMatchTitle(target.title);
  const normOrig = normalizeMovieMatchTitle(target.originalTitle);
  if (normTitle) targetKeys.add(normTitle);
  if (normOrig) targetKeys.add(normOrig);
  if (targetKeys.size === 0 || targetYear < 1900 || targetYear > 2100) return [];

  const matched = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || candidate.id === target.id) continue;
    const candYear = Math.round(Number(candidate.releaseYear) || 0);
    if (candYear !== targetYear) continue;
    const candTitle = normalizeMovieMatchTitle(candidate.title);
    const candOrig = normalizeMovieMatchTitle(candidate.originalTitle);
    if ((candTitle && targetKeys.has(candTitle)) || (candOrig && targetKeys.has(candOrig))) {
      matched.add(candidate.id);
    }
  }
  return Array.from(matched);
}
