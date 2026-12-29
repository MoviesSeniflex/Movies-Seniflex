-- Movies Seniflex Database Schema (Compatible with SQLite & Cloudflare D1)

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS movies (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  original_title TEXT NOT NULL DEFAULT '',
  slug TEXT NOT NULL UNIQUE,
  language_label TEXT NOT NULL DEFAULT 'Hindi + Multi',
  release_year INTEGER NOT NULL DEFAULT 2026,
  released_date TEXT NOT NULL DEFAULT '',
  duration TEXT NOT NULL DEFAULT '2h 15m',
  country TEXT NOT NULL DEFAULT 'India',
  director TEXT NOT NULL DEFAULT '',
  quality TEXT NOT NULL DEFAULT 'HD',
  poster_url TEXT NOT NULL,
  backdrop_url TEXT NOT NULL DEFAULT '',
  imdb_rating REAL,
  description TEXT NOT NULL DEFAULT '',
  sections_json TEXT NOT NULL DEFAULT '["recently-added"]',
  categories_json TEXT NOT NULL DEFAULT '["Movies"]',
  genres_json TEXT NOT NULL DEFAULT '["Drama"]',
  cast_json TEXT NOT NULL DEFAULT '[]',
  is_featured INTEGER NOT NULL DEFAULT 0,
  publish_status TEXT NOT NULL DEFAULT 'published' CHECK (publish_status IN ('published', 'draft')),
  video_status TEXT NOT NULL DEFAULT 'healthy' CHECK (video_status IN ('healthy', 'broken', 'pending')),
  views_count INTEGER NOT NULL DEFAULT 0,
  watch_time_minutes INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS movie_videos (
  id TEXT PRIMARY KEY,
  movie_id TEXT NOT NULL,
  source_name TEXT NOT NULL DEFAULT 'Primary Source',
  mp4_url TEXT NOT NULL DEFAULT '',
  hls_url TEXT NOT NULL DEFAULT '',
  quality TEXT NOT NULL DEFAULT '1080p' CHECK (quality IN ('360p', '480p', '720p', '1080p')),
  subtitle_url TEXT NOT NULL DEFAULT '',
  download_url TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL DEFAULT 'Seniflex CDN',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'broken', 'checking')),
  last_checked_at TEXT,
  last_error TEXT NOT NULL DEFAULT '',
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS genres (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS actors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  industry TEXT NOT NULL CHECK (industry IN ('bollywood', 'south')),
  avatar_url TEXT NOT NULL,
  accent_color TEXT NOT NULL DEFAULT '#f5b915',
  bio TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  avatar_color TEXT NOT NULL DEFAULT '#14b8a6',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
  country TEXT NOT NULL DEFAULT 'India',
  device_type TEXT NOT NULL DEFAULT 'Desktop',
  registered_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_demo INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS comments_reviews (
  id TEXT PRIMARY KEY,
  movie_id TEXT NOT NULL,
  user_id TEXT,
  author_name TEXT NOT NULL,
  rating INTEGER NOT NULL DEFAULT 5 CHECK (rating >= 1 AND rating <= 5),
  comment TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'pending', 'hidden')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_demo INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS watch_history (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  viewer_label TEXT NOT NULL DEFAULT 'Guest Viewer',
  movie_id TEXT NOT NULL,
  duration_watched_minutes INTEGER NOT NULL DEFAULT 0,
  progress_percent INTEGER NOT NULL DEFAULT 0,
  device_type TEXT NOT NULL DEFAULT 'Desktop',
  watched_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_demo INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  movie_id TEXT NOT NULL,
  movie_title TEXT NOT NULL,
  reporter_label TEXT NOT NULL DEFAULT 'Viewer',
  reporter_email TEXT NOT NULL DEFAULT '',
  issues_json TEXT NOT NULL DEFAULT '[]',
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'system' CHECK (category IN ('system', 'report', 'video', 'user', 'content')),
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_demo INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'moderator' CHECK (role IN ('super_admin', 'content_manager', 'moderator')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS site_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics_daily (
  day_label TEXT PRIMARY KEY,
  views INTEGER NOT NULL DEFAULT 0,
  watch_minutes INTEGER NOT NULL DEFAULT 0,
  new_users INTEGER NOT NULL DEFAULT 0,
  new_movies INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 1
);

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

-- ==========================================
-- VISITOR INTELLIGENCE & USER INFO SYSTEM
-- ==========================================

CREATE TABLE IF NOT EXISTS visitors (
  id TEXT PRIMARY KEY,
  ip_address TEXT NOT NULL DEFAULT 'Unknown',
  logged_in_user_id TEXT NOT NULL DEFAULT '',
  first_visit_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_visit_at TEXT NOT NULL DEFAULT (datetime('now')),
  total_visits INTEGER NOT NULL DEFAULT 1,
  total_page_views INTEGER NOT NULL DEFAULT 0,
  total_downloads INTEGER NOT NULL DEFAULT 0,
  total_shares INTEGER NOT NULL DEFAULT 0,
  total_duration_seconds INTEGER NOT NULL DEFAULT 0,
  is_returning INTEGER NOT NULL DEFAULT 0,
  device_brand TEXT NOT NULL DEFAULT 'Unknown',
  device_model TEXT NOT NULL DEFAULT 'Unknown',
  device_type TEXT NOT NULL DEFAULT 'Unknown',
  os_name TEXT NOT NULL DEFAULT 'Unknown',
  os_version TEXT NOT NULL DEFAULT 'Unknown',
  browser_name TEXT NOT NULL DEFAULT 'Unknown',
  browser_version TEXT NOT NULL DEFAULT 'Unknown',
  user_agent TEXT NOT NULL DEFAULT 'Unknown',
  screen_resolution TEXT NOT NULL DEFAULT 'Unknown',
  country TEXT NOT NULL DEFAULT 'Unknown',
  country_code TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT 'Unknown',
  region TEXT NOT NULL DEFAULT 'Unknown',
  latitude REAL,
  longitude REAL,
  isp TEXT NOT NULL DEFAULT 'Unknown',
  connection_provider TEXT NOT NULL DEFAULT 'Unknown',
  network_info TEXT NOT NULL DEFAULT 'Unknown',
  asn TEXT NOT NULL DEFAULT '',
  is_vpn INTEGER NOT NULL DEFAULT 0,
  is_proxy INTEGER NOT NULL DEFAULT 0,
  is_tor INTEGER NOT NULL DEFAULT 0,
  is_hosting INTEGER NOT NULL DEFAULT 0,
  risk_score INTEGER NOT NULL DEFAULT 0,
  risk_flags TEXT NOT NULL DEFAULT '',
  is_bot INTEGER NOT NULL DEFAULT 0,
  bot_name TEXT NOT NULL DEFAULT '',
  is_local INTEGER NOT NULL DEFAULT 0,
  language TEXT NOT NULL DEFAULT 'Unknown',
  timezone TEXT NOT NULL DEFAULT 'Unknown',
  viewport TEXT NOT NULL DEFAULT 'Unknown',
  cpu_cores INTEGER,
  device_memory REAL,
  touch_points REAL,
  connection_type TEXT NOT NULL DEFAULT 'Unknown',
  downlink REAL,
  rtt INTEGER,
  save_data INTEGER NOT NULL DEFAULT 0,
  referrer TEXT NOT NULL DEFAULT '',
  landing_page TEXT NOT NULL DEFAULT '/',
  utm_source TEXT NOT NULL DEFAULT '',
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  utm_term TEXT NOT NULL DEFAULT '',
  utm_content TEXT NOT NULL DEFAULT '',
  total_searches INTEGER NOT NULL DEFAULT 0,
  total_watches INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT NOT NULL DEFAULT '',
  last_page_path TEXT NOT NULL DEFAULT '/',
  initial_referral_code TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS visitor_sessions (
  id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  ip_address TEXT NOT NULL DEFAULT 'Unknown',
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_heartbeat_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_heartbeat_ms INTEGER NOT NULL DEFAULT 0,
  ended_at TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  page_views INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  entry_page TEXT NOT NULL DEFAULT '/',
  referral_code TEXT NOT NULL DEFAULT '',
  device_type TEXT NOT NULL DEFAULT 'Unknown',
  country TEXT NOT NULL DEFAULT 'Unknown',
  FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS page_views (
  id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  page_path TEXT NOT NULL DEFAULT '/',
  page_title TEXT NOT NULL DEFAULT '',
  referrer TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE CASCADE,
  FOREIGN KEY (session_id) REFERENCES visitor_sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS download_events (
  id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL DEFAULT '',
  movie_id TEXT NOT NULL DEFAULT '',
  video_id TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL DEFAULT 'video/mp4',
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  bytes_sent INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated', 'completed', 'aborted', 'redirected')),
  source_page TEXT NOT NULL DEFAULT '/',
  ip_address TEXT NOT NULL DEFAULT 'Unknown',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS share_events (
  id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL DEFAULT '',
  movie_id TEXT NOT NULL DEFAULT '',
  referral_code TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL DEFAULT 'copy_link',
  target_url TEXT NOT NULL DEFAULT '/',
  clicks_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS referral_events (
  id TEXT PRIMARY KEY,
  referral_code TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL DEFAULT '',
  is_new_visitor INTEGER NOT NULL DEFAULT 1,
  converted INTEGER NOT NULL DEFAULT 0,
  landing_page TEXT NOT NULL DEFAULT '/',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS visitor_activity_logs (
  id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  page_path TEXT NOT NULL DEFAULT '/',
  detection_method TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS blocked_ips (
  id TEXT PRIMARY KEY,
  ip_address TEXT NOT NULL UNIQUE,
  reason TEXT NOT NULL DEFAULT '',
  blocked_by TEXT NOT NULL DEFAULT 'Owner Admin',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS homepage_sections (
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

CREATE INDEX IF NOT EXISTS idx_visitors_last_visit ON visitors(last_visit_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitors_ip ON visitors(ip_address);
CREATE INDEX IF NOT EXISTS idx_visitors_country ON visitors(country);
CREATE INDEX IF NOT EXISTS idx_visitors_brand ON visitors(device_brand);
CREATE INDEX IF NOT EXISTS idx_visitor_sessions_visitor ON visitor_sessions(visitor_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitor_sessions_active ON visitor_sessions(is_active, last_heartbeat_ms DESC);
CREATE INDEX IF NOT EXISTS idx_page_views_visitor ON page_views(visitor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_download_events_visitor ON download_events(visitor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_share_events_code ON share_events(referral_code);
CREATE INDEX IF NOT EXISTS idx_referral_events_code ON referral_events(referral_code);
CREATE INDEX IF NOT EXISTS idx_visitor_activity_visitor ON visitor_activity_logs(visitor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitor_activity_type ON visitor_activity_logs(event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_homepage_sections_order ON homepage_sections(is_active, sort_order ASC);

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
