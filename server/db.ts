import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  CATEGORY_LIST,
  type Movie,
  type QualityBadge,
} from '../src/types/movie.ts';

const ROOT_DIR = path.resolve(process.cwd());
const PREFERRED_DATA_DIR = path.join(ROOT_DIR, 'data');
const SCHEMA_PATH = path.join(ROOT_DIR, 'db', 'schema.sql');

let dbInstance: DatabaseSync | null = null;

function resolveWritableDbPath(): string {
  try {
    if (!fs.existsSync(PREFERRED_DATA_DIR)) {
      fs.mkdirSync(PREFERRED_DATA_DIR, { recursive: true });
    }
    fs.accessSync(PREFERRED_DATA_DIR, fs.constants.W_OK);
    return path.join(PREFERRED_DATA_DIR, 'seniflex.db');
  } catch {
    const fallbackDir = path.join(os.tmpdir(), 'seniflex-data');
    if (!fs.existsSync(fallbackDir)) {
      fs.mkdirSync(fallbackDir, { recursive: true });
    }
    return path.join(fallbackDir, 'seniflex.db');
  }
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dbPath = resolveWritableDbPath();
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA cache_size = -8000;');
  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);
  ensureSchemaMigrations(db);
  dbInstance = db;
  seedInitialData(db);
  return db;
}

