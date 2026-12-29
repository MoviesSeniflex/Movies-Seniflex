import type { Actor, HomepageSectionConfig, Movie, QualityBadge } from '../types/movie.ts';

export const LEGACY_DEMO_MOVIE_IDS = new Set<string>([
  'mov-drishyam-3',
  'mov-jailer-2',
  'mov-itllu-arjuna',
  'mov-how-to-rob-a-bank',
  'mov-pushpa-special',
  'mov-king-srk',
  'mov-alpha-spy',
  'mov-eetha',
  'mov-border-2',
]);

export function isLegacyDemoMovie(
  id: string,
  posterUrl?: string
): boolean {
  const cleanId = String(id || '').trim();
  if (!LEGACY_DEMO_MOVIE_IDS.has(cleanId)) return false;
  const poster = String(posterUrl || '').trim();
  return !poster || poster.startsWith('/src/assets/images/poster_');
}

export const REMOVED_LEGACY_SECTION_IDS = new Set<string>([
  'music-all-band',
]);

export function isRemovedLegacySection(id: string): boolean {
  return REMOVED_LEGACY_SECTION_IDS.has(String(id || '').trim().toLowerCase());
}

export const HOMEPAGE_SECTIONS_BEFORE_ACTORS_LIMIT = 5;

export function partitionHomepageSections<T>(
  sections: T[],
  limitBeforeActors: number = HOMEPAGE_SECTIONS_BEFORE_ACTORS_LIMIT
): { beforeActors: T[]; afterActors: T[] } {
  const safeLimit = Math.max(0, Math.floor(limitBeforeActors));
  return {
    beforeActors: sections.slice(0, safeLimit),
    afterActors: sections.slice(safeLimit),
  };
}

