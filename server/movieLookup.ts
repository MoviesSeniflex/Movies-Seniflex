import { GoogleGenAI } from '@google/genai';
import {
  cleanMovieTitleForLookup,
  looksLikeMovieId,
  normalizeImdbRating,
} from '../src/utils/csvMovieImport.ts';

export interface MovieLookupInput {
  id: string;
  title: string;
  year: number;
}

export interface MovieLookupSource {
  url: string;
  title?: string;
}

export interface MovieLookupResult {
  id: string;
  found: boolean;
  matchedTitle: string;
  releasedDate: string;
  duration: string;
  imdbRating: string;
  director: string;
  country: string;
  cast: string;
  genres: string[];
  description: string;
  languageLabel: string;
  posterUrl?: string;
  sources: MovieLookupSource[];
}

interface ParsedFallbackMeta {
  releasedDate: string;
  duration: string;
  imdbRating: string;
  director: string;
  country: string;
  cast: string[];
  genres: string[];
  languageLabel: string;
  description: string;
  posterUrl: string;
}

interface SitemapEntry {
  url: string;
  slug: string;
  type: 'movie' | 'series';
  imdbIdNum: string;
}

const MOVIESBAZAR_ORIGIN = 'https://www.moviesbazar.video';
const CINEMETA_ORIGIN = 'https://v3-cinemeta.strem.io';
const SITEMAP_CACHE_TTL_MS = 15 * 60_000;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

let cachedClient: GoogleGenAI | null = null;
let cachedSitemap: {
  fetchedAt: number;
  entries: SitemapEntry[];
  bySlug: Map<string, SitemapEntry[]>;
} | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check your key in Settings > Secrets.'
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

const KNOWN_GENRES = new Set([
  'Action',
  'Adventure',
  'Animation',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Music',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Thriller',
  'War',
]);