function ensureSchemaMigrations(db: DatabaseSync): void {
  const reportCols = db.prepare('PRAGMA table_info(reports)').all() as Array<{ name: string }>;
  const colNames = new Set(reportCols.map((c) => c.name));
  if (!colNames.has('reporter_email')) {
    db.exec(`ALTER TABLE reports ADD COLUMN reporter_email TEXT NOT NULL DEFAULT ''`);
  }
  if (!colNames.has('issues_json')) {
    db.exec(`ALTER TABLE reports ADD COLUMN issues_json TEXT NOT NULL DEFAULT '[]'`);
  }


  db.exec(`
    CREATE TABLE IF NOT EXISTS media_uploads (
      id TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      filename TEXT NOT NULL,
      data BLOB NOT NULL,
      byte_size INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_movies_status_added ON movies(publish_status, added_at DESC);
    CREATE INDEX IF NOT EXISTS idx_movie_videos_movie_id ON movie_videos(movie_id, is_primary DESC);
    CREATE INDEX IF NOT EXISTS idx_reports_status_created ON reports(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_comments_movie_status ON comments_reviews(movie_id, status);
    CREATE INDEX IF NOT EXISTS idx_watch_history_movie ON watch_history(movie_id);
    CREATE TABLE IF NOT EXISTS ads (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      ad_type TEXT NOT NULL DEFAULT 'link' CHECK (ad_type IN ('link', 'image', 'embed')),
      target_url TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      html_code TEXT NOT NULL DEFAULT '',
      duration_seconds INTEGER NOT NULL DEFAULT 5,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      placements_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ads_active_order ON ads(is_active, sort_order ASC);
    CREATE TABLE IF NOT EXISTS ad_clicks (
      id TEXT PRIMARY KEY,
      ad_id TEXT NOT NULL,
      ad_title TEXT NOT NULL DEFAULT '',
      target_url TEXT NOT NULL DEFAULT '',
      placement TEXT NOT NULL DEFAULT 'anywhere',
      visitor_id TEXT NOT NULL DEFAULT '',
      device_type TEXT NOT NULL DEFAULT 'Unknown',
      country TEXT NOT NULL DEFAULT 'Unknown',
      is_bot INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ad_clicks_ad_created ON ad_clicks(ad_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ad_clicks_created ON ad_clicks(created_at DESC);
  `);

  // Idempotent migration for extended Visitor Intelligence fields
  const visitorCols = db.prepare('PRAGMA table_info(visitors)').all() as Array<{ name: string }>;
  const vColNames = new Set(visitorCols.map((c) => c.name));
  const visitorAdditions: Array<[string, string]> = [
    ['asn', "TEXT NOT NULL DEFAULT ''"],
    ['is_vpn', 'INTEGER NOT NULL DEFAULT 0'],
    ['is_proxy', 'INTEGER NOT NULL DEFAULT 0'],
    ['is_tor', 'INTEGER NOT NULL DEFAULT 0'],
    ['is_hosting', 'INTEGER NOT NULL DEFAULT 0'],
    ['risk_score', 'INTEGER NOT NULL DEFAULT 0'],
    ['risk_flags', "TEXT NOT NULL DEFAULT ''"],
    ['is_bot', 'INTEGER NOT NULL DEFAULT 0'],
    ['bot_name', "TEXT NOT NULL DEFAULT ''"],
    ['is_local', 'INTEGER NOT NULL DEFAULT 0'],
    ['language', "TEXT NOT NULL DEFAULT 'Unknown'"],
    ['timezone', "TEXT NOT NULL DEFAULT 'Unknown'"],
    ['viewport', "TEXT NOT NULL DEFAULT 'Unknown'"],
    ['cpu_cores', 'INTEGER'],
    ['device_memory', 'REAL'],
    ['touch_points', 'REAL'],
    ['connection_type', "TEXT NOT NULL DEFAULT 'Unknown'"],
    ['downlink', 'REAL'],
    ['rtt', 'INTEGER'],
    ['save_data', 'INTEGER NOT NULL DEFAULT 0'],
    ['referrer', "TEXT NOT NULL DEFAULT ''"],
    ['landing_page', "TEXT NOT NULL DEFAULT '/'"],
    ['utm_source', "TEXT NOT NULL DEFAULT ''"],
    ['utm_medium', "TEXT NOT NULL DEFAULT ''"],
    ['utm_campaign', "TEXT NOT NULL DEFAULT ''"],
    ['utm_term', "TEXT NOT NULL DEFAULT ''"],
    ['utm_content', "TEXT NOT NULL DEFAULT ''"],
    ['total_searches', 'INTEGER NOT NULL DEFAULT 0'],
    ['total_watches', 'INTEGER NOT NULL DEFAULT 0'],
    ['last_seen_at', "TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [col, def] of visitorAdditions) {
    if (!vColNames.has(col)) {
      db.exec(`ALTER TABLE visitors ADD COLUMN ${col} ${def}`);
    }
  }
  db.exec(`
    UPDATE visitors SET last_seen_at = last_visit_at WHERE last_seen_at = '';
    UPDATE visitors SET is_local = 1 WHERE ip_address IN ('127.0.0.1', '::1', '0.0.0.0') OR ip_address LIKE '192.168.%' OR ip_address LIKE '10.%' OR country = 'Local Network';
    CREATE INDEX IF NOT EXISTS idx_visitors_is_bot_local ON visitors(is_bot, is_local, last_visit_at DESC);
    CREATE INDEX IF NOT EXISTS idx_visitors_risk ON visitors(risk_score DESC);
  `);

  // Upgrade legacy multi-MB default logo/favicon/og paths to lightweight optimized assets
  db.prepare(`
    UPDATE site_settings SET setting_value = '/assets/logo-sm.jpg'
    WHERE setting_key = 'site_logo' AND setting_value = '/assets/aistudio/image_82630c06.png'
  `).run();
  db.prepare(`
    UPDATE site_settings SET setting_value = '/assets/favicon-64.png'
    WHERE setting_key = 'site_favicon' AND setting_value = '/assets/aistudio/image_640c11e8.png'
  `).run();
  db.prepare(`
    UPDATE site_settings SET setting_value = '/assets/og-logo.jpg'
    WHERE setting_key = 'seo_og_image' AND setting_value = '/assets/aistudio/image_82630c06.png'
  `).run();

  // Upgrade homepage_sections CHECK constraint if legacy table lacks 'download-only'
  const hsMeta = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'homepage_sections'`)
    .get() as { sql?: string } | undefined;
  if (hsMeta?.sql && !hsMeta.sql.includes('download-only')) {
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE homepage_sections_new (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL DEFAULT '',
        rule_type TEXT NOT NULL DEFAULT 'section' CHECK (rule_type IN ('section', 'category', 'genre', 'manual', 'all-recent', 'download-only')),
        rule_value TEXT NOT NULL DEFAULT '',
        movie_ids_json TEXT NOT NULL DEFAULT '[]',
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO homepage_sections_new (id, title, subtitle, rule_type, rule_value, movie_ids_json, sort_order, is_active, created_at, updated_at)
        SELECT id, title, subtitle, rule_type, rule_value, movie_ids_json, sort_order, is_active, created_at, updated_at FROM homepage_sections;
      DROP TABLE homepage_sections;
      ALTER TABLE homepage_sections_new RENAME TO homepage_sections;
      CREATE INDEX IF NOT EXISTS idx_homepage_sections_order ON homepage_sections(is_active, sort_order ASC);
      COMMIT;
    `);
  }

  // Purge any leftover demo records so Admin Panel reflects only real data
  db.exec(`
    DELETE FROM users WHERE is_demo = 1;
    DELETE FROM comments_reviews WHERE is_demo = 1;
    DELETE FROM watch_history WHERE is_demo = 1;
    DELETE FROM reports WHERE is_demo = 1;
    DELETE FROM notifications WHERE is_demo = 1;
    DELETE FROM analytics_daily WHERE is_demo = 1;
    DELETE FROM homepage_sections WHERE id = 'music-all-band';
  `);
}

