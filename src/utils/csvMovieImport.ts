export type CsvRowLookupStatus = 'idle' | 'searching' | 'found' | 'not-found' | 'error';

export interface CsvImportMovieRow {
  id: string;
  selected: boolean;
  title: string;
  year: number;
  quality: 'HD' | 'HD-CAM' | 'CAM';
  releasedDate: string;
  duration: string;
  imdbRating: string;
  director: string;
  country: string;
  cast: string;
  genres: string[];
  description: string;
  languageLabel: string;
  posterUrl: string;
  duplicateWarning: boolean;
  idLikeWarning: boolean;
  lookupStatus: CsvRowLookupStatus;
  lookupError?: string;
  sources?: Array<{ url: string; title?: string }>;
}

export interface CsvColumnMapping {
  titleIdx: number;
  yearIdx: number;
  qualityIdx: number;
  posterIdx: number;
  languageIdx: number;
  countryIdx: number;
  descriptionIdx: number;
  castIdx: number;
  directorIdx: number;
  durationIdx: number;
  releasedDateIdx: number;
  imdbRatingIdx: number;
}

export interface RawCsvSheet {
  headers: string[];
  dataRows: string[][];
  hasHeader: boolean;
  detectedMap: CsvColumnMapping;
  delimiter: string;
  warnings: string[];
  error?: string;
}

export interface CsvMovieParseResult {
  rows: CsvImportMovieRow[];
  warnings: string[];
  error?: string;
  sheet?: RawCsvSheet;
}

const TITLE_HEADERS = new Set([
  'title',
  'movie title',
  'movi title',
  'movie name',
  'movi name',
  'film title',
  'film name',
  'post title',
  'show title',
  'series title',
  'video title',
  'display title',
  'original title',
  'movie',
  'film',
  'name',
]);

const NON_TITLE_HEADER_TOKENS = [
  'id',
  'uid',
  'uuid',
  'slug',
  'url',
  'link',
  'uri',
  'href',
  'poster',
  'image',
  'img',
  'thumb',
  'thumbnail',
  'cover',
  'backdrop',
  'banner',
  'logo',
  'avatar',
  'video',
  'stream',
  'hls',
  'mp4',
  'm3u8',
  'embed',
  'download',
  'server',
  'timestamp',
  'created',
  'updated',
  'modified',
  'date',
  'year',
  'quality',
  'resolution',
  'print',
  'lang',
  'language',
  'audio',
  'country',
  'origin',
  'duration',
  'runtime',
  'rating',
  'imdb',
  'score',
  'genre',
  'category',
  'section',
  'cast',
  'actor',
  'director',
  'description',
  'synopsis',
  'plot',
  'overview',
  'status',
  'views',
  'serial',
  'index',
  'sl',
  'sr',
  'sku',
  'code',
];

const YEAR_HEADERS = new Set(['year', 'release year', 'released year', 'yr']);
const QUALITY_HEADERS = new Set(['quality', 'video quality', 'resolution', 'print', 'rip']);
const LANGUAGE_HEADERS = new Set(['language', 'lang', 'audio', 'language label', 'languages', 'dub']);
const COUNTRY_HEADERS = new Set(['country', 'origin', 'region']);
const POSTER_HEADERS = new Set([
  'poster',
  'poster url',
  'image',
  'image url',
  'img',
  'img url',
  'thumbnail',
  'thumb',
  'thumbnail url',
  'featured image',
  'cover',
  'cover url',
  'backdrop',
  'backdrop url',
]);
const DESCRIPTION_HEADERS = new Set(['description', 'synopsis', 'plot', 'overview', 'story', 'summary']);
const CAST_HEADERS = new Set(['cast', 'actors', 'starring', 'stars', 'lead cast']);
const DIRECTOR_HEADERS = new Set(['director', 'directed by', 'directors']);
const DURATION_HEADERS = new Set(['duration', 'runtime', 'length', 'time', 'run time']);
const RELEASE_DATE_HEADERS = new Set([
  'release date',
  'released date',
  'release date label',
  'release',
  'released',
]);
const IMDB_HEADERS = new Set(['imdb', 'imdb rating', 'rating', 'imdb score']);