const BATCH_RESPONSE_SCHEMA = {
  type: 'object' as const,
  properties: {
    items: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        properties: {
          id: { type: 'string' as const },
          found: { type: 'boolean' as const },
          matchedTitle: { type: 'string' as const },
          releasedDate: { type: 'string' as const },
          duration: { type: 'string' as const },
          imdbRating: { type: 'string' as const },
          director: { type: 'string' as const },
          country: { type: 'string' as const },
          cast: { type: 'array' as const, items: { type: 'string' as const } },
          genres: { type: 'array' as const, items: { type: 'string' as const } },
          description: { type: 'string' as const },
          languageLabel: { type: 'string' as const },
        },
        required: [
          'id',
          'found',
          'matchedTitle',
          'releasedDate',
          'duration',
          'imdbRating',
          'director',
          'country',
          'cast',
          'genres',
          'description',
          'languageLabel',
        ],
      },
    },
  },
  required: ['items'],
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDurationMinutes(totalMins: number): string {
  if (!Number.isFinite(totalMins) || totalMins <= 0 || totalMins > 1200) return '';
  const rounded = Math.round(totalMins);
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins}m`;
}

function parseDurationString(raw: unknown): string {
  const text = String(raw || '').trim();
  if (!text) return '';
  const minOnly = text.match(/(\d{2,3})\s*(?:minutes?|mins?)/i);
  if (minOnly) return formatDurationMinutes(Number(minOnly[1]));
  const hrMin = text.match(/(\d)\s*h(?:ours?|rs?)?\s*(\d{1,2})?\s*m?/i);
  if (hrMin) {
    const hrs = Number(hrMin[1]);
    const mins = Number(hrMin[2] || 0);
    return formatDurationMinutes(hrs * 60 + mins);
  }
  return '';
}

function formatDateLabel(rawDate: unknown): string {
  const text = String(rawDate || '').trim();
  if (!text) return '';
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return text.slice(0, 40);
  return `${parsed.getUTCDate()} ${MONTHS[parsed.getUTCMonth()]} ${parsed.getUTCFullYear()}`;
}

function slugifyLookupTitle(title: string): string {
  return String(title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function isSeriesTitle(rawTitle: string): boolean {
  return /\b(?:s\d{1,2}|season\s*\d{1,2}|ep\s*\d+|web\s*series|series)\b/i.test(rawTitle);
}

function normalizeToken(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function bigrams(str: string): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < str.length - 1; i += 1) {
    const bg = str.slice(i, i + 2);
    map.set(bg, (map.get(bg) || 0) + 1);
  }
  return map;
}

function diceSimilarity(a: string, b: string): number {
  const s1 = normalizeToken(a);
  const s2 = normalizeToken(b);
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;
  const bg1 = bigrams(s1);
  const bg2 = bigrams(s2);
  let overlap = 0;
  for (const [k, v] of bg1) {
    const v2 = bg2.get(k);
    if (v2) overlap += Math.min(v, v2);
  }
  return (2 * overlap) / (s1.length - 1 + (s2.length - 1));
}

function normalizeSafePosterUrl(raw: unknown): string {
  const url = String(raw || '').trim();
  if (!url) return '';
  if (
    /^https:\/\/(?:image\.tmdb\.org|m\.media-amazon\.com|res\.cloudinary\.com|images\.metahub\.space)\//i.test(
      url
    )
  ) {
    return url;
  }
  return '';
}

const ALLOWED_FETCH_HOSTS = new Set([
  'www.moviesbazar.video',
  'v3-cinemeta.strem.io',
  'cinemeta-live.strem.io',
  'en.wikipedia.org',
  'itunes.apple.com',
]);

async function fetchTextWithTimeout(
  url: string,
  timeoutMs = 4500,
  userAgent = 'MoviesSeniflexAdmin/1.0',
  maxBytes = 2_500_000,
  redirectsLeft = 2
): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_FETCH_HOSTS.has(parsed.hostname.toLowerCase())) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'manual',
      headers: {
        'User-Agent': userAgent,
        Accept: 'text/html,application/xml,application/json,*/*',
      },
    });
    if (
      (resp.status === 301 ||
        resp.status === 302 ||
        resp.status === 303 ||
        resp.status === 307 ||
        resp.status === 308) &&
      redirectsLeft > 0
    ) {
      const loc = resp.headers.get('location');
      if (!loc) return null;
      const nextUrl = new URL(loc, parsed).toString();
      clearTimeout(timer);
      return fetchTextWithTimeout(nextUrl, timeoutMs, userAgent, maxBytes, redirectsLeft - 1);
    }
    if (!resp.ok) return null;
    const text = await resp.text();
    return text.length > maxBytes ? text.slice(0, maxBytes) : text;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4000): Promise<unknown> {
  const text = await fetchTextWithTimeout(url, timeoutMs, 'MoviesSeniflexAdmin/1.0', 900_000);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function loadMoviesBazarSitemap(): Promise<{
  entries: SitemapEntry[];
  bySlug: Map<string, SitemapEntry[]>;
}> {
  if (cachedSitemap && Date.now() - cachedSitemap.fetchedAt < SITEMAP_CACHE_TTL_MS) {
    return cachedSitemap;
  }

  const xml = await fetchTextWithTimeout(
    `${MOVIESBAZAR_ORIGIN}/sitemap.xml`,
    6000,
    BROWSER_UA,
    3_500_000
  );
  const entries: SitemapEntry[] = [];
  const bySlug = new Map<string, SitemapEntry[]>();

  if (xml) {
    const locRegex =
      /<loc>(https:\/\/www\.moviesbazar\.video\/watch\/(movie|series)\/([a-z0-9-]+)\/(\d+))<\/loc>/gi;
    let m: RegExpExecArray | null;
    while ((m = locRegex.exec(xml)) !== null) {
      const entry: SitemapEntry = {
        url: m[1],
        type: m[2].toLowerCase() === 'series' ? 'series' : 'movie',
        slug: m[3].toLowerCase(),
        imdbIdNum: m[4],
      };
      entries.push(entry);
      const list = bySlug.get(entry.slug);
      if (list) list.push(entry);
      else bySlug.set(entry.slug, [entry]);
    }
  }

  if (entries.length > 0) {
    cachedSitemap = { fetchedAt: Date.now(), entries, bySlug };
  }
  return { entries, bySlug };
}

function findMoviesBazarMatch(
  cleanTitle: string,
  preferSeries: boolean,
  index: { entries: SitemapEntry[]; bySlug: Map<string, SitemapEntry[]> }
): SitemapEntry | null {
  const slug = slugifyLookupTitle(cleanTitle);
  if (!slug || index.entries.length === 0) return null;

  const pickType = (list: SitemapEntry[]) =>
    list.find((e) => (preferSeries ? e.type === 'series' : e.type === 'movie')) || list[0];

  const exact = index.bySlug.get(slug);
  if (exact && exact.length > 0) return pickType(exact);

  const withoutThe = slug.replace(/^the-/, '');
  const withThe = slug.startsWith('the-') ? slug : `the-${slug}`;
  for (const variant of [withoutThe, withThe]) {
    const hit = index.bySlug.get(variant);
    if (hit && hit.length > 0) return pickType(hit);
  }

  // Fuzzy Dice similarity handles spelling variants like "avenger doomsday" -> "avengers-doomsday"
  // and "ramayan part 1" -> "ramayana-part-1"
  if (slug.length >= 5) {
    let best: SitemapEntry | null = null;
    let bestScore = 0;
    for (const entry of index.entries) {
      if (Math.abs(entry.slug.length - slug.length) > 8) continue;
      const score = diceSimilarity(slug, entry.slug);
      const bonus = preferSeries
        ? entry.type === 'series' ? 0.02 : 0
        : entry.type === 'movie' ? 0.02 : 0;
      const total = score + bonus;
      if (score >= 0.84 && total > bestScore) {
        bestScore = total;
        best = entry;
      }
    }
    if (best) return best;
  }

  return null;
}

function extractBalancedJsonObject(source: string, marker: string): Record<string, unknown> | null {
  const startMarker = source.indexOf(marker);
  if (startMarker < 0) return null;
  const braceStart = source.indexOf('{', startMarker + marker.length - 1);
  if (braceStart < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = braceStart; i < source.length && i < braceStart + 25_000; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(source.slice(braceStart, i + 1));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
          }
        } catch {
          return null;
        }
        return null;
      }
    }
  }
  return null;
}

interface MoviesBazarResult {
  note: string;
  source?: MovieLookupSource;
  imdbId: string;
  type: 'movie' | 'series';
  meta: Partial<ParsedFallbackMeta>;
}

async function fetchMoviesBazarMetadata(
  cleanTitle: string,
  year: number,
  preferSeries: boolean
): Promise<MoviesBazarResult | null> {
  const sitemap = await loadMoviesBazarSitemap();
  const match = findMoviesBazarMatch(cleanTitle, preferSeries, sitemap);
  if (!match) return null;

  // Hardcoded origin validation to prevent SSRF
  if (!match.url.startsWith(`${MOVIESBAZAR_ORIGIN}/watch/`)) return null;

  const html = await fetchTextWithTimeout(match.url, 4000, BROWSER_UA, 1_500_000);
  if (!html) return null;

  const unescaped = html.replace(/\\"/g, '"');
  // Intentionally extract only factual metadata (never copy watchLink/playList stream URLs)
  const details = extractBalancedJsonObject(unescaped, '"movieDetails":{');
  if (!details) return null;

  const foundYear = Number(details.releaseYear || 0);
  if (foundYear && Math.abs(foundYear - year) > 2) return null;

  const imdbIdRaw = String(details.imdbId || `tt${match.imdbIdNum}`).trim();
  const imdbId = /^tt\d{6,10}$/i.test(imdbIdRaw) ? imdbIdRaw.toLowerCase() : '';
  const type: 'movie' | 'series' =
    String(details.type || match.type).toLowerCase() === 'series' ? 'series' : 'movie';
  const rawRating = Number(details.imdbRating || 0);
  const imdbRating = rawRating > 0 && rawRating <= 10 ? normalizeImdbRating(rawRating) : '';
  const releasedDate = formatDateLabel(details.fullReleaseDate);
  const cast = Array.isArray(details.castDetails)
    ? details.castDetails.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 8)
    : [];
  const genres = normalizeGenres(details.genre);
  const languageRaw = String(details.language || '').trim();
  const languageLabel = languageRaw
    ? languageRaw.replace(/\b\w/g, (ch) => ch.toUpperCase())
    : '';
  const posterUrl = normalizeSafePosterUrl(details.thumbnail);

  const parts = [
    `title="${String(details.title || cleanTitle)}"`,
    imdbId ? `imdbId="${imdbId}"` : '',
    foundYear ? `year=${foundYear}` : '',
    releasedDate ? `releasedDate="${releasedDate}"` : '',
    imdbRating ? `imdbRating="${imdbRating}"` : '',
    cast.length > 0 ? `cast="${cast.join(', ')}"` : '',
    genres.length > 0 ? `genres="${genres.join(', ')}"` : '',
    languageLabel ? `language="${languageLabel}"` : '',
  ].filter(Boolean);

  return {
    note: `MoviesBazar: ${parts.join(', ')}`,
    source: { url: match.url, title: `MoviesBazar: ${String(details.title || cleanTitle)}` },
    imdbId,
    type,
    meta: {
      releasedDate,
      imdbRating,
      cast,
      genres,
      languageLabel,
      posterUrl,
    },
  };
}

interface CinemetaResult {
  note: string;
  source?: MovieLookupSource;
  meta: Partial<ParsedFallbackMeta>;
}

async function fetchJsonWithRetry(
  url: string,
  timeoutMs = 5500,
  retries = 1
): Promise<unknown> {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const data = await fetchJsonWithTimeout(url, timeoutMs);
    if (data !== null) return data;
    if (attempt < retries) {
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
  }
  return null;
}

async function fetchCinemetaById(
  type: 'movie' | 'series',
  imdbId: string,
  expectedYear: number,
  skipYearCheck: boolean
): Promise<CinemetaResult | null> {
  if (!/^tt\d{6,10}$/i.test(imdbId)) return null;
  const url = `${CINEMETA_ORIGIN}/meta/${type}/${imdbId}.json`;
  const json = (await fetchJsonWithRetry(url, 5500, 1)) as {
    meta?: Record<string, unknown>;
  } | null;
  const m = json?.meta;
  if (!m || !m.name) return null;

  if (!skipYearCheck) {
    const metaYearMatch = String(m.releaseInfo || m.year || '').match(/(19\d{2}|20\d{2})/);
    const metaYear = metaYearMatch ? Number(metaYearMatch[1]) : 0;
    if (metaYear && Math.abs(metaYear - expectedYear) > 2) return null;
  }

  const releasedDate = formatDateLabel(m.released);
  const duration = parseDurationString(m.runtime);
  const imdbRating = normalizeImdbRating(m.imdbRating);
  const director = Array.isArray(m.director)
    ? m.director.map((d) => String(d || '').trim()).filter(Boolean).slice(0, 3).join(', ')
    : String(m.director || '').trim();
  const country = String(m.country || '').split(',')[0].trim();
  const cast = Array.isArray(m.cast)
    ? m.cast.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 8)
    : [];
  const genres = normalizeGenres(m.genres || m.genre);
  const description = String(m.description || '').replace(/\s+/g, ' ').trim();
  const posterUrl = normalizeSafePosterUrl(m.poster);

  const parts = [
    `title="${String(m.name)}"`,
    releasedDate ? `released="${releasedDate}"` : '',
    duration ? `duration="${duration}"` : '',
    imdbRating ? `imdbRating="${imdbRating}"` : '',
    director ? `director="${director}"` : '',
    country ? `country="${country}"` : '',
    cast.length > 0 ? `cast="${cast.join(', ')}"` : '',
    genres.length > 0 ? `genres="${genres.join(', ')}"` : '',
    description ? `synopsis="${description.slice(0, 420)}"` : '',
  ].filter(Boolean);

  return {
    note: `IMDb/Cinemeta: ${parts.join(', ')}`,
    source: {
      url: `https://www.imdb.com/title/${imdbId}/`,
      title: `IMDb: ${String(m.name)}`,
    },
    meta: {
      releasedDate,
      duration,
      imdbRating,
      director,
      country,
      cast,
      genres,
      description,
      posterUrl,
    },
  };
}