function seedInitialData(db: DatabaseSync): void {
  const seedFlagRow = db
    .prepare(`SELECT setting_value FROM site_settings WHERE setting_key = 'initial_seed_completed'`)
    .get() as { setting_value: string } | undefined;

  const movieCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM movies')
    .get() as { cnt: number };

  const alreadyInitialized = seedFlagRow?.setting_value === 'true' || movieCountRow.cnt > 0;

  if (!alreadyInitialized) {

  const genreNames = new Set([
    'Action',
    'Crime',
    'Thriller',
    'Mystery',
    'Romance',
    'Comedy',
    'Horror',
    'Sci-Fi',
    'Adventure',
    'War',
    'Family',
    'Fantasy',
    'Music',
    'History',
    'Animation',
    'Documentary',
    'Drama',
  ]);

  const catCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM categories')
    .get() as { cnt: number };
  if (catCountRow.cnt === 0) {
    const insertCat = db.prepare(`
      INSERT OR IGNORE INTO categories (id, name, slug, description, sort_order, is_active)
      VALUES (?, ?, ?, ?, ?, 1)
    `);
    CATEGORY_LIST.filter((c) => !genreNames.has(c)).forEach((cat, idx) => {
      insertCat.run(
        `cat-${slugify(cat)}`,
        cat,
        slugify(cat),
        `Browse curated ${cat} titles on Movies Seniflex.`,
        idx + 1
      );
    });
  }

  const genreCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM genres')
    .get() as { cnt: number };
  if (genreCountRow.cnt === 0) {
    const insertGenre = db.prepare(`
      INSERT OR IGNORE INTO genres (id, name, slug, description, is_active)
      VALUES (?, ?, ?, ?, 1)
    `);
    Array.from(genreNames).forEach((g) => {
      insertGenre.run(
        `gen-${slugify(g)}`,
        g,
        slugify(g),
        `${g} feature films and series.`
      );
    });
  }

  // No demo users, reviews, watch history, reports, notifications, or analytics are seeded.
  }

  // Ensure default site_settings exist without ever overwriting admin-saved values
  const defaults: Record<string, string> = {
    site_name: 'Movies Seniflex',
    site_tagline: 'Made with love',
    site_logo: '/assets/logo-sm.jpg',
    site_favicon: '/assets/favicon-64.png',
    site_description:
      'Movies Seniflex — Made with love. Stream HD movies, regional dubbed releases, trending series, and actor collections.',
    theme_accent: '#f5b915',
    theme_secondary: '#14b8a6',
    homepage_hero_title: 'Recently Added & Updated',
    homepage_featured_enabled: 'true',
    social_youtube: 'https://www.youtube.com/@movieworldbd01',
    social_github: 'https://github.com',
    social_instagram: 'https://instagram.com',
    social_facebook: 'https://facebook.com',
    social_telegram: 'https://t.me',
    social_email: 'contact@moviesseniflex.com',
    social_linkedin: 'https://linkedin.com',
    seo_keywords: 'Movies Seniflex, HD Movies, Bollywood, South Dubbed, Hollywood',
    seo_og_image: '/assets/og-logo.jpg',
    maintenance_mode: 'false',
    maintenance_message:
      'Movies Seniflex is performing scheduled server maintenance. Streaming will resume shortly.',
    ads_enabled: 'false',
    ads_interval_seconds: '15',
    ads_initial_delay_seconds: '0',
    ads_max_per_session: '0',
    ads_placements: 'anywhere',
    welcome_notice_enabled: 'true',
    welcome_notice_title: 'Important Notice',
    welcome_notice_message:
      "Don't miss out! Stay connected with us on social media to ensure you never lose access to Movies Seniflex updates and exclusive content.",
    initial_seed_completed: 'true',
  };
  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO site_settings (setting_key, setting_value) VALUES (?, ?)
  `);
  for (const [key, val] of Object.entries(defaults)) {
    insertSetting.run(key, val);
  }

  // Seed default homepage sections ONLY once so admin deletions persist permanently across restarts
  const sectionsSeededFlag = db
    .prepare(`SELECT setting_value FROM site_settings WHERE setting_key = 'homepage_sections_seeded'`)
    .get() as { setting_value: string } | undefined;
  const sectionsCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM homepage_sections')
    .get() as { cnt: number };

  if (sectionsSeededFlag?.setting_value !== 'true' && sectionsCountRow.cnt === 0) {
    const insertSection = db.prepare(`
      INSERT OR IGNORE INTO homepage_sections (id, title, subtitle, rule_type, rule_value, movie_ids_json, sort_order, is_active)
      VALUES (?, ?, ?, 'section', ?, '[]', ?, 1)
    `);
    insertSection.run('recently-added', 'Recently Added & Updated', '', 'recently-added', 1);
    insertSection.run('hollywood', 'Hollywood Latest Releases', 'Includes international content', 'hollywood', 2);
    insertSection.run('bollywood', 'Bollywood Latest Releases', '', 'bollywood', 3);
    insertSection.run('south-regional', 'South Indian & Regional', 'Tamil, Telugu, Malayalam, Punjabi, Bengali & More', 'south-regional', 4);
    insertSection.run('trending', 'Trending Now', 'Most watched movies right now', 'trending', 5);
  }
  insertSetting.run('homepage_sections_seeded', 'true');
}

export interface DbMovieRow {
  id: string;
  title: string;
  original_title: string;
  slug: string;
  language_label: string;
  release_year: number;
  released_date: string;
  duration: string;
  country: string;
  director: string;
  quality: QualityBadge;
  poster_url: string;
  backdrop_url: string;
  imdb_rating: number | null;
  description: string;
  sections_json: string;
  categories_json: string;
  genres_json: string;
  cast_json: string;
  is_featured: number;
  publish_status: 'published' | 'draft';
  video_status: 'healthy' | 'broken' | 'pending';
  views_count: number;
  watch_time_minutes: number;
  added_at: number;
  created_at: string;
  updated_at: string;
}

export function mapDbMovieToPublicMovie(
  row: DbMovieRow,
  videos: Array<{
    id?: string;
    source_name: string;
    mp4_url: string;
    hls_url: string;
    quality?: string;
    download_url?: string;
    is_primary: number;
  }>
): Movie {
  const primary = videos.find((v) => v.is_primary === 1) || videos[0];
  const remaining = videos.filter((v) => v !== primary);
  const s2 = remaining.find((v) => v.source_name.includes('Server 2')) || remaining[0];
  const s3 =
    remaining.find((v) => v !== s2 && v.source_name.includes('Server 3')) ||
    remaining.find((v) => v !== s2);
  const pickStream = (v: { mp4_url: string; hls_url: string } | undefined) =>
    v ? v.hls_url || v.mp4_url || '' : '';

  const downloadLinks = videos
    .filter((v) => typeof v.download_url === 'string' && v.download_url.trim().length > 0)
    .map((v) => ({
      videoId: v.id || '',
      label: v.source_name,
      quality: v.quality || 'HD',
      url: (v.download_url || '').trim(),
    }));

  return {
    id: row.id,
    title: row.title,
    languageLabel: row.language_label,
    year: row.release_year,
    quality: row.quality,
    posterUrl: row.poster_url,
    sections: safeJsonArray<string>(row.sections_json, ['recently-added']),
    categories: safeJsonArray<string>(row.categories_json, ['Movies']),
    genres: safeJsonArray<string>(row.genres_json, ['Drama']),
    cast: safeJsonArray<string>(row.cast_json, ['Featured Cast']),
    duration: row.duration,
    synopsis: row.description,
    servers: {
      server1: pickStream(primary),
      server2: pickStream(s2),
      server3: pickStream(s3),
    },
    downloadLinks,
    addedAt: row.added_at,
    createdAt: row.created_at,
    rating: row.imdb_rating ?? undefined,
    releasedDate: row.released_date || undefined,
  };
}

export function loadBlockedIpSet(db: DatabaseSync): Set<string> {
  const rows = db
    .prepare('SELECT ip_address FROM blocked_ips')
    .all() as Array<{ ip_address: string }>;
  return new Set(rows.map((r) => String(r.ip_address || '').trim()).filter(Boolean));
}

export function safeJsonArray<T>(raw: string, fallback: T[]): T[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function getAllSettingsMap(db: DatabaseSync): Record<string, string> {
  const rows = db
    .prepare(
      `SELECT setting_key, setting_value FROM site_settings WHERE setting_key NOT IN ('initial_seed_completed', 'homepage_sections_seeded', 'catalog_version')`
    )
    .all() as Array<{ setting_key: string; setting_value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.setting_key] = r.setting_value;
  }
  return map;
}