function normalizeHeader(value: string): string {
  return String(value || '')
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function looksLikeMovieId(raw: string): boolean {
  const val = String(raw || '').trim();
  if (!val) return false;
  // Pure long numeric or timestamp-counter IDs like 1798280355-8 or 1798280355_12
  if (/^\d{5,}(?:[-_]\d+)*$/.test(val)) return true;
  // Prefixed internal IDs like mov-123, row_8, id-991, post_42
  if (/^(?:mov|movie|row|id|post|item|vid|ep|s|sr|sl)[-_]?\d+$/i.test(val)) return true;
  // UUIDs or long hex hashes
  if (/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(val)) return true;
  if (/^[a-f0-9]{16,}$/i.test(val)) return true;
  // File/URL values mistakenly mapped as title
  if (/^https?:\/\//i.test(val) || /^\/api\//i.test(val)) return true;
  return false;
}

function isUrlLike(val: string): boolean {
  const t = val.trim();
  return /^https?:\/\//i.test(t) || /^\/(?:api|assets|uploads)\//i.test(t) || /^www\./i.test(t);
}

function isYearLike(val: string): boolean {
  return /^(19\d{2}|20\d{2}|2100)$/.test(val.trim());
}

function isQualityLike(val: string): boolean {
  return /^(hd|hd-?cam|cam|camrip|4k|uhd|1080p|720p|480p|web-?dl|bluray|dvdrip|ts|hdts)$/i.test(
    val.trim()
  );
}

function isNumericOrSerialLike(val: string): boolean {
  return /^#?\d+(?:\.\d+)?$/.test(val.trim());
}

function isStatusLike(val: string): boolean {
  return /^(published|draft|pending|active|inactive|healthy|true|false|yes|no)$/i.test(val.trim());
}

export function detectCsvDelimiter(csvText: string): string {
  const clean = csvText.replace(/^\uFEFF/, '');
  const sampleLines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, 8);
  if (sampleLines.length === 0) return ',';

  const candidates = [',', ';', '\t'];
  let bestDelim = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    let inQuotes = false;
    const counts: number[] = [];
    for (const line of sampleLines) {
      let c = 0;
      inQuotes = false;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            i += 1;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (!inQuotes && ch === delim) {
          c += 1;
        }
      }
      counts.push(c);
    }
    const maxCount = Math.max(...counts);
    if (maxCount <= 0) continue;
    const nonZeroLines = counts.filter((c) => c > 0).length;
    const consistentLines = counts.filter((c) => c === counts[0]).length;
    const score = nonZeroLines * 10 + consistentLines * 5 + Math.min(maxCount, 20);
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }

  return bestDelim;
}

export function parseCsvRows(csvText: string, delimiter?: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const sep = delimiter || detectCsvDelimiter(clean);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (next === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }

  return rows;
}

function isBlacklistedTitleHeader(normalized: string): boolean {
  if (!normalized) return false;
  if (TITLE_HEADERS.has(normalized)) return false;
  const tokens = normalized.split(' ');
  return tokens.some((tok) => NON_TITLE_HEADER_TOKENS.includes(tok));
}

function guessTitleColumnByContent(dataRows: string[][], colCount: number, excludedCols: Set<number>): number {
  const sample = dataRows.slice(0, 25);
  let bestCol = -1;
  let bestScore = -999;

  for (let c = 0; c < colCount; c += 1) {
    if (excludedCols.has(c)) continue;
    const values = sample
      .map((r) => String(r[c] || '').trim())
      .filter((v) => v.length > 0);
    if (values.length === 0) continue;

    let score = 0;
    let idCount = 0;
    let urlCount = 0;
    let yearCount = 0;
    let qualityCount = 0;
    let numCount = 0;
    let statusCount = 0;
    let letterCount = 0;
    let avgLen = 0;

    for (const v of values) {
      avgLen += v.length;
      if (isUrlLike(v)) urlCount += 1;
      else if (looksLikeMovieId(v)) idCount += 1;
      else if (isYearLike(v)) yearCount += 1;
      else if (isQualityLike(v)) qualityCount += 1;
      else if (isNumericOrSerialLike(v)) numCount += 1;
      else if (isStatusLike(v)) statusCount += 1;
      else if (/[a-zA-Z\u0980-\u09FF\u0900-\u097F]/.test(v)) letterCount += 1;
    }

    avgLen /= values.length;
    const n = values.length;

    // Heavily penalize ID, URL, year, quality, numeric, status columns
    if (urlCount / n >= 0.4) continue;
    if (idCount / n >= 0.4) score -= 120;
    if (yearCount / n >= 0.5) score -= 100;
    if (qualityCount / n >= 0.5) score -= 90;
    if (numCount / n >= 0.5) score -= 90;
    if (statusCount / n >= 0.5) score -= 70;

    score += (letterCount / n) * 80;
    // Prefer realistic movie title length (3–65 chars) over huge synopsis paragraphs (>120 chars)
    if (avgLen >= 3 && avgLen <= 65) score += 25;
    else if (avgLen > 120) score -= 45;
    // Slight preference for uniqueness (genres/categories repeat a lot)
    const uniqueRatio = new Set(values.map((v) => v.toLowerCase())).size / n;
    score += uniqueRatio * 20;

    if (score > bestScore) {
      bestScore = score;
      bestCol = c;
    }
  }

  return bestCol;
}