async function fetchCinemetaMetadata(
  cleanTitle: string,
  year: number,
  knownImdbId: string,
  knownType: 'movie' | 'series',
  preferSeries: boolean
): Promise<CinemetaResult | null> {
  // Fast exact path when MoviesBazar gave us the real IMDb ID
  if (knownImdbId) {
    const direct = await fetchCinemetaById(knownType, knownImdbId, year, false);
    if (direct) return direct;
    const altType = knownType === 'movie' ? 'series' : 'movie';
    const alt = await fetchCinemetaById(altType, knownImdbId, year, false);
    if (alt) return alt;
  }

  // Fallback search by title across Cinemeta catalog
  const order: Array<'movie' | 'series'> = preferSeries
    ? ['series', 'movie']
    : ['movie', 'series'];

  for (const type of order) {
    const searchUrl = `${CINEMETA_ORIGIN}/catalog/${type}/top/search=${encodeURIComponent(
      cleanTitle
    )}.json`;
    const json = (await fetchJsonWithTimeout(searchUrl, 3500)) as {
      metas?: Array<{ id?: string; name?: string; releaseInfo?: string; year?: string | number }>;
    } | null;
    const metas = Array.isArray(json?.metas) ? json.metas : [];
    if (metas.length === 0) continue;

    let best: { id: string; score: number } | null = null;
    for (const candidate of metas.slice(0, 8)) {
      const id = String(candidate.id || '').trim();
      const name = String(candidate.name || '').trim();
      if (!/^tt\d{6,10}$/i.test(id) || !name) continue;
      const yearMatch = String(candidate.releaseInfo || candidate.year || '').match(
        /(19\d{2}|20\d{2})/
      );
      const candYear = yearMatch ? Number(yearMatch[1]) : 0;
      const sim = diceSimilarity(cleanTitle, name);
      if (candYear && Math.abs(candYear - year) > 2) continue;
      const yearBonus = candYear === year ? 0.2 : candYear && Math.abs(candYear - year) === 1 ? 0.1 : 0;
      const score = sim + yearBonus;
      if (sim >= 0.6 && (!best || score > best.score)) {
        best = { id, score };
      }
    }

    if (best) {
      const hit = await fetchCinemetaById(type, best.id, year, false);
      if (hit) return hit;
    }
  }

  return null;
}