export function filterMovies(
  movies: Movie[],
  searchQuery: string,
  activeCategory: string | null
): Movie[] {
  const q = searchQuery.trim().toLowerCase();

  return movies.filter((movie) => {
    if (activeCategory) {
      const catLower = activeCategory.toLowerCase();
      const matchesCategory =
        movie.categories.some((c) => c.toLowerCase() === catLower) ||
        movie.genres.some((g) => g.toLowerCase() === catLower);
      if (!matchesCategory) {
        return false;
      }
    }

    if (q) {
      const haystack = [
        movie.title,
        movie.languageLabel,
        String(movie.year),
        movie.quality,
        ...movie.cast,
        ...movie.genres,
        ...movie.categories,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }

    return true;
  });
}

export function compareMoviesByNewest(
  a: Pick<Movie, 'addedAt' | 'createdAt'>,
  b: Pick<Movie, 'addedAt' | 'createdAt'>
): number {
  if (b.addedAt !== a.addedAt) return b.addedAt - a.addedAt;
  const aCreated = a.createdAt || '';
  const bCreated = b.createdAt || '';
  if (aCreated !== bCreated) return bCreated.localeCompare(aCreated);
  return 0;
}

export function getMoviesForSection(movies: Movie[], sectionId: string): Movie[] {
  return movies
    .filter((m) => m.sections.includes(sectionId))
    .sort(compareMoviesByNewest);
}

export function hasPlayableStreamUrl(movie: Pick<Movie, 'servers'>): boolean {
  if (!movie?.servers) return false;
  return Boolean(
    (movie.servers.server1 || '').trim() ||
      (movie.servers.server2 || '').trim() ||
      (movie.servers.server3 || '').trim()
  );
}

export function applyPinnedMoviesFirst(
  matched: Movie[],
  allMovies: Movie[],
  pinnedIds?: string[]
): Movie[] {
  if (!Array.isArray(pinnedIds) || pinnedIds.length === 0) {
    return matched;
  }
  const byId = new Map(allMovies.map((m) => [m.id, m]));
  const seen = new Set<string>();
  const pinned: Movie[] = [];

  for (const rawId of pinnedIds) {
    const id = String(rawId || '').trim();
    if (!id || seen.has(id)) continue;
    const movie = byId.get(id);
    if (movie) {
      pinned.push(movie);
      seen.add(id);
    }
  }

  if (pinned.length === 0) {
    return matched;
  }

  const rest = matched.filter((m) => !seen.has(m.id));
  return [...pinned, ...rest];
}

export function getMoviesForSectionConfig(
  movies: Movie[],
  config: HomepageSectionConfig
): Movie[] {
  const ruleVal = (config.ruleValue || '').trim().toLowerCase();
  let matched: Movie[];

  switch (config.ruleType) {
    case 'all-recent':
      matched = [...movies].sort(compareMoviesByNewest);
      break;
    case 'download-only':
      matched = movies
        .filter((m) => !hasPlayableStreamUrl(m))
        .sort(compareMoviesByNewest);
      break;
    case 'category':
      matched = movies
        .filter(
          (m) =>
            m.sections.includes(config.id) ||
            (Boolean(ruleVal) &&
              (m.categories.some((c) => c.toLowerCase() === ruleVal) ||
                m.genres.some((g) => g.toLowerCase() === ruleVal)))
        )
        .sort(compareMoviesByNewest);
      break;
    case 'genre':
      matched = movies
        .filter(
          (m) =>
            m.sections.includes(config.id) ||
            (Boolean(ruleVal) && m.genres.some((g) => g.toLowerCase() === ruleVal))
        )
        .sort(compareMoviesByNewest);
      break;
    case 'manual': {
      matched = movies
        .filter((m) => m.sections.includes(config.id))
        .sort(compareMoviesByNewest);
      break;
    }
    case 'section':
    default:
      matched = getMoviesForSection(movies, config.ruleValue || config.id);
      break;
  }

  return applyPinnedMoviesFirst(matched, movies, config.movieIds);
}

export function getMoviesByActor(movies: Movie[], actorName: string): Movie[] {
  const target = actorName.trim().toLowerCase();
  return movies.filter((m) =>
    m.cast.some((c) => c.trim().toLowerCase() === target)
  );
}

export function getRecommendedMovies(movies: Movie[], currentMovie: Movie, limit = 10): Movie[] {
  const scored = movies
    .filter((m) => m.id !== currentMovie.id)
    .map((m) => {
      let score = 0;
      for (const g of m.genres) {
        if (currentMovie.genres.includes(g)) score += 3;
      }
      for (const s of m.sections) {
        if (currentMovie.sections.includes(s)) score += 2;
      }
      for (const c of m.cast) {
        if (currentMovie.cast.includes(c)) score += 4;
      }
      return { movie: m, score };
    })
    .sort((a, b) => b.score - a.score || b.movie.addedAt - a.movie.addedAt);

  return scored.slice(0, limit).map((item) => item.movie);
}

export function toggleWatchLaterId(watchLaterIds: string[], movieId: string): string[] {
  if (watchLaterIds.includes(movieId)) {
    return watchLaterIds.filter((id) => id !== movieId);
  }
  return [movieId, ...watchLaterIds];
}

export function pruneWatchLaterIds(
  watchLaterIds: string[],
  liveMovies: Array<Pick<Movie, 'id'>>
): string[] {
  const liveIds = new Set(liveMovies.map((m) => m.id));
  return watchLaterIds.filter((id) => liveIds.has(id));
}

export function validateMovieInput(input: {
  title: string;
  year: number;
  quality: QualityBadge;
  languageLabel: string;
}): string | null {
  if (!input.title.trim()) {
    return 'Movie title is required.';
  }
  if (!Number.isFinite(input.year) || input.year < 1900 || input.year > 2100) {
    return 'Release year must be between 1900 and 2100.';
  }
  if (!input.languageLabel.trim()) {
    return 'Language label is required.';
  }
  return null;
}

export function validateActorInput(input: { name: string }): string | null {
  if (!input.name.trim()) {
    return 'Actor name is required.';
  }
  return null;
}

export function getActorsByIndustry(
  actors: Actor[],
  industry: 'bollywood' | 'south'
): Actor[] {
  return actors.filter((a) => a.industry === industry);
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function getCleanMovieTitle(title: string): string {
  const cleaned = title.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return cleaned || title;
}

export function getMovieReleaseDate(
  movie: Pick<Movie, 'addedAt' | 'year' | 'releasedDate'>
): string {
  if (movie.releasedDate && movie.releasedDate.trim()) {
    return movie.releasedDate.trim();
  }
  const raw = String(movie.addedAt || '');
  if (/^\d{8}$/.test(raw)) {
    const year = raw.slice(0, 4);
    const monthIdx = Math.min(11, Math.max(0, Number(raw.slice(4, 6)) - 1));
    const day = Number(raw.slice(6, 8));
    return `${day} ${MONTH_NAMES[monthIdx]} ${year}`;
  }
  return `15 Jan ${movie.year}`;
}

export function getMovieRating(
  movie: Pick<Movie, 'id' | 'quality' | 'rating'>
): string {
  if (typeof movie.rating === 'number' && Number.isFinite(movie.rating)) {
    return movie.rating.toFixed(1);
  }
  if (movie.id === 'mov-john-doe') return '8.9';
  let hash = 0;
  for (let i = 0; i < movie.id.length; i += 1) {
    hash = (hash * 31 + movie.id.charCodeAt(i)) % 1000;
  }
  const base = movie.quality === 'HD' ? 8.1 : 7.4;
  const offset = (hash % 10) / 10;
  return Math.min(9.4, base + offset).toFixed(1);
}

export function getMovieBreadcrumbRegion(
  movie: Pick<Movie, 'sections' | 'categories'>
): { label: string; categoryFilter: string } {
  if (
    movie.sections.includes('south-regional') ||
    movie.categories.includes('South')
  ) {
    return { label: 'south', categoryFilter: 'South' };
  }
  if (
    movie.sections.includes('bollywood') ||
    movie.categories.includes('Bollywood')
  ) {
    return { label: 'bollywood', categoryFilter: 'Bollywood' };
  }
  if (
    movie.sections.includes('hollywood') ||
    movie.categories.includes('Hollywood')
  ) {
    return { label: 'hollywood', categoryFilter: 'Hollywood' };
  }
  if (movie.categories.includes('Series')) {
    return { label: 'series', categoryFilter: 'Series' };
  }
  return { label: 'trending', categoryFilter: 'Trending' };
}

export type RestorableVideoQuality = '360p' | '480p' | '720p' | '1080p';

export function normalizeCloudVideoQuality(
  raw: unknown,
  fallback: RestorableVideoQuality = '1080p'
): RestorableVideoQuality {
  const value = String(raw || '').trim().toLowerCase();
  if (value === '360p' || value === '480p' || value === '720p' || value === '1080p') {
    return value;
  }
  return fallback;
}

export function normalizeCloudRuleType(raw: unknown): HomepageSectionConfig['ruleType'] {
  const value = String(raw || 'section').trim();
  if (
    value === 'section' ||
    value === 'category' ||
    value === 'genre' ||
    value === 'manual' ||
    value === 'all-recent' ||
    value === 'download-only'
  ) {
    return value;
  }
  return 'section';
}

export interface RestoredMovieVideoRow {
  id: string;
  sourceName: string;
  mp4Url: string;
  hlsUrl: string;
  quality: RestorableVideoQuality;
  downloadUrl: string;
  isPrimary: 0 | 1;
}

export function buildRestoredMovieVideoRows(input: {
  movieId: string;
  server1?: string;
  server2?: string;
  server3?: string;
  downloadLinks?: Array<{
    videoId?: string;
    label?: string;
    quality?: string;
    url?: string;
  }>;
}): RestoredMovieVideoRow[] {
  const movieId = String(input.movieId || '').trim();
  const safeMovieId = movieId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'movie';
  const downloads = Array.isArray(input.downloadLinks)
    ? input.downloadLinks
        .map((d) => ({
          videoId: String(d?.videoId || '').trim(),
          label: String(d?.label || '').trim(),
          quality: String(d?.quality || '').trim(),
          url: String(d?.url || '').trim(),
        }))
        .filter((d) => d.url.length > 0)
    : [];

  const streams = [
    { url: String(input.server1 || '').trim(), slot: 1, defaultName: 'Server 1 (Primary)', fallbackQ: '1080p' as RestorableVideoQuality },
    { url: String(input.server2 || '').trim(), slot: 2, defaultName: 'Server 2 (Backup)', fallbackQ: '720p' as RestorableVideoQuality },
    { url: String(input.server3 || '').trim(), slot: 3, defaultName: 'Server 3 (Mirror)', fallbackQ: '480p' as RestorableVideoQuality },
  ];

  const rows: RestoredMovieVideoRow[] = [];
  const usedDownloads = new Set<number>();
  const usedIds = new Set<string>();

  const claimId = (preferred: string, fallback: string): string => {
    const base = (preferred && /^[a-zA-Z0-9_-]{2,120}$/.test(preferred) ? preferred : fallback).slice(0, 120);
    if (!usedIds.has(base)) {
      usedIds.add(base);
      return base;
    }
    let counter = 2;
    while (usedIds.has(`${base}-${counter}`)) counter += 1;
    const unique = `${base}-${counter}`.slice(0, 120);
    usedIds.add(unique);
    return unique;
  };

  for (const stream of streams) {
    if (!stream.url) continue;
    let matchedIdx = -1;
    if (stream.slot === 1) {
      matchedIdx = downloads.findIndex((d, i) => !usedDownloads.has(i) && (i === 0 || /server 1|primary/i.test(d.label)));
    } else {
      const needle = new RegExp(`server ${stream.slot}`, 'i');
      matchedIdx = downloads.findIndex((d, i) => !usedDownloads.has(i) && needle.test(d.label));
    }
    const matched = matchedIdx >= 0 ? downloads[matchedIdx] : undefined;
    if (matchedIdx >= 0) usedDownloads.add(matchedIdx);

    const isHls = /\.m3u8(\?|$)/i.test(stream.url);
    rows.push({
      id: claimId(matched?.videoId || '', `vid-${safeMovieId}-s${stream.slot}`),
      sourceName: matched?.label || stream.defaultName,
      mp4Url: isHls ? '' : stream.url,
      hlsUrl: isHls ? stream.url : '',
      quality: normalizeCloudVideoQuality(matched?.quality, stream.fallbackQ),
      downloadUrl: matched?.url || '',
      isPrimary: rows.length === 0 ? 1 : 0,
    });
  }

  downloads.forEach((dl, idx) => {
    if (usedDownloads.has(idx)) return;
    rows.push({
      id: claimId(dl.videoId, `vid-${safeMovieId}-dl${idx + 1}`),
      sourceName: dl.label || `Download Mirror ${idx + 1}`,
      mp4Url: '',
      hlsUrl: '',
      quality: normalizeCloudVideoQuality(dl.quality, idx === 0 ? '1080p' : idx === 1 ? '720p' : '480p'),
      downloadUrl: dl.url,
      isPrimary: rows.length === 0 ? 1 : 0,
    });
  });

  return rows;
}

export function normalizePortableUploadUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/api\/uploads\/(img-[a-f0-9]{12})$/i);
  if (!match) return trimmed;
  if (
    trimmed.startsWith('/api/uploads/') ||
    /https?:\/\/ais-(?:dev|pre)-[^/]+\/api\/uploads\//i.test(trimmed)
  ) {
    return `/api/uploads/${match[1].toLowerCase()}`;
  }
  return trimmed;
}

export function resolveDownloadTargetUrl(rawUrl: string): {
  href: string;
  isExternal: boolean;
  isLocalVideo: boolean;
  hostLabel: string;
} {
  const clean = String(rawUrl || '').trim();
  const isExternal = /^https?:\/\//i.test(clean);
  const isLocalVideo = clean.startsWith('/videos/');
  let hostLabel = '';
  if (isExternal) {
    try {
      hostLabel = new URL(clean).hostname.replace(/^www\./i, '');
    } catch {
      hostLabel = '';
    }
  }
  return {
    href: clean,
    isExternal,
    isLocalVideo,
    hostLabel,
  };
}