function guessPosterColumnByContent(dataRows: string[][], colCount: number): number {
  const sample = dataRows.slice(0, 20);
  for (let c = 0; c < colCount; c += 1) {
    const values = sample.map((r) => String(r[c] || '').trim()).filter(Boolean);
    if (values.length === 0) continue;
    const posterHits = values.filter(
      (v) =>
        isUrlLike(v) &&
        (/\.(?:jpe?g|png|webp|gif|avif)(?:\?|$)/i.test(v) ||
          /image|poster|thumb|tmdb|imdb|media-amazon|uploads\/img-/i.test(v))
    ).length;
    if (posterHits / values.length >= 0.5) return c;
  }
  return -1;
}

function guessYearColumnByContent(dataRows: string[][], colCount: number, excludedCols: Set<number>): number {
  const sample = dataRows.slice(0, 20);
  for (let c = 0; c < colCount; c += 1) {
    if (excludedCols.has(c)) continue;
    const values = sample.map((r) => String(r[c] || '').trim()).filter(Boolean);
    if (values.length === 0) continue;
    const hits = values.filter(isYearLike).length;
    if (hits / values.length >= 0.6) return c;
  }
  return -1;
}

function guessQualityColumnByContent(dataRows: string[][], colCount: number, excludedCols: Set<number>): number {
  const sample = dataRows.slice(0, 20);
  for (let c = 0; c < colCount; c += 1) {
    if (excludedCols.has(c)) continue;
    const values = sample.map((r) => String(r[c] || '').trim()).filter(Boolean);
    if (values.length === 0) continue;
    const hits = values.filter(isQualityLike).length;
    if (hits / values.length >= 0.6) return c;
  }
  return -1;
}

function rowLooksLikeHeader(row: string[]): boolean {
  if (row.length === 0) return false;
  let headerHits = 0;
  let dataHits = 0;
  for (const cell of row) {
    const trimmed = cell.trim();
    if (!trimmed) continue;
    const norm = normalizeHeader(trimmed);
    if (
      TITLE_HEADERS.has(norm) ||
      YEAR_HEADERS.has(norm) ||
      QUALITY_HEADERS.has(norm) ||
      LANGUAGE_HEADERS.has(norm) ||
      COUNTRY_HEADERS.has(norm) ||
      POSTER_HEADERS.has(norm) ||
      DESCRIPTION_HEADERS.has(norm) ||
      CAST_HEADERS.has(norm) ||
      DIRECTOR_HEADERS.has(norm) ||
      DURATION_HEADERS.has(norm) ||
      RELEASE_DATE_HEADERS.has(norm) ||
      IMDB_HEADERS.has(norm) ||
      isBlacklistedTitleHeader(norm)
    ) {
      headerHits += 1;
    }
    if (isUrlLike(trimmed) || isYearLike(trimmed) || looksLikeMovieId(trimmed)) {
      dataHits += 1;
    }
  }
  if (dataHits >= 2 && headerHits <= 1) return false;
  return headerHits >= 1;
}