function cleanWikiValue(raw: string): string {
  return raw
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^>]*\/?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, ', ')
    .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1')
    .replace(/\{\{(?:plainlist|ubl|unbulleted list|flatlist|hlist)\|?/gi, '')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/'''?/g, '')
    .replace(/}}/g, '')
    .replace(/^\s*\*\s*/gm, '')
    .replace(/\n+/g, ', ')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/^[\s,|]+|[\s,|]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseWikiListField(raw: string, maxItems = 8): string[] {
  const withoutRefs = raw
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^>]*\/?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const items = withoutRefs
    .split(/\n|\*|{{ubl\||<br\s*\/?>|\|/i)
    .map((chunk) =>
      chunk
        .replace(/^\{\{(?:plainlist|ubl|unbulleted list|flatlist|hlist)/gi, '')
        .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1')
        .replace(/[{}]/g, '')
        .replace(/'''?/g, '')
        .replace(/\([^)]*\)/g, '')
        .trim()
    )
    .filter(
      (s) =>
        s.length >= 2 &&
        s.length <= 45 &&
        !/^(?:plainlist|ubl|unbulleted list|flatlist|hlist|df=.*|mf=.*|yes|no)$/i.test(s)
    );
  return Array.from(new Set(items)).slice(0, maxItems);
}

function parseWikiFilmDate(raw: string): string {
  const matches = [...raw.matchAll(/(\d{4})\|(\d{1,2})\|(\d{1,2})/g)];
  if (matches.length > 0) {
    const picked = matches[matches.length - 1];
    const y = Number(picked[1]);
    const m = Number(picked[2]);
    const d = Number(picked[3]);
    if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${d} ${MONTHS[m - 1]} ${y}`;
    }
  }
  const cleaned = cleanWikiValue(raw);
  const dateText = cleaned.match(
    /\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4})\b/i
  );
  if (dateText) return formatDateLabel(dateText[1]);
  return '';
}

function extractWikiInfoboxField(wikitext: string, fieldName: string): string {
  const m = wikitext.match(
    new RegExp(`^\\|\\s*${fieldName}\\s*=([\\s\\S]*?)(?=^\\s*\\||^\\s*\\}\\})`, 'im')
  );
  return m ? m[1].trim() : '';
}

async function fetchWikipediaMetadata(
  cleanTitle: string,
  year: number,
  preferSeries: boolean
): Promise<{ note: string; source?: MovieLookupSource; meta: Partial<ParsedFallbackMeta> } | null> {
  const wikiSearchUrl = new URL('https://en.wikipedia.org/w/api.php');
  wikiSearchUrl.searchParams.set('action', 'query');
  wikiSearchUrl.searchParams.set('list', 'search');
  wikiSearchUrl.searchParams.set(
    'srsearch',
    `${cleanTitle} ${year} ${preferSeries ? 'TV series' : 'film'}`
  );
  wikiSearchUrl.searchParams.set('srlimit', '4');
  wikiSearchUrl.searchParams.set('format', 'json');

  const wikiSearchRaw = await fetchJsonWithTimeout(wikiSearchUrl.toString(), 3500);
  const hits =
    (wikiSearchRaw as { query?: { search?: Array<{ title?: string; snippet?: string }> } })?.query
      ?.search || [];
  if (hits.length === 0) return null;

  const cleanHitTitle = (t: string) => t.replace(/\s*\([^)]*\)\s*/g, '').trim();
  const preferredHit = hits.find((h) => {
    const rawT = String(h.title || '');
    const lower = rawT.toLowerCase();
    if (lower.startsWith('list of ') || lower.includes('soundtrack') || lower.includes('discography')) {
      return false;
    }
    const sim = diceSimilarity(cleanTitle, cleanHitTitle(rawT));
    return sim >= 0.72;
  });

  if (!preferredHit?.title) return null;

  const wikiDetailUrl = new URL('https://en.wikipedia.org/w/api.php');
  wikiDetailUrl.searchParams.set('action', 'query');
  wikiDetailUrl.searchParams.set('prop', 'revisions|extracts|info');
  wikiDetailUrl.searchParams.set('rvprop', 'content');
  wikiDetailUrl.searchParams.set('rvslots', 'main');
  wikiDetailUrl.searchParams.set('rvsection', '0');
  wikiDetailUrl.searchParams.set('inprop', 'url');
  wikiDetailUrl.searchParams.set('exintro', '1');
  wikiDetailUrl.searchParams.set('explaintext', '1');
  wikiDetailUrl.searchParams.set('titles', preferredHit.title);
  wikiDetailUrl.searchParams.set('format', 'json');

  const wikiDetail = await fetchJsonWithTimeout(wikiDetailUrl.toString(), 3500);
  const pages =
    (
      wikiDetail as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              extract?: string;
              fullurl?: string;
              revisions?: Array<{ slots?: { main?: { '*'?: string } } }>;
            }
          >;
        };
      }
    )?.query?.pages || {};
  const pageObj = Object.values(pages)[0];
  if (!pageObj) return null;

  const wikitext = pageObj.revisions?.[0]?.slots?.main?.['*'] || '';
  const intro = String(pageObj.extract || '').replace(/\s+/g, ' ').trim();
  const releasedDate = parseWikiFilmDate(extractWikiInfoboxField(wikitext, 'released'));

  // Reject wrong-year Wikipedia articles (e.g. matching "Octopus (2000 film)" for a 2026 series!)
  const pageYearMatch =
    String(pageObj.title || '').match(/\b(19\d{2}|20\d{2})\b/) ||
    releasedDate.match(/\b(19\d{2}|20\d{2})\b/) ||
    intro.slice(0, 180).match(/\b(19\d{2}|20\d{2})\b/);
  const pageYear = pageYearMatch ? Number(pageYearMatch[1]) : 0;
  if (pageYear && Math.abs(pageYear - year) > 2) return null;

  const directorList = parseWikiListField(extractWikiInfoboxField(wikitext, 'director'), 3);
  const starringList = parseWikiListField(extractWikiInfoboxField(wikitext, 'starring'), 6);
  const duration = parseDurationString(extractWikiInfoboxField(wikitext, 'runtime'));
  const countryList = parseWikiListField(extractWikiInfoboxField(wikitext, 'country'), 2);
  const languageList = parseWikiListField(extractWikiInfoboxField(wikitext, 'language'), 3);

  const director = directorList.join(', ');
  const country = countryList[0] || '';
  const languageLabel = languageList.join(', ');

  const parts = [
    releasedDate ? `released="${releasedDate}"` : '',
    duration ? `duration="${duration}"` : '',
    director ? `director="${director}"` : '',
    country ? `country="${country}"` : '',
    languageLabel ? `language="${languageLabel}"` : '',
    starringList.length > 0 ? `cast="${starringList.join(', ')}"` : '',
    intro ? `intro="${intro.slice(0, 560)}"` : '',
  ].filter(Boolean);

  if (parts.length === 0) return null;

  return {
    note: `Wiki(${pageObj.title || preferredHit.title}): ${parts.join(', ')}`,
    source:
      pageObj.fullurl && pageObj.fullurl.startsWith('https://')
        ? { url: pageObj.fullurl, title: `Wikipedia: ${pageObj.title || preferredHit.title}` }
        : undefined,
    meta: {
      releasedDate,
      duration,
      director,
      country,
      languageLabel,
      cast: starringList,
      description: intro.slice(0, 480),
    },
  };
}

interface CombinedPublicContext {
  factsText: string;
  sources: MovieLookupSource[];
  fallback: ParsedFallbackMeta;
}

async function fetchPublicMovieContext(
  rawTitle: string,
  cleanTitle: string,
  year: number
): Promise<CombinedPublicContext> {
  const preferSeries = isSeriesTitle(rawTitle);

  // Step 1: MoviesBazar + Wikipedia run in parallel first (MoviesBazar gives exact imdbId!)
  const [mbRes, wikiRes] = await Promise.all([
    fetchMoviesBazarMetadata(cleanTitle, year, preferSeries),
    fetchWikipediaMetadata(cleanTitle, year, preferSeries),
  ]);

  // Step 2: Cinemeta IMDb-indexed API (instant exact lookup via MoviesBazar imdbId, or catalog search)
  const cinemetaRes = await fetchCinemetaMetadata(
    cleanTitle,
    year,
    mbRes?.imdbId || '',
    mbRes?.type || (preferSeries ? 'series' : 'movie'),
    preferSeries
  );

  const sources: MovieLookupSource[] = [];
  const notes: string[] = [];
  if (mbRes?.note) notes.push(mbRes.note);
  if (mbRes?.source) sources.push(mbRes.source);
  if (cinemetaRes?.note) notes.push(cinemetaRes.note);
  if (cinemetaRes?.source) sources.push(cinemetaRes.source);
  if (wikiRes?.note) notes.push(wikiRes.note);
  if (wikiRes?.source) sources.push(wikiRes.source);

  // Pick the richest verified cast array across all 3 sources
  const castCandidates = [
    mbRes?.meta.cast || [],
    wikiRes?.meta.cast || [],
    cinemetaRes?.meta.cast || [],
  ];
  const bestCast = castCandidates.sort((a, b) => b.length - a.length)[0] || [];

  const fallback: ParsedFallbackMeta = {
    releasedDate:
      wikiRes?.meta.releasedDate ||
      cinemetaRes?.meta.releasedDate ||
      mbRes?.meta.releasedDate ||
      '',
    duration: cinemetaRes?.meta.duration || wikiRes?.meta.duration || '',
    // Prefer real numeric rating from Cinemeta or MoviesBazar (never invent)
    imdbRating: cinemetaRes?.meta.imdbRating || mbRes?.meta.imdbRating || '',
    director: cinemetaRes?.meta.director || wikiRes?.meta.director || '',
    country: cinemetaRes?.meta.country || wikiRes?.meta.country || '',
    cast: bestCast,
    genres:
      (cinemetaRes?.meta.genres && cinemetaRes.meta.genres.length > 0
        ? cinemetaRes.meta.genres
        : null) ||
      (mbRes?.meta.genres && mbRes.meta.genres.length > 0 ? mbRes.meta.genres : null) ||
      [],
    languageLabel: wikiRes?.meta.languageLabel || mbRes?.meta.languageLabel || '',
    description: cinemetaRes?.meta.description || wikiRes?.meta.description || '',
    posterUrl: mbRes?.meta.posterUrl || cinemetaRes?.meta.posterUrl || '',
  };

  return {
    factsText: notes.join('\n'),
    sources,
    fallback,
  };
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const candidates: string[] = [trimmed];
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    candidates.unshift(fencedMatch[1].trim());
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function normalizeGenres(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const cleaned = String(item || '').trim();
    if (!cleaned) continue;
    const matched = Array.from(KNOWN_GENRES).find(
      (g) =>
        g.toLowerCase() === cleaned.toLowerCase() ||
        (cleaned.toLowerCase() === 'science fiction' && g === 'Sci-Fi')
    );
    if (matched && !seen.has(matched)) {
      seen.add(matched);
      out.push(matched);
    }
  }
  return out.slice(0, 4);
}

function mapGeminiError(err: unknown): Error {
  const message =
    err instanceof Error ? err.message : String(err || 'Movie metadata lookup failed.');
  const status = (err as { status?: number })?.status;
  if (status === 403 || /PERMISSION_DENIED|API_KEY_INVALID/i.test(message)) {
    return new Error(
      'Unable to authenticate with Gemini. Please check GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(message)) {
    return new Error(
      'Quota reached temporarily. Please wait a moment and retry remaining movies.'
    );
  }
  return new Error(message.slice(0, 260));
}

function mergeLookupWithFallback(
  input: MovieLookupInput,
  cleanTitle: string,
  parsed: Record<string, unknown> | null,
  ctx: CombinedPublicContext
): MovieLookupResult {
  const fb = ctx.fallback;
  const aiCast = Array.isArray(parsed?.cast)
    ? parsed.cast
        .map((c) => String(c || '').trim())
        .filter(Boolean)
        .slice(0, 8)
    : [];
  const mergedCast = fb.cast.length > aiCast.length ? fb.cast : aiCast.length > 0 ? aiCast : fb.cast;
  const aiGenres = normalizeGenres(parsed?.genres);
  const mergedGenres = aiGenres.length > 0 ? aiGenres : fb.genres;

  // Deterministic verified values win over empty/inconsistent fields
  const releasedDate = fb.releasedDate || String(parsed?.releasedDate || '').trim();
  const duration = fb.duration || String(parsed?.duration || '').trim();
  const imdbRating = fb.imdbRating || normalizeImdbRating(parsed?.imdbRating);
  const director = fb.director || String(parsed?.director || '').trim();
  const country = fb.country || String(parsed?.country || '').trim();
  const languageLabel = fb.languageLabel || String(parsed?.languageLabel || '').trim();
  const description = String(parsed?.description || '').trim() || fb.description;

  const hasMeaningfulData = Boolean(
    releasedDate || duration || imdbRating || mergedCast.length > 0 || description
  );

  return {
    id: input.id,
    found: Boolean(parsed?.found || hasMeaningfulData),
    matchedTitle: String(parsed?.matchedTitle || cleanTitle).trim().slice(0, 200),
    releasedDate: releasedDate.slice(0, 60),
    duration: duration.slice(0, 40),
    imdbRating,
    director: director.slice(0, 120),
    country: country.slice(0, 80),
    cast: mergedCast.join(', ').slice(0, 400),
    genres: mergedGenres,
    description: description.slice(0, 1500),
    languageLabel: languageLabel.slice(0, 100),
    posterUrl: fb.posterUrl || undefined,
    sources: ctx.sources.slice(0, 5),
  };
}

function emptyNotFoundResult(input: MovieLookupInput): MovieLookupResult {
  return {
    id: input.id,
    found: false,
    matchedTitle: input.title,
    releasedDate: '',
    duration: '',
    imdbRating: '',
    director: '',
    country: '',
    cast: '',
    genres: [],
    description: '',
    languageLabel: '',
    sources: [],
  };
}

export async function lookupMovieMetadataBatch(
  items: MovieLookupInput[]
): Promise<{
  results: MovieLookupResult[];
  errors: Array<{ id: string; error: string }>;
}> {
  const safeItems = items.slice(0, 8);
  const results: MovieLookupResult[] = [];
  const errors: Array<{ id: string; error: string }> = [];

  const validEntries: Array<{ input: MovieLookupInput; cleanTitle: string; safeYear: number }> = [];
  for (const item of safeItems) {
    const cleanTitle = cleanMovieTitleForLookup(item.title) || item.title.trim();
    if (!cleanTitle || looksLikeMovieId(cleanTitle)) {
      results.push(emptyNotFoundResult(item));
      continue;
    }
    const safeYear = Math.max(
      1900,
      Math.min(2100, Math.round(Number(item.year) || new Date().getFullYear()))
    );
    validEntries.push({ input: item, cleanTitle, safeYear });
  }

  if (validEntries.length === 0) {
    return { results, errors };
  }

  // Warm the MoviesBazar sitemap cache once before parallel per-movie lookups
  await loadMoviesBazarSitemap();

  // Fetch MoviesBazar + Wikipedia Infobox + Cinemeta IMDb API in parallel across ALL movies
  const contexts = await Promise.all(
    validEntries.map((entry) =>
      fetchPublicMovieContext(entry.input.title, entry.cleanTitle, entry.safeYear)
    )
  );

  const ai = getGeminiClient();

  const movieBlocks = validEntries
    .map((entry, idx) => {
      const ctx = contexts[idx];
      return [
        `[Movie ${idx + 1}] id="${entry.input.id}" | title="${entry.cleanTitle}" | year=${entry.safeYear}`,
        ctx.factsText
          ? ctx.factsText
          : 'Ref: none (use well-established factual film knowledge only; leave unconfirmed fields "")',
      ].join('\n');
    })
    .join('\n\n');

  const systemInstruction =
    'You are a fast, precise film metadata extractor. Use the provided MoviesBazar, IMDb/Cinemeta, and Wikipedia Infobox facts to return complete, accurate metadata for every movie in the JSON `items` array using the exact `id`. Never leave a field blank if it appears in the references. Never invent ratings for unrated movies; use "" when unconfirmed.';

  const prompt = [
    `Combine the verified references below for these ${validEntries.length} movie(s). Keep each item's exact "id".`,
    `Field rules:`,
    `- releasedDate: formatted like "20 Nov 2026" (else "").`,
    `- duration: formatted like "2h 37m" (else "").`,
    `- imdbRating: decimal string like "8.6" ONLY if present in references or well-confirmed; else "".`,
    `- director: director name(s) (else "").`,
    `- country: primary country e.g. "India" or "United States" (else "").`,
    `- cast: up to 6 main cast actor names merged across references.`,
    `- genres: 1-3 from [Action, Adventure, Animation, Comedy, Crime, Documentary, Drama, Family, Fantasy, History, Horror, Music, Mystery, Romance, Sci-Fi, Thriller, War].`,
    `- description: accurate concise 2-sentence English plot synopsis without spoilers.`,
    `- languageLabel: original language(s) e.g. "Telugu", "Hindi", "English" (else "").`,
    `- found: true if matched to a real film/series near the given year.`,
    ``,
    movieBlocks,
  ].join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'minimal' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: BATCH_RESPONSE_SCHEMA,
      },
    });

    const parsed = extractJsonObject(interaction.output_text || '');
    const returnedItems = Array.isArray(parsed?.items) ? parsed.items : [];
    const byId = new Map<string, Record<string, unknown>>();
    for (const rawItem of returnedItems) {
      if (rawItem && typeof rawItem === 'object') {
        const obj = rawItem as Record<string, unknown>;
        const idStr = String(obj.id || '').trim();
        if (idStr) byId.set(idStr, obj);
      }
    }

    validEntries.forEach((entry, idx) => {
      const matchedObj =
        byId.get(entry.input.id) ||
        (returnedItems.length === validEntries.length &&
        returnedItems[idx] &&
        typeof returnedItems[idx] === 'object'
          ? (returnedItems[idx] as Record<string, unknown>)
          : null);

      results.push(mergeLookupWithFallback(entry.input, entry.cleanTitle, matchedObj, contexts[idx]));
    });
  } catch (err) {
    const mapped = mapGeminiError(err);
    validEntries.forEach((entry, idx) => {
      const ctx = contexts[idx];
      const merged = mergeLookupWithFallback(entry.input, entry.cleanTitle, null, ctx);
      if (merged.found) {
        results.push(merged);
      } else {
        errors.push({ id: entry.input.id, error: mapped.message });
      }
    });
  }

  return { results, errors };
}

export async function lookupSingleMovieMetadata(
  input: MovieLookupInput
): Promise<MovieLookupResult> {
  const outcome = await lookupMovieMetadataBatch([input]);
  if (outcome.results.length > 0) return outcome.results[0];
  throw new Error(outcome.errors[0]?.error || 'Unable to fetch details for this movie.');
}