export function parseRawCsvSheet(csvText: string): RawCsvSheet {
  const delimiter = detectCsvDelimiter(csvText);
  const grid = parseCsvRows(csvText, delimiter);
  if (grid.length === 0) {
    return {
      headers: [],
      dataRows: [],
      hasHeader: false,
      delimiter,
      detectedMap: {
        titleIdx: -1,
        yearIdx: -1,
        qualityIdx: -1,
        posterIdx: -1,
        languageIdx: -1,
        countryIdx: -1,
        descriptionIdx: -1,
        castIdx: -1,
        directorIdx: -1,
        durationIdx: -1,
        releasedDateIdx: -1,
        imdbRatingIdx: -1,
      },
      warnings: [],
      error: 'The CSV file is empty.',
    };
  }

  const colCount = Math.max(...grid.map((r) => r.length));
  const hasHeader = rowLooksLikeHeader(grid[0]);
  const headers = hasHeader
    ? Array.from({ length: colCount }, (_, i) => grid[0][i]?.trim() || `Column ${i + 1}`)
    : Array.from({ length: colCount }, (_, i) => `Column ${i + 1}`);
  const dataRows = hasHeader ? grid.slice(1) : grid;

  if (dataRows.length === 0) {
    return {
      headers,
      dataRows: [],
      hasHeader,
      delimiter,
      detectedMap: {
        titleIdx: -1,
        yearIdx: -1,
        qualityIdx: -1,
        posterIdx: -1,
        languageIdx: -1,
        countryIdx: -1,
        descriptionIdx: -1,
        castIdx: -1,
        directorIdx: -1,
        durationIdx: -1,
        releasedDateIdx: -1,
        imdbRatingIdx: -1,
      },
      warnings: [],
      error: 'No movie rows found under the header row.',
    };
  }

  const normHeaders = hasHeader ? headers.map(normalizeHeader) : [];
  const findHeader = (exactSet: Set<string>, fallbackRegex?: RegExp): number => {
    if (!hasHeader) return -1;
    const exact = normHeaders.findIndex((h) => exactSet.has(h));
    if (exact >= 0) return exact;
    if (fallbackRegex) {
      return normHeaders.findIndex((h) => fallbackRegex.test(h));
    }
    return -1;
  };

  let titleIdx = findHeader(TITLE_HEADERS);
  if (titleIdx === -1 && hasHeader) {
    titleIdx = normHeaders.findIndex(
      (h) => /\b(title|movie|movi|film|name)\b/.test(h) && !isBlacklistedTitleHeader(h)
    );
  }
  let yearIdx = findHeader(YEAR_HEADERS, /\byear\b/);
  let qualityIdx = findHeader(QUALITY_HEADERS, /\b(quality|resolution)\b/);
  let posterIdx = findHeader(POSTER_HEADERS, /\b(poster|image|img|thumb|thumbnail|cover)\b/);
  const languageIdx = findHeader(LANGUAGE_HEADERS, /\b(language|lang|audio)\b/);
  const countryIdx = findHeader(COUNTRY_HEADERS, /\bcountry\b/);
  const descriptionIdx = findHeader(DESCRIPTION_HEADERS, /\b(description|synopsis|plot|overview)\b/);
  const castIdx = findHeader(CAST_HEADERS, /\b(cast|actor|starring)\b/);
  const directorIdx = findHeader(DIRECTOR_HEADERS, /\bdirector\b/);
  const durationIdx = findHeader(DURATION_HEADERS, /\b(duration|runtime)\b/);
  const releasedDateIdx = findHeader(RELEASE_DATE_HEADERS, /\brelease date\b/);
  const imdbRatingIdx = findHeader(IMDB_HEADERS, /\bimdb\b/);

  // Smart content-based fallbacks (never blindly pick an ID/timestamp column!)
  if (posterIdx === -1) {
    posterIdx = guessPosterColumnByContent(dataRows, colCount);
  }

  const excludedForTitle = new Set<number>(
    [
      yearIdx,
      qualityIdx,
      posterIdx,
      languageIdx,
      countryIdx,
      descriptionIdx,
      castIdx,
      directorIdx,
      durationIdx,
      releasedDateIdx,
      imdbRatingIdx,
    ].filter((idx) => idx >= 0)
  );
  if (hasHeader) {
    normHeaders.forEach((h, idx) => {
      if (isBlacklistedTitleHeader(h)) excludedForTitle.add(idx);
    });
  }

  if (titleIdx === -1) {
    titleIdx = guessTitleColumnByContent(dataRows, colCount, excludedForTitle);
  }
  // If title column still ended up empty (weird file), pick first non-excluded col
  if (titleIdx === -1) {
    titleIdx = Array.from({ length: colCount }, (_, i) => i).find(
      (i) => !excludedForTitle.has(i)
    ) ?? 0;
  }

  const excludedForMeta = new Set<number>([titleIdx, posterIdx].filter((i) => i >= 0));
  if (yearIdx === -1) {
    yearIdx = guessYearColumnByContent(dataRows, colCount, excludedForMeta);
  }
  if (qualityIdx === -1) {
    qualityIdx = guessQualityColumnByContent(dataRows, colCount, new Set([...excludedForMeta, yearIdx]));
  }

  const warnings: string[] = [];
  const sampleTitles = dataRows
    .slice(0, 10)
    .map((r) => String(r[titleIdx] || '').trim())
    .filter(Boolean);
  const idLikeCount = sampleTitles.filter(looksLikeMovieId).length;
  if (sampleTitles.length > 0 && idLikeCount >= Math.ceil(sampleTitles.length / 2)) {
    warnings.push(
      `Column "${headers[titleIdx]}" looks like IDs (e.g. "${sampleTitles[0]}"). Please choose the real Movie Title column from the dropdown below.`
    );
  }

  return {
    headers,
    dataRows,
    hasHeader,
    delimiter,
    detectedMap: {
      titleIdx,
      yearIdx,
      qualityIdx,
      posterIdx,
      languageIdx,
      countryIdx,
      descriptionIdx,
      castIdx,
      directorIdx,
      durationIdx,
      releasedDateIdx,
      imdbRatingIdx,
    },
    warnings,
  };
}

export function normalizeImportQuality(raw: string): 'HD' | 'HD-CAM' | 'CAM' {
  const up = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-');
  if (!up) return 'HD';
  if (up === 'HD-CAM' || up === 'HDCAM' || up === 'CAM-HD' || up === 'TS' || up === 'HDTS') {
    return 'HD-CAM';
  }
  if (up === 'CAM' || up === 'CAMRIP' || up === 'HALLPRINT') {
    return 'CAM';
  }
  return 'HD';
}

export function normalizeImportYear(raw: string, fallbackYear = new Date().getFullYear()): number {
  const digits = String(raw || '').match(/\b(19\d{2}|20\d{2}|2100)\b/);
  if (!digits) return Math.max(1900, Math.min(2100, fallbackYear));
  const num = Number(digits[1]);
  if (!Number.isFinite(num)) return fallbackYear;
  return Math.max(1900, Math.min(2100, Math.round(num)));
}

export function normalizeImdbRating(raw: unknown): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const match = text.match(/(\d+(?:\.\d+)?)/);
  if (!match) return '';
  const val = Number(match[1]);
  if (!Number.isFinite(val) || val <= 0 || val > 10) return '';
  return val.toFixed(1).replace(/\.0$/, '');
}

export function cleanMovieTitleForLookup(title: string): string {
  return String(title || '')
    .replace(/\([^)]*(?:hindi|english|tamil|telugu|bengali|bangla|punjabi|malayalam|kannada|multi|dubbed|sub|hd|cam|4k|1080p|720p|s\d+|season|part)[^)]*\)/gi, ' ')
    // Also strip truncated/unclosed trailing tags like "(Hin" or "(Hindi/Tamil"
    .replace(/\([^)]*$/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\[[^\]]*$/g, ' ')
    .replace(/\b(?:1080p|720p|480p|4k|hd-?cam|web-?dl|bluray|hindi\s*dubbed|dual\s*audio)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSampleMovieCsv(): string {
  return [
    'Movie Title,Year,Quality',
    'Interstellar,2014,HD',
    'Jawan,2023,HD',
    'Pushpa 2: The Rule,2024,HD-CAM',
  ].join('\n');
}

export function buildRowsFromCsvSheet(
  sheet: RawCsvSheet,
  mapping: CsvColumnMapping,
  existingTitles?: Iterable<string>,
  maxRows = 100
): CsvMovieParseResult {
  if (sheet.error) {
    return { rows: [], warnings: sheet.warnings, error: sheet.error, sheet };
  }
  if (mapping.titleIdx < 0) {
    return {
      rows: [],
      warnings: sheet.warnings,
      error: 'Please select which column contains Movie Title.',
      sheet,
    };
  }

  const warnings: string[] = [...sheet.warnings.filter((w) => !w.includes('looks like IDs'))];
  if (sheet.dataRows.length > maxRows) {
    warnings.push(
      `Only the first ${maxRows} movies were loaded (${sheet.dataRows.length} found in file).`
    );
  }

  const existingSet = new Set<string>();
  if (existingTitles) {
    for (const t of existingTitles) {
      existingSet.add(t.trim().toLowerCase());
    }
  }

  const seenInCsv = new Set<string>();
  const rows: CsvImportMovieRow[] = [];
  const startRow = sheet.hasHeader ? 2 : 1;
  let idLikeTotal = 0;

  sheet.dataRows.slice(0, maxRows).forEach((cells, idx) => {
    const title = String(cells[mapping.titleIdx] || '').trim().slice(0, 200);
    if (!title) {
      warnings.push(`Row ${startRow + idx} was skipped because Movie Title is empty.`);
      return;
    }

    const idLikeWarning = looksLikeMovieId(title);
    if (idLikeWarning) idLikeTotal += 1;

    const rawYear = mapping.yearIdx >= 0 ? cells[mapping.yearIdx] || '' : '';
    const year = mapping.yearIdx >= 0 ? normalizeImportYear(rawYear) : new Date().getFullYear();
    const quality =
      mapping.qualityIdx >= 0 ? normalizeImportQuality(cells[mapping.qualityIdx] || '') : 'HD';
    const languageLabel =
      mapping.languageIdx >= 0 ? String(cells[mapping.languageIdx] || '').trim().slice(0, 100) : '';
    const country =
      mapping.countryIdx >= 0 ? String(cells[mapping.countryIdx] || '').trim().slice(0, 80) : '';
    const posterUrl =
      mapping.posterIdx >= 0 ? String(cells[mapping.posterIdx] || '').trim().slice(0, 1000) : '';
    const description =
      mapping.descriptionIdx >= 0
        ? String(cells[mapping.descriptionIdx] || '').trim().slice(0, 1500)
        : '';
    const cast =
      mapping.castIdx >= 0 ? String(cells[mapping.castIdx] || '').trim().slice(0, 400) : '';
    const director =
      mapping.directorIdx >= 0 ? String(cells[mapping.directorIdx] || '').trim().slice(0, 120) : '';
    const duration =
      mapping.durationIdx >= 0 ? String(cells[mapping.durationIdx] || '').trim().slice(0, 40) : '';
    const releasedDate =
      mapping.releasedDateIdx >= 0
        ? String(cells[mapping.releasedDateIdx] || '').trim().slice(0, 60)
        : '';
    const imdbRating =
      mapping.imdbRatingIdx >= 0 ? normalizeImdbRating(cells[mapping.imdbRatingIdx] || '') : '';

    const dupKey = title.toLowerCase();
    const isDuplicate = existingSet.has(dupKey) || seenInCsv.has(dupKey);
    seenInCsv.add(dupKey);

    rows.push({
      id: `csv-${idx + 1}-${Date.now().toString(36)}`,
      selected: !idLikeWarning,
      title,
      year,
      quality,
      releasedDate,
      duration,
      imdbRating,
      director,
      country,
      cast,
      genres: [],
      description,
      languageLabel,
      posterUrl,
      duplicateWarning: isDuplicate,
      idLikeWarning,
      lookupStatus: 'idle',
    });
  });

  if (idLikeTotal > 0) {
    warnings.unshift(
      `${idLikeTotal} row(s) look like IDs instead of movie titles. Pick the real Movie Title column above before importing.`
    );
  }

  if (rows.length === 0) {
    return {
      rows: [],
      warnings,
      error: 'No valid movie rows found for the selected Movie Title column.',
      sheet,
    };
  }

  return { rows, warnings, sheet };
}

export function parseMovieImportCsv(
  csvText: string,
  existingTitles?: Iterable<string>,
  maxRows = 100
): CsvMovieParseResult {
  const sheet = parseRawCsvSheet(csvText);
  if (sheet.error) {
    return { rows: [], warnings: sheet.warnings, error: sheet.error, sheet };
  }
  return buildRowsFromCsvSheet(sheet, sheet.detectedMap, existingTitles, maxRows);
}
