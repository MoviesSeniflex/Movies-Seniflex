import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  type DbMovieRow,
  getAllSettingsMap,
  getDb,
  mapDbMovieToPublicMovie,
  safeJsonArray,
} from './db.ts';
import {
  hashPassword,
  probeVideoStreamUrl,
  sanitizeDisplayUrl,
  type SessionPayload,
  signSessionToken,
  verifyFirebaseIdToken,
  verifyPassword,
  verifySessionToken,
} from './security.ts';
import { lookupMovieMetadataBatch } from './movieLookup.ts';
import { registerVisitorAndSectionRoutes } from './visitorRoutes.ts';
import {
  buildRestoredMovieVideoRows,
  isLegacyDemoMovie,
  isRemovedLegacySection,
  normalizeCloudRuleType,
} from '../src/utils/catalogLogic.ts';
import {
  findMatchingDuplicateMovieIds,
  matchesHomepageSection,
  matchesMovieLinkFilter,
  summarizeMovieLinks,
} from '../src/utils/adminLogic.ts';

interface AuthedRequest extends Request {
  adminSession?: SessionPayload;
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function recordActivity(
  session: Pick<SessionPayload, 'sub' | 'name' | 'role'>,
  action: string,
  targetType: string,
  targetId: string,
  details: string
): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO activity_logs (id, actor_id, actor_name, actor_role, action, target_type, target_id, details)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(makeId('log'), session.sub, session.name, session.role, action, targetType, targetId, details);
}

const OWNER_ADMIN_EMAIL = (
  process.env.OWNER_ADMIN_EMAIL || 'aronoroy50255@gmail.com'
)
  .trim()
  .toLowerCase();

function isOwnerEmail(email: string | undefined | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === OWNER_ADMIN_EMAIL);
}

const FIREBASE_APPLET_CONFIG = (() => {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
    }
  } catch {
    // Ignore read error
  }
  return {};
})();

const FIREBASE_PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID?.trim() || String(FIREBASE_APPLET_CONFIG.projectId || '').trim();

const FIREBASE_DATABASE_ID =
  process.env.FIREBASE_DATABASE_ID?.trim() ||
  String(FIREBASE_APPLET_CONFIG.firestoreDatabaseId || '').trim() ||
  '(default)';

function requireAdminAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired admin session.' });
    return;
  }

  const db = getDb();
  const adminRow = db
    .prepare('SELECT id, name, email, role, status FROM admins WHERE id = ?')
    .get(payload.sub) as
    | { id: string; name: string; email: string; role: SessionPayload['role']; status: string }
    | undefined;

  if (!adminRow || adminRow.status !== 'active' || !isOwnerEmail(adminRow.email)) {
    res.status(403).json({ error: 'Access denied. Admin Panel is restricted to the site owner only.' });
    return;
  }

  req.adminSession = {
    sub: adminRow.id,
    name: adminRow.name,
    email: adminRow.email,
    role: adminRow.role,
    exp: payload.exp,
  };
  next();
}

function requireRole(allowedRoles: Array<SessionPayload['role']>) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.adminSession || !allowedRoles.includes(req.adminSession.role)) {
      res.status(403).json({
        error: `Access restricted. Required role: ${allowedRoles.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}

function syncMovieVideoHealth(movieId: string): void {
  const db = getDb();
  const videos = db
    .prepare('SELECT status, is_primary FROM movie_videos WHERE movie_id = ?')
    .all(movieId) as Array<{ status: string; is_primary: number }>;
  if (videos.length === 0) {
    db.prepare(`UPDATE movies SET video_status = 'pending', updated_at = datetime('now') WHERE id = ?`).run(movieId);
    return;
  }
  const hasAnyBroken = videos.some((v) => v.status === 'broken');
  const allActive = videos.every((v) => v.status === 'active');
  const nextStatus = allActive ? 'healthy' : hasAnyBroken ? 'broken' : 'pending';
  db.prepare(`UPDATE movies SET video_status = ?, updated_at = datetime('now') WHERE id = ?`).run(nextStatus, movieId);
}

export function createApiRouter(options: { onBlockedIpsChanged?: () => void } = {}): express.Router {
  const router = express.Router();
  const publicDirRoot = path.resolve(process.cwd(), 'public');

  // Ensure storefront and admin panel always receive live SQLite state without stale browser or proxy caching
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Live SSE subscribers + monotonic persisted version + in-memory pre-gzipped catalog cache
  const catalogSubscribers = new Set<Response>();
  let catalogVersion = (() => {
    try {
      const row = getDb()
        .prepare(`SELECT setting_value FROM site_settings WHERE setting_key = 'catalog_version'`)
        .get() as { setting_value?: string } | undefined;
      const parsed = Number(row?.setting_value);
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.max(parsed, Date.now());
      }
    } catch {
      // Ignore if DB not ready yet
    }
    return Date.now();
  })();
  let catalogUpdatedAt = Date.now();
  let catalogCache: {
    version: number;
    raw: Buffer;
    gzipped: Buffer;
  } | null = null;

  function notifyCatalogChanged(reason: string): void {
    catalogVersion = Math.max(catalogVersion + 1, Date.now());
    catalogUpdatedAt = Date.now();
    catalogCache = null;
    try {
      getDb()
        .prepare(
          `INSERT OR REPLACE INTO site_settings (setting_key, setting_value) VALUES ('catalog_version', ?)`
        )
        .run(String(catalogVersion));
    } catch {
      // Non-fatal; in-memory version still advances
    }
    const payload = `event: catalog-updated\ndata: ${JSON.stringify({
      type: 'catalog-updated',
      reason,
      version: catalogVersion,
      timestamp: catalogUpdatedAt,
    })}\n\n`;
    for (const client of catalogSubscribers) {
      try {
        client.write(payload);
        (client as Response & { flush?: () => void }).flush?.();
      } catch {
        catalogSubscribers.delete(client);
      }
    }
  }

  function detectAllowedImageMime(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | null {
    if (buf.length < 12) return null;
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return 'image/png';
    }
    // GIF: GIF87a / GIF89a
    if (
      buf[0] === 0x47 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x38 &&
      (buf[4] === 0x37 || buf[4] === 0x39) &&
      buf[5] === 0x61
    ) {
      return 'image/gif';
    }
    // WebP: RIFF....WEBP
    if (
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    ) {
      return 'image/webp';
    }
    return null;
  }

  function deleteMovieCascade(
    db: ReturnType<typeof getDb>,
    movieId: string,
    movieTitle?: string
  ): boolean {
    const existing = db
      .prepare('SELECT id, title FROM movies WHERE id = ?')
      .get(movieId) as { id: string; title: string } | undefined;
    if (!existing) return false;
    const cleanTitle = movieTitle || existing.title;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM movie_videos WHERE movie_id = ?').run(existing.id);
      db.prepare('DELETE FROM comments_reviews WHERE movie_id = ?').run(existing.id);
      db.prepare('DELETE FROM watch_history WHERE movie_id = ?').run(existing.id);
      db.prepare('DELETE FROM reports WHERE movie_id = ?').run(existing.id);
      db.prepare(
        `DELETE FROM notifications
         WHERE category IN ('report', 'content')
           AND (
             title = ?
             OR title = ?
             OR message LIKE ?
             OR message LIKE ?
           )`
      ).run(
        `User report: ${cleanTitle}`,
        `New viewer review on ${cleanTitle}`,
        `%on ${cleanTitle}.%`,
        `%on ${cleanTitle} %`
      );
      db.prepare('DELETE FROM movies WHERE id = ?').run(existing.id);
      db.exec('COMMIT');
      return true;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  function stripTagFromAllMovies(
    db: ReturnType<typeof getDb>,
    column: 'categories_json' | 'genres_json',
    tagName: string
  ): void {
    const targetLower = tagName.trim().toLowerCase();
    if (!targetLower) return;
    const rows = db
      .prepare(`SELECT id, ${column} AS jsonVal FROM movies`)
      .all() as Array<{ id: string; jsonVal: string }>;
    const updateStmt = db.prepare(
      `UPDATE movies SET ${column} = ?, updated_at = datetime('now') WHERE id = ?`
    );
    for (const row of rows) {
      const list = safeJsonArray<string>(row.jsonVal, []);
      const filtered = list.filter((entry) => entry.trim().toLowerCase() !== targetLower);
      if (filtered.length !== list.length) {
        updateStmt.run(JSON.stringify(filtered), row.id);
      }
    }
  }

  // ==========================================
  // PUBLIC CATALOG & STOREFRONT EVENTS
  // ==========================================

  router.get('/catalog/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(': connected\n\n');
    catalogSubscribers.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        catalogSubscribers.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      catalogSubscribers.delete(res);
    });
  });

  router.get('/catalog', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Vary', 'Accept-Encoding');

    if (!catalogCache || catalogCache.version !== catalogVersion) {
      const db = getDb();
      const movieRows = db
        .prepare(
          `SELECT * FROM movies WHERE publish_status = 'published' ORDER BY added_at DESC, created_at DESC, rowid DESC`
        )
        .all() as unknown as DbMovieRow[];

      const videoRows = db
        .prepare(`SELECT id, movie_id, source_name, mp4_url, hls_url, quality, download_url, is_primary FROM movie_videos ORDER BY is_primary DESC, created_at ASC`)
        .all() as Array<{
          id: string;
          movie_id: string;
          source_name: string;
          mp4_url: string;
          hls_url: string;
          quality: string;
          download_url: string;
          is_primary: number;
        }>;

      const videosByMovie = new Map<string, typeof videoRows>();
      for (const v of videoRows) {
        const arr = videosByMovie.get(v.movie_id) || [];
        arr.push(v);
        videosByMovie.set(v.movie_id, arr);
      }

      const movies = movieRows.map((row) =>
        mapDbMovieToPublicMovie(row, videosByMovie.get(row.id) || [])
      );

      const actors = db
        .prepare(
          `SELECT id, name, industry, avatar_url AS avatarUrl, accent_color AS accentColor, bio FROM actors`
        )
        .all();

      const categories = db
        .prepare(`SELECT id, name, slug, description, sort_order AS sortOrder FROM categories WHERE is_active = 1 ORDER BY sort_order ASC`)
        .all();

      const genres = db
        .prepare(`SELECT id, name, slug, description FROM genres WHERE is_active = 1 ORDER BY name ASC`)
        .all();

      const settings = getAllSettingsMap(db);

      const sectionRows = db
        .prepare(
          `SELECT id, title, subtitle, rule_type AS ruleType, rule_value AS ruleValue,
                  movie_ids_json AS movieIdsJson, sort_order AS sortOrder, is_active AS isActive
           FROM homepage_sections WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC`
        )
        .all() as Array<Record<string, unknown>>;
      const homepageSections = sectionRows.map((s) => ({
        id: String(s.id),
        title: String(s.title),
        subtitle: String(s.subtitle || ''),
        ruleType: String(s.ruleType || 'section'),
        ruleValue: String(s.ruleValue || ''),
        movieIds: safeJsonArray<string>(String(s.movieIdsJson || '[]'), []),
        sortOrder: Number(s.sortOrder || 0),
        isActive: Boolean(s.isActive),
      }));

      const adRows = db
        .prepare(
          `SELECT id, title, ad_type AS adType, target_url AS targetUrl, image_url AS imageUrl,
                  html_code AS htmlCode, duration_seconds AS durationSeconds, sort_order AS sortOrder,
                  is_active AS isActive, placements_json AS placementsJson
           FROM ads WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC`
        )
        .all() as Array<Record<string, unknown>>;
      const ads = adRows.map((a) => ({
        id: String(a.id),
        title: String(a.title || ''),
        adType: ['link', 'image', 'embed'].includes(String(a.adType)) ? String(a.adType) : 'link',
        targetUrl: String(a.targetUrl || ''),
        imageUrl: String(a.imageUrl || ''),
        htmlCode: String(a.htmlCode || ''),
        durationSeconds: Number(a.durationSeconds ?? 5),
        sortOrder: Number(a.sortOrder ?? 0),
        isActive: Boolean(a.isActive),
        placements: safeJsonArray<string>(String(a.placementsJson || '[]'), []),
      }));

      const raw = Buffer.from(
        JSON.stringify({
          movies,
          actors,
          categories,
          genres,
          homepageSections,
          ads,
          settings,
          version: catalogVersion,
          updatedAt: catalogUpdatedAt,
        }),
        'utf8'
      );
      const gzipped = zlib.gzipSync(raw, { level: 6 });
      catalogCache = { version: catalogVersion, raw, gzipped };
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (acceptEncoding.includes('gzip')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', String(catalogCache.gzipped.length));
      res.end(catalogCache.gzipped);
      return;
    }
    res.setHeader('Content-Length', String(catalogCache.raw.length));
    res.end(catalogCache.raw);
  });

  router.get('/catalog/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ version: catalogVersion, updatedAt: catalogUpdatedAt }));
  });

  // Public permanent image asset route served from SQLite cache with automatic permanent Cloud (Firestore) fallback
  router.get('/uploads/:id', async (req, res) => {
    const uploadId = String(req.params.id || '').trim().toLowerCase();
    if (!/^img-[a-f0-9]{12}$/.test(uploadId)) {
      res.status(404).end();
      return;
    }
    const db = getDb();
    let row = db
      .prepare('SELECT mime_type, data, byte_size FROM media_uploads WHERE id = ?')
      .get(uploadId) as
      | { mime_type: string; data: Uint8Array; byte_size: number }
      | undefined;

    if (!row && FIREBASE_PROJECT_ID) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const docUrl =
          `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}` +
          `/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/mediaAssets/${encodeURIComponent(uploadId)}`;
        const cloudResp = await fetch(docUrl, { signal: controller.signal });
        if (cloudResp.ok) {
          const payload = (await cloudResp.json()) as {
            fields?: {
              dataUrl?: { stringValue?: string };
              filename?: { stringValue?: string };
            };
          };
          const dataUrl = String(payload?.fields?.dataUrl?.stringValue || '');
          const match = dataUrl.match(
            /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i
          );
          if (match) {
            const buf = Buffer.from(match[2], 'base64');
            const verifiedMime = buf.length > 0 && buf.length <= 750000 ? detectAllowedImageMime(buf) : null;
            if (verifiedMime) {
              const safeName = String(payload?.fields?.filename?.stringValue || `${uploadId}.webp`)
                .replace(/[^a-zA-Z0-9._-]+/g, '_')
                .slice(0, 80);
              db.prepare(`
                INSERT OR IGNORE INTO media_uploads (id, mime_type, filename, data, byte_size)
                VALUES (?, ?, ?, ?, ?)
              `).run(uploadId, verifiedMime, safeName, buf, buf.length);
              row = { mime_type: verifiedMime, data: buf, byte_size: buf.length };
            }
          }
        }
      } catch {
        // Fall through to 404 cleanly if Cloud fetch fails or times out
      } finally {
        clearTimeout(timer);
      }
    }

    if (!row) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    const buffer = Buffer.from(row.data);
    res.setHeader('Content-Type', row.mime_type);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Pragma', 'public');
    res.end(buffer);
  });

  router.get('/public/reviews/:movieId', (req, res) => {
    const db = getDb();
    const reviews = db
      .prepare(
        `SELECT id, author_name AS authorName, rating, comment, created_at AS createdAt
         FROM comments_reviews WHERE movie_id = ? AND status = 'approved' ORDER BY created_at DESC`
      )
      .all(req.params.movieId);
    res.json({ reviews });
  });

  router.post('/public/watch-event', (req, res) => {
    const { movieId, durationMinutes = 5, progressPercent = 10, deviceType = 'Desktop' } = req.body || {};
    if (typeof movieId !== 'string' || !movieId.trim()) {
      res.status(400).json({ error: 'movieId is required.' });
      return;
    }
    const db = getDb();
    const movie = db.prepare('SELECT id FROM movies WHERE id = ?').get(movieId);
    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }
    const safeMinutes = Math.max(1, Math.min(300, Number(durationMinutes) || 5));
    const safeProgress = Math.max(1, Math.min(100, Number(progressPercent) || 10));
    const safeDevice = ['Desktop', 'Mobile', 'Tablet', 'Smart TV'].includes(deviceType)
      ? deviceType
      : 'Desktop';

    db.prepare(
      `UPDATE movies SET views_count = views_count + 1, watch_time_minutes = watch_time_minutes + ? WHERE id = ?`
    ).run(safeMinutes, movieId);

    db.prepare(
      `INSERT INTO watch_history (id, viewer_label, movie_id, duration_watched_minutes, progress_percent, device_type, is_demo)
       VALUES (?, 'Guest Viewer', ?, ?, ?, ?, 0)`
    ).run(makeId('wh'), movieId, safeMinutes, safeProgress, safeDevice);

    res.status(201).json({ ok: true });
  });

  router.post('/public/reports', (req, res) => {
    const { movieId, movieTitle, issues, reason, details = '', email = '' } = req.body || {};
    if (typeof movieId !== 'string' || !movieId.trim()) {
      res.status(400).json({ error: 'Movie ID is required.' });
      return;
    }

    const issuesList = Array.isArray(issues)
      ? issues
          .map((item) => String(item || '').trim())
          .filter(Boolean)
          .slice(0, 10)
      : [];
    const cleanDetails = String(details || '').trim().slice(0, 1000);
    const cleanEmail = typeof email === 'string' ? email.trim().slice(0, 160) : '';

    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Please provide a valid email address or leave it blank.' });
      return;
    }

    const fallbackReason =
      typeof reason === 'string' && reason.trim()
        ? reason.trim()
        : issuesList.length > 0
        ? issuesList.join(', ')
        : cleanDetails
        ? 'Other problem'
        : '';

    if (!fallbackReason) {
      res.status(400).json({ error: 'Please select at least one issue or describe your problem.' });
      return;
    }

    const db = getDb();
    const movie = db.prepare('SELECT id, title FROM movies WHERE id = ?').get(movieId) as
      | { id: string; title: string }
      | undefined;
    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }

    const reportId = makeId('rep');
    const cleanTitle = typeof movieTitle === 'string' && movieTitle.trim() ? movieTitle.trim() : movie.title;
    const reporterLabel = cleanEmail || 'Public Viewer';

    db.prepare(
      `INSERT INTO reports (
         id, movie_id, movie_title, reporter_label, reporter_email, issues_json, reason, details, status, is_demo
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', 0)`
    ).run(
      reportId,
      movie.id,
      cleanTitle,
      reporterLabel,
      cleanEmail,
      JSON.stringify(issuesList),
      fallbackReason.slice(0, 240),
      cleanDetails
    );

    const notifSummary = [fallbackReason.slice(0, 100), cleanDetails.slice(0, 80)]
      .filter(Boolean)
      .join(' — ');

    db.prepare(
      `INSERT INTO notifications (id, title, message, category, is_read, is_demo)
       VALUES (?, ?, ?, 'report', 0, 0)`
    ).run(
      makeId('not'),
      `User report: ${cleanTitle}`,
      notifSummary || 'New user issue report submitted.'
    );

    res.status(201).json({ id: reportId, ok: true });
  });

  router.post('/public/content-requests', (req, res) => {
    const { title, language = '', year = '', details = '', email = '' } = req.body || {};
    const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 160) : '';
    if (!cleanTitle) {
      res.status(400).json({ error: 'Please enter the movie or show title.' });
      return;
    }

    const cleanLanguage = typeof language === 'string' ? language.trim().slice(0, 60) : '';
    const cleanYear = typeof year === 'string' || typeof year === 'number' ? String(year).trim().slice(0, 10) : '';
    const cleanDetails = typeof details === 'string' ? details.trim().slice(0, 600) : '';
    const cleanEmail = typeof email === 'string' ? email.trim().slice(0, 160) : '';

    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Please provide a valid email address or leave it blank.' });
      return;
    }

    const parts = [
      cleanYear ? `Year: ${cleanYear}` : '',
      cleanLanguage ? `Language: ${cleanLanguage}` : '',
      cleanEmail ? `From: ${cleanEmail}` : '',
      cleanDetails ? `Note: ${cleanDetails}` : '',
    ].filter(Boolean);

    const notificationId = makeId('not');
    const db = getDb();
    db.prepare(
      `INSERT INTO notifications (id, title, message, category, is_read, is_demo)
       VALUES (?, ?, ?, 'content', 0, 0)`
    ).run(
      notificationId,
      `Content request: ${cleanTitle}`,
      parts.length > 0 ? parts.join(' · ') : 'Visitor requested this title from empty search results.'
    );

    res.status(201).json({ id: notificationId, ok: true });
  });

  router.post('/public/reviews', (req, res) => {
    const { movieId, authorName, rating, comment } = req.body || {};
    if (
      typeof movieId !== 'string' ||
      typeof authorName !== 'string' ||
      !authorName.trim() ||
      typeof comment !== 'string' ||
      !comment.trim()
    ) {
      res.status(400).json({ error: 'Author name and review comment are required.' });
      return;
    }
    const db = getDb();
    const movie = db.prepare('SELECT id, title FROM movies WHERE id = ?').get(movieId) as
      | { id: string; title: string }
      | undefined;
    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }
    const safeRating = Math.max(1, Math.min(5, Math.round(Number(rating) || 5)));
    const reviewId = makeId('rev');
    db.prepare(
      `INSERT INTO comments_reviews (id, movie_id, author_name, rating, comment, status, is_demo)
       VALUES (?, ?, ?, ?, ?, 'pending', 0)`
    ).run(reviewId, movie.id, authorName.trim().slice(0, 80), safeRating, comment.trim().slice(0, 600));

    db.prepare(
      `INSERT INTO notifications (id, title, message, category, is_read, is_demo)
       VALUES (?, ?, ?, 'content', 0, 0)`
    ).run(
      makeId('not'),
      `New viewer review on ${movie.title}`,
      `${authorName.trim()} submitted a ${safeRating}-star review awaiting moderation.`
    );

    res.status(201).json({ id: reviewId, ok: true });
  });

  // ==========================================
  // ADMIN AUTHENTICATION & BOOTSTRAP
  // ==========================================

  router.get('/admin/auth/status', (req: AuthedRequest, res) => {
    const db = getDb();
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM admins').get() as { cnt: number };
    const needsSetup = countRow.cnt === 0;

    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.json({ needsSetup, authenticated: false, admin: null });
      return;
    }
    const payload = verifySessionToken(authHeader.slice(7).trim());
    if (!payload) {
      res.json({ needsSetup, authenticated: false, admin: null });
      return;
    }
    const adminRow = db
      .prepare('SELECT id, name, email, role, status, last_login_at AS lastLoginAt FROM admins WHERE id = ?')
      .get(payload.sub) as
      | { id: string; name: string; email: string; role: SessionPayload['role']; status: string; lastLoginAt: string }
      | undefined;

    if (!adminRow || adminRow.status !== 'active' || !isOwnerEmail(adminRow.email)) {
      res.json({ needsSetup, authenticated: false, admin: null });
      return;
    }

    res.json({
      needsSetup,
      authenticated: true,
      admin: adminRow,
    });
  });

  router.post('/admin/auth/setup', (req, res) => {
    const db = getDb();
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM admins').get() as { cnt: number };
    if (countRow.cnt > 0) {
      res.status(409).json({ error: 'Admin account already initialized. Please sign in.' });
      return;
    }

    const { name, email, password } = req.body || {};
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof email !== 'string' ||
      !email.includes('@') ||
      typeof password !== 'string' ||
      password.length < 6
    ) {
      res.status(400).json({
        error: 'Provide your full name, a valid email address, and a password of at least 6 characters.',
      });
      return;
    }

    const adminId = makeId('adm');
    const normalizedEmail = email.trim().toLowerCase();
    if (!isOwnerEmail(normalizedEmail)) {
      res.status(403).json({
        error: 'Access denied. Only the authorized site owner can initialize the Admin Panel.',
      });
      return;
    }
    const cleanName = name.trim();
    const passwordHash = hashPassword(password);

    db.prepare(`
      INSERT INTO admins (id, name, email, password_hash, role, status, last_login_at)
      VALUES (?, ?, ?, ?, 'super_admin', 'active', datetime('now'))
    `).run(adminId, cleanName, normalizedEmail, passwordHash);

    const token = signSessionToken({
      sub: adminId,
      email: normalizedEmail,
      name: cleanName,
      role: 'super_admin',
    });

    recordActivity(
      { sub: adminId, name: cleanName, role: 'super_admin' },
      'Initialized Super Admin account',
      'admin',
      adminId,
      `First-run setup completed for ${normalizedEmail}`
    );

    res.status(201).json({
      token,
      admin: {
        id: adminId,
        name: cleanName,
        email: normalizedEmail,
        role: 'super_admin',
        status: 'active',
      },
    });
  });

  router.post('/admin/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!isOwnerEmail(normalizedEmail)) {
      res.status(403).json({
        error: 'Access denied. Only the site owner can sign in to the Admin Panel.',
      });
      return;
    }

    const db = getDb();
    const adminRow = db
      .prepare('SELECT id, name, email, password_hash, role, status FROM admins WHERE email = ?')
      .get(normalizedEmail) as
      | {
          id: string;
          name: string;
          email: string;
          password_hash: string;
          role: SessionPayload['role'];
          status: string;
        }
      | undefined;

    if (!adminRow) {
      res.status(401).json({
        error: 'No password account is registered yet on this server. Please click "Continue with Google" to sign in.',
      });
      return;
    }

    if (!verifyPassword(password, adminRow.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (adminRow.status !== 'active' || !isOwnerEmail(adminRow.email)) {
      res.status(403).json({ error: 'This admin account is disabled or restricted.' });
      return;
    }

    db.prepare(`UPDATE admins SET last_login_at = datetime('now') WHERE id = ?`).run(adminRow.id);

    const token = signSessionToken({
      sub: adminRow.id,
      email: adminRow.email,
      name: adminRow.name,
      role: adminRow.role,
    });

    recordActivity(
      { sub: adminRow.id, name: adminRow.name, role: adminRow.role },
      'Signed in to Admin Panel',
      'session',
      adminRow.id,
      `Authenticated via password`
    );

    res.json({
      token,
      admin: {
        id: adminRow.id,
        name: adminRow.name,
        email: adminRow.email,
        role: adminRow.role,
        status: adminRow.status,
      },
    });
  });

  router.post('/admin/auth/google', async (req, res) => {
    const { idToken } = req.body || {};
    if (typeof idToken !== 'string' || !idToken.trim()) {
      res.status(400).json({ error: 'Google ID token is required.' });
      return;
    }

    try {
      const verified = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      if (!verified.emailVerified || !isOwnerEmail(verified.email)) {
        res.status(403).json({
          error: 'Access denied. Please sign in with the verified site owner Google account.',
        });
        return;
      }

      const db = getDb();
      let adminRow = db
        .prepare('SELECT id, name, email, role, status FROM admins WHERE LOWER(email) = ?')
        .get(verified.email) as
        | {
            id: string;
            name: string;
            email: string;
            role: SessionPayload['role'];
            status: string;
          }
        | undefined;

      if (!adminRow) {
        const adminId = makeId('adm');
        const randomHash = hashPassword(crypto.randomBytes(32).toString('hex'));
        db.prepare(`
          INSERT INTO admins (id, name, email, password_hash, role, status, last_login_at)
          VALUES (?, ?, ?, ?, 'super_admin', 'active', datetime('now'))
        `).run(adminId, verified.name, verified.email, randomHash);
        adminRow = {
          id: adminId,
          name: verified.name,
          email: verified.email,
          role: 'super_admin',
          status: 'active',
        };
      } else {
        if (adminRow.status !== 'active') {
          res.status(403).json({ error: 'This admin account is disabled.' });
          return;
        }
        db.prepare(`UPDATE admins SET last_login_at = datetime('now'), name = COALESCE(NULLIF(name, ''), ?) WHERE id = ?`).run(
          verified.name,
          adminRow.id
        );
      }

      const token = signSessionToken({
        sub: adminRow.id,
        email: adminRow.email,
        name: adminRow.name,
        role: adminRow.role,
      });

      recordActivity(
        { sub: adminRow.id, name: adminRow.name, role: adminRow.role },
        'Signed in with Google',
        'session',
        adminRow.id,
        `Authenticated via verified Google Sign-In (${verified.email})`
      );

      res.json({
        token,
        admin: {
          id: adminRow.id,
          name: adminRow.name,
          email: adminRow.email,
          role: adminRow.role,
          status: adminRow.status,
        },
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to verify Google Sign-In token.',
      });
    }
  });

  router.post('/admin/auth/logout', requireAdminAuth, (req: AuthedRequest, res) => {
    if (req.adminSession) {
      recordActivity(
        req.adminSession,
        'Signed out of Admin Panel',
        'session',
        req.adminSession.sub,
        'Session terminated'
      );
    }
    res.json({ ok: true });
  });

  // All routes below require authenticated active admin session
  router.use('/admin', requireAdminAuth);

  // Restore local ephemeral SQLite catalog from permanent Cloud (Firestore) snapshot
  router.post(
    '/admin/sync/restore-from-cloud',
    requireRole(['super_admin', 'content_manager']),
    (req: AuthedRequest, res) => {
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const moviesInput = Array.isArray(body.movies) ? body.movies : [];
      const sectionsInput = Array.isArray(body.sections) ? body.sections : [];
      const actorsInput = Array.isArray(body.actors) ? body.actors : [];
      const categoriesInput = Array.isArray(body.categories) ? body.categories : [];
      const genresInput = Array.isArray(body.genres) ? body.genres : [];
      const adsInput = Array.isArray(body.ads) ? body.ads : [];
      const settingsInput =
        body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)
          ? (body.settings as Record<string, unknown>)
          : {};

      const allowedSettingKeys = new Set([
        'site_name',
        'site_tagline',
        'site_logo',
        'site_favicon',
        'site_description',
        'theme_accent',
        'theme_secondary',
        'homepage_hero_title',
        'homepage_featured_enabled',
        'social_youtube',
        'social_github',
        'social_instagram',
        'social_facebook',
        'social_telegram',
        'social_email',
        'social_linkedin',
        'seo_keywords',
        'seo_og_image',
        'maintenance_mode',
        'maintenance_message',
        'ads_enabled',
        'ads_interval_seconds',
        'ads_initial_delay_seconds',
        'ads_max_per_session',
        'ads_placements',
      ]);

      const toCleanStringList = (raw: unknown, fallback: string[], maxLen = 40): string[] => {
        if (!Array.isArray(raw)) return fallback;
        const list = raw
          .map((item) => String(item ?? '').trim().slice(0, 120))
          .filter((item) => item.length > 0)
          .slice(0, maxLen);
        return list.length > 0 ? list : fallback;
      };

      const toSafeCloudId = (raw: unknown, prefix: string, idx: number): string => {
        const cleaned = String(raw ?? '')
          .trim()
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 120);
        return cleaned.length >= 2 ? cleaned : `${prefix}-${idx + 1}`;
      };

      const db = getDb();
      const restored = {
        movies: 0,
        sections: 0,
        actors: 0,
        categories: 0,
        genres: 0,
        settings: 0,
        ads: 0,
      };

      db.exec('BEGIN IMMEDIATE');
      try {
        // 1. Movies & idempotent video rows
        const selectSlugOwner = db.prepare('SELECT id FROM movies WHERE slug = ?');
        const upsertMovie = db.prepare(`
          INSERT INTO movies (
            id, title, original_title, slug, language_label, release_year, released_date,
            duration, country, director, quality, poster_url, backdrop_url, imdb_rating,
            description, sections_json, categories_json, genres_json, cast_json,
            is_featured, publish_status, video_status, views_count, watch_time_minutes,
            added_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'healthy', 0, 0, ?, ?, datetime('now'))
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            original_title = excluded.original_title,
            language_label = excluded.language_label,
            release_year = excluded.release_year,
            released_date = excluded.released_date,
            duration = excluded.duration,
            quality = excluded.quality,
            poster_url = excluded.poster_url,
            backdrop_url = excluded.backdrop_url,
            imdb_rating = excluded.imdb_rating,
            description = excluded.description,
            sections_json = excluded.sections_json,
            categories_json = excluded.categories_json,
            genres_json = excluded.genres_json,
            cast_json = excluded.cast_json,
            publish_status = excluded.publish_status,
            added_at = excluded.added_at,
            updated_at = datetime('now')
        `);

        const selectExistingVideoIds = db.prepare('SELECT id FROM movie_videos WHERE movie_id = ?');
        const deleteVideoById = db.prepare('DELETE FROM movie_videos WHERE id = ?');
        const upsertVideo = db.prepare(`
          INSERT INTO movie_videos (
            id, movie_id, source_name, mp4_url, hls_url, quality,
            subtitle_url, download_url, provider, status, is_primary
          ) VALUES (?, ?, ?, ?, ?, ?, '', ?, 'Seniflex Cloud', 'active', ?)
          ON CONFLICT(id) DO UPDATE SET
            movie_id = excluded.movie_id,
            source_name = excluded.source_name,
            mp4_url = excluded.mp4_url,
            hls_url = excluded.hls_url,
            quality = excluded.quality,
            download_url = excluded.download_url,
            status = 'active',
            is_primary = excluded.is_primary
        `);

        moviesInput.slice(0, 500).forEach((raw, idx) => {
          if (!raw || typeof raw !== 'object') return;
          const m = raw as Record<string, unknown>;
          const movieId = toSafeCloudId(m.id ?? m.movieId, 'mov', idx);
          const rawPoster = String(m.posterUrl || '').trim();
          if (isLegacyDemoMovie(movieId, rawPoster)) return;

          const title = String(m.title || '').trim().slice(0, 200);
          if (!title) return;

          const posterUrl = sanitizeDisplayUrl(rawPoster);
          const backdropUrl = sanitizeDisplayUrl(String(m.backdropUrl || '')) || posterUrl;
          const yearRaw = Math.round(Number(m.year ?? m.releaseYear) || new Date().getFullYear());
          const releaseYear = Math.max(1900, Math.min(2100, yearRaw));
          const quality = ['HD', 'HD-CAM', 'CAM'].includes(String(m.quality || '').toUpperCase())
            ? String(m.quality).toUpperCase()
            : 'HD';
          const publishStatus = m.publishStatus === 'draft' ? 'draft' : 'published';
          const addedAt = Math.max(
            0,
            Math.min(
              99999999,
              Math.round(
                Number(m.addedAt) ||
                  Number(new Date().toISOString().slice(0, 10).replace(/-/g, ''))
              )
            )
          );
          const createdRaw = String(m.createdAt || '').trim();
          const createdAt =
            createdRaw && !Number.isNaN(Date.parse(createdRaw))
              ? new Date(createdRaw).toISOString().replace('T', ' ').slice(0, 19)
              : new Date().toISOString().replace('T', ' ').slice(0, 19);

          const baseSlug = slugify(title) || movieId;
          const slugOwner = selectSlugOwner.get(baseSlug) as { id: string } | undefined;
          const finalSlug =
            slugOwner && slugOwner.id !== movieId
              ? `${baseSlug.slice(0, 72)}-${movieId.slice(-6)}`
              : baseSlug;

          const imdbRating =
            typeof m.rating === 'number' && Number.isFinite(m.rating)
              ? Math.max(0, Math.min(10, m.rating))
              : null;

          upsertMovie.run(
            movieId,
            title,
            title,
            finalSlug,
            String(m.languageLabel || '').trim().slice(0, 100),
            releaseYear,
            String(m.releasedDate || '').trim().slice(0, 60),
            String(m.duration || '2h 15m').trim().slice(0, 60),
            String(m.country || 'India').trim().slice(0, 80),
            String(m.director || '').trim().slice(0, 120),
            quality,
            posterUrl,
            backdropUrl,
            imdbRating,
            String(m.synopsis ?? m.description ?? '').trim().slice(0, 2500),
            JSON.stringify(toCleanStringList(m.sections, ['recently-added'], 20)),
            JSON.stringify(toCleanStringList(m.categories, ['Movies'], 20)),
            JSON.stringify(toCleanStringList(m.genres, ['Drama'], 20)),
            JSON.stringify(toCleanStringList(m.cast, [], 40)),
            publishStatus,
            addedAt,
            createdAt
          );

          const serversObj =
            m.servers && typeof m.servers === 'object' ? (m.servers as Record<string, unknown>) : {};
          const rawDl = Array.isArray(m.downloadLinks) ? m.downloadLinks : [];
          const normalizedDl = rawDl
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            .map((item) => ({
              videoId: String(item.videoId || '').trim(),
              label: String(item.label || '').trim().slice(0, 120),
              quality: String(item.quality || '').trim(),
              url: sanitizeDisplayUrl(String(item.url || '')),
            }))
            .filter((d) => d.url.length > 0);

          const videoRows = buildRestoredMovieVideoRows({
            movieId,
            server1: sanitizeDisplayUrl(String(serversObj.server1 ?? m.server1 ?? '')),
            server2: sanitizeDisplayUrl(String(serversObj.server2 ?? m.server2 ?? '')),
            server3: sanitizeDisplayUrl(String(serversObj.server3 ?? m.server3 ?? '')),
            downloadLinks: normalizedDl,
          });

          const keepIds = new Set<string>();
          for (const vr of videoRows) {
            keepIds.add(vr.id);
            upsertVideo.run(
              vr.id,
              movieId,
              vr.sourceName,
              vr.mp4Url,
              vr.hlsUrl,
              vr.quality,
              vr.downloadUrl,
              vr.isPrimary
            );
          }

          const existingVids = selectExistingVideoIds.all(movieId) as Array<{ id: string }>;
          for (const ev of existingVids) {
            if (!keepIds.has(ev.id)) {
              deleteVideoById.run(ev.id);
            }
          }

          restored.movies += 1;
        });

        // 2. Homepage sections
        const upsertSection = db.prepare(`
          INSERT INTO homepage_sections (
            id, title, subtitle, rule_type, rule_value, movie_ids_json, sort_order, is_active, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            subtitle = excluded.subtitle,
            rule_type = excluded.rule_type,
            rule_value = excluded.rule_value,
            movie_ids_json = excluded.movie_ids_json,
            sort_order = excluded.sort_order,
            is_active = excluded.is_active,
            updated_at = datetime('now')
        `);
        sectionsInput.slice(0, 100).forEach((raw, idx) => {
          if (!raw || typeof raw !== 'object') return;
          const s = raw as Record<string, unknown>;
          const sectionId = toSafeCloudId(s.id ?? s.sectionId, 'sec', idx);
          if (isRemovedLegacySection(sectionId)) return;
          const title = String(s.title || '').trim().slice(0, 120);
          if (!title) return;
          upsertSection.run(
            sectionId,
            title,
            String(s.subtitle || '').trim().slice(0, 200),
            normalizeCloudRuleType(s.ruleType),
            String(s.ruleValue || '').trim().slice(0, 120),
            JSON.stringify(toCleanStringList(s.movieIds, [], 100)),
            Math.max(0, Math.min(10000, Math.round(Number(s.sortOrder) || 0))),
            s.isActive === false ? 0 : 1
          );
          restored.sections += 1;
        });

        // 3. Categories (avoid UNIQUE name/slug collisions)
        const selectCatByNameOrSlug = db.prepare('SELECT id FROM categories WHERE name = ? OR slug = ?');
        const upsertCategory = db.prepare(`
          INSERT INTO categories (id, name, slug, description, sort_order, is_active)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            slug = excluded.slug,
            description = excluded.description,
            sort_order = excluded.sort_order,
            is_active = excluded.is_active
        `);
        const updateCategoryById = db.prepare(`
          UPDATE categories SET description = ?, sort_order = ?, is_active = ? WHERE id = ?
        `);
        categoriesInput.slice(0, 100).forEach((raw, idx) => {
          if (!raw || typeof raw !== 'object') return;
          const c = raw as Record<string, unknown>;
          const catId = toSafeCloudId(c.id ?? c.categoryId, 'cat', idx);
          const name = String(c.name || '').trim().slice(0, 80);
          if (!name) return;
          const slug = slugify(String(c.slug || name)) || catId;
          const description = String(c.description || '').trim().slice(0, 240);
          const sortOrder = Math.max(0, Math.min(10000, Math.round(Number(c.sortOrder) || 0)));
          const isActive = c.isActive === false ? 0 : 1;

          const conflict = selectCatByNameOrSlug.get(name, slug) as { id: string } | undefined;
          if (conflict && conflict.id !== catId) {
            updateCategoryById.run(description, sortOrder, isActive, conflict.id);
          } else {
            upsertCategory.run(catId, name, slug, description, sortOrder, isActive);
          }
          restored.categories += 1;
        });

        // 4. Genres (avoid UNIQUE name/slug collisions)
        const selectGenreByNameOrSlug = db.prepare('SELECT id FROM genres WHERE name = ? OR slug = ?');
        const upsertGenre = db.prepare(`
          INSERT INTO genres (id, name, slug, description, is_active)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            slug = excluded.slug,
            description = excluded.description,
            is_active = excluded.is_active
        `);
        const updateGenreById = db.prepare(`
          UPDATE genres SET description = ?, is_active = ? WHERE id = ?
        `);
        genresInput.slice(0, 100).forEach((raw, idx) => {
          if (!raw || typeof raw !== 'object') return;
          const g = raw as Record<string, unknown>;
          const genreId = toSafeCloudId(g.id ?? g.genreId, 'gen', idx);
          const name = String(g.name || '').trim().slice(0, 80);
          if (!name) return;
          const slug = slugify(String(g.slug || name)) || genreId;
          const description = String(g.description || '').trim().slice(0, 240);
          const isActive = g.isActive === false ? 0 : 1;

          const conflict = selectGenreByNameOrSlug.get(name, slug) as { id: string } | undefined;
          if (conflict && conflict.id !== genreId) {
            updateGenreById.run(description, isActive, conflict.id);
          } else {
            upsertGenre.run(genreId, name, slug, description, isActive);
          }
          restored.genres += 1;
        });

        // 5. Actors
        const upsertActor = db.prepare(`
          INSERT INTO actors (id, name, industry, avatar_url, accent_color, bio)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            industry = excluded.industry,
            avatar_url = excluded.avatar_url,
            accent_color = excluded.accent_color,
            bio = excluded.bio
        `);
        actorsInput.slice(0, 200).forEach((raw, idx) => {
          if (!raw || typeof raw !== 'object') return;
          const a = raw as Record<string, unknown>;
          const actorId = toSafeCloudId(a.id ?? a.actorId, 'actor', idx);
          const name = String(a.name || '').trim().slice(0, 120);
          if (!name) return;
          upsertActor.run(
            actorId,
            name,
            a.industry === 'south' ? 'south' : 'bollywood',
            sanitizeDisplayUrl(String(a.avatarUrl || '')),
            String(a.accentColor || '#14b8a6').trim().slice(0, 40),
            String(a.bio || '').trim().slice(0, 1000)
          );
          restored.actors += 1;
        });

        // 6. Allowlisted public site settings
        const upsertSetting = db.prepare(`
          INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?)
          ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value
        `);
        for (const [key, rawVal] of Object.entries(settingsInput)) {
          if (!allowedSettingKeys.has(key)) continue;
          let val = String(rawVal ?? '').trim().slice(0, 1000);
          if (key.startsWith('social_') && key !== 'social_email') {
            val = sanitizeDisplayUrl(val);
          }
          upsertSetting.run(key, val);
          restored.settings += 1;
        }

        // 7. Ads restored from Cloud
        const upsertAd = db.prepare(`
          INSERT INTO ads (id, title, ad_type, target_url, image_url, html_code, duration_seconds, sort_order, is_active, placements_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            ad_type = excluded.ad_type,
            target_url = excluded.target_url,
            image_url = excluded.image_url,
            html_code = excluded.html_code,
            duration_seconds = excluded.duration_seconds,
            sort_order = excluded.sort_order,
            is_active = excluded.is_active,
            placements_json = excluded.placements_json,
            updated_at = datetime('now')
        `);
        adsInput.slice(0, 100).forEach((raw, idx) => {
          if (!raw || typeof raw !== 'object') return;
          const a = raw as Record<string, unknown>;
          const adId = toSafeCloudId(a.id ?? a.adId, 'ad', idx);
          const title = String(a.title || '').trim().slice(0, 120);
          if (!title) return;
          const adType = ['link', 'image', 'embed'].includes(String(a.adType)) ? String(a.adType) : 'link';
          upsertAd.run(
            adId,
            title,
            adType,
            sanitizeDisplayUrl(String(a.targetUrl || '')),
            sanitizeDisplayUrl(String(a.imageUrl || '')),
            String(a.htmlCode || '').slice(0, 10000),
            Math.max(0, Math.min(120, Math.round(Number(a.durationSeconds ?? 5)))),
            Math.max(0, Math.min(10000, Math.round(Number(a.sortOrder ?? idx)))),
            a.isActive === false ? 0 : 1,
            JSON.stringify(toCleanStringList(a.placements, [], 15))
          );
          restored.ads += 1;
        });

        // Remove removed legacy section if somehow present
        db.prepare(`DELETE FROM homepage_sections WHERE id = 'music-all-band'`).run();

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        console.error('Failed restoring catalog from Cloud:', err);
        res.status(500).json({ error: 'Unable to restore catalog from Cloud.' });
        return;
      }

      notifyCatalogChanged('cloud-restored');
      res.json({ ok: true, restored });
    }
  );

  // ==========================================
  // 1. DASHBOARD OVERVIEW
  // ==========================================

  router.get('/admin/dashboard', (_req, res) => {
    const db = getDb();

    const movieStats = db
      .prepare(`
        SELECT
          COUNT(*) AS totalMovies,
          SUM(CASE WHEN publish_status = 'published' THEN 1 ELSE 0 END) AS publishedMovies,
          SUM(CASE WHEN publish_status = 'draft' THEN 1 ELSE 0 END) AS draftMovies,
          SUM(views_count) AS totalMovieViews,
          SUM(watch_time_minutes) AS totalMovieWatchMinutes
        FROM movies
      `)
      .get() as {
        totalMovies: number;
        publishedMovies: number;
        draftMovies: number;
        totalMovieViews: number;
        totalMovieWatchMinutes: number;
      };

    const recentMoviesRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM movies WHERE added_at >= 20260401`)
      .get() as { cnt: number };

    const brokenLinksRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM movie_videos WHERE status = 'broken'`)
      .get() as { cnt: number };

    const userBreakdown = db
      .prepare(`
        SELECT
          SUM(CASE WHEN is_demo = 0 THEN 1 ELSE 0 END) AS realUsers,
          SUM(CASE WHEN is_demo = 1 THEN 1 ELSE 0 END) AS demoUsers
        FROM users
      `)
      .get() as { realUsers: number; demoUsers: number };

    const historyBreakdown = db
      .prepare(`
        SELECT
          SUM(CASE WHEN is_demo = 0 THEN 1 ELSE 0 END) AS liveViews,
          COALESCE(SUM(CASE WHEN is_demo = 0 THEN duration_watched_minutes ELSE 0 END), 0) AS liveWatchMinutes,
          SUM(CASE WHEN is_demo = 1 THEN 1 ELSE 0 END) AS demoEvents,
          COALESCE(SUM(CASE WHEN is_demo = 1 THEN duration_watched_minutes ELSE 0 END), 0) AS demoWatchMinutes
        FROM watch_history
      `)
      .get() as {
        liveViews: number;
        liveWatchMinutes: number;
        demoEvents: number;
        demoWatchMinutes: number;
      };

    const openReportsRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM reports WHERE status = 'open'`)
      .get() as { cnt: number };
    const unreadNotifsRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM notifications WHERE is_read = 0`)
      .get() as { cnt: number };

    const growthChart = db
      .prepare(
        `SELECT day_label AS label, views, watch_minutes AS watchMinutes, new_users AS newUsers, new_movies AS newMovies, is_demo AS isDemo
         FROM analytics_daily ORDER BY sort_order ASC`
      )
      .all();

    const popularMovies = db
      .prepare(
        `SELECT id, title, poster_url AS posterUrl, release_year AS releaseYear, quality, views_count AS viewsCount, publish_status AS publishStatus
         FROM movies ORDER BY views_count DESC LIMIT 6`
      )
      .all();

    const recentAdminActivity = db
      .prepare(
        `SELECT id, actor_name AS actorName, actor_role AS actorRole, action, target_type AS targetType, details, created_at AS createdAt
         FROM activity_logs ORDER BY created_at DESC LIMIT 8`
      )
      .all();

    const recentUserActivity = db
      .prepare(
        `SELECT wh.id, wh.viewer_label AS viewerLabel, wh.duration_watched_minutes AS durationMinutes,
                wh.progress_percent AS progressPercent, wh.device_type AS deviceType, wh.watched_at AS watchedAt,
                wh.is_demo AS isDemo, m.title AS movieTitle
         FROM watch_history wh
         JOIN movies m ON m.id = wh.movie_id
         ORDER BY wh.watched_at DESC LIMIT 8`
      )
      .all();

    res.json({
      live: {
        totalMovies: movieStats.totalMovies || 0,
        publishedMovies: movieStats.publishedMovies || 0,
        draftMovies: movieStats.draftMovies || 0,
        realUsers: userBreakdown.realUsers || 0,
        liveWatchEvents: historyBreakdown.liveViews || 0,
        liveWatchMinutes: historyBreakdown.liveWatchMinutes || 0,
        brokenVideoLinks: brokenLinksRow.cnt || 0,
        recentlyAddedMovies: recentMoviesRow.cnt || 0,
        openReports: openReportsRow.cnt || 0,
        unreadNotifications: unreadNotifsRow.cnt || 0,
      },
      demo: {
        demoUsers: userBreakdown.demoUsers || 0,
        catalogBaselineViews: movieStats.totalMovieViews || 0,
        catalogBaselineWatchHours: Math.round((movieStats.totalMovieWatchMinutes || 0) / 60),
      },
      growthChart,
      popularMovies,
      recentAdminActivity,
      recentUserActivity,
    });
  });

  // ==========================================
  // 2. MOVIE MANAGEMENT & ADD/EDIT
  // ==========================================

  const loadAdminMovieItemsByIds = (
    db: ReturnType<typeof getDb>,
    movieIds: string[]
  ) => {
    const cleanIds = Array.from(new Set(movieIds.map((id) => String(id || '').trim()).filter(Boolean)));
    if (cleanIds.length === 0) return [];
    const items = [];
    const chunkSize = 200;
    for (let i = 0; i < cleanIds.length; i += chunkSize) {
      const chunk = cleanIds.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const rows = db
        .prepare(`SELECT * FROM movies WHERE id IN (${placeholders})`)
        .all(...chunk) as unknown as DbMovieRow[];
      const videoRows = db
        .prepare(`SELECT * FROM movie_videos WHERE movie_id IN (${placeholders}) ORDER BY is_primary DESC, created_at ASC`)
        .all(...chunk) as Array<{
          id: string;
          movie_id: string;
          source_name: string;
          mp4_url: string;
          hls_url: string;
          quality: string;
          subtitle_url: string;
          download_url: string;
          provider: string;
          status: string;
          is_primary: number;
        }>;
      const videosByMovie = new Map<string, typeof videoRows>();
      for (const v of videoRows) {
        const list = videosByMovie.get(v.movie_id) || [];
        list.push(v);
        videosByMovie.set(v.movie_id, list);
      }
      for (const row of rows) {
        items.push({
          id: row.id,
          title: row.title,
          originalTitle: row.original_title,
          slug: row.slug,
          languageLabel: row.language_label,
          releaseYear: row.release_year,
          releasedDate: row.released_date,
          duration: row.duration,
          country: row.country,
          director: row.director,
          quality: row.quality,
          posterUrl: row.poster_url,
          backdropUrl: row.backdrop_url,
          imdbRating: row.imdb_rating,
          description: row.description,
          sections: safeJsonArray<string>(row.sections_json, ['recently-added']),
          categories: safeJsonArray<string>(row.categories_json, ['Movies']),
          genres: safeJsonArray<string>(row.genres_json, ['Drama']),
          cast: safeJsonArray<string>(row.cast_json, []),
          isFeatured: Boolean(row.is_featured),
          publishStatus: row.publish_status,
          videoStatus: row.video_status,
          viewsCount: row.views_count,
          watchTimeMinutes: row.watch_time_minutes,
          addedAt: row.added_at,
          createdAt: row.created_at,
          videos: videosByMovie.get(row.id) || [],
        });
      }
    }
    const byId = new Map(items.map((item) => [item.id, item]));
    return cleanIds.map((id) => byId.get(id)).filter((item): item is NonNullable<typeof item> => Boolean(item));
  };

  const findDuplicateMovieIds = (
    db: ReturnType<typeof getDb>,
    target: { id: string; title: string; original_title?: string; release_year: number }
  ): string[] => {
    const allRows = db
      .prepare('SELECT id, title, original_title, release_year FROM movies')
      .all() as Array<{ id: string; title: string; original_title: string; release_year: number }>;
    return findMatchingDuplicateMovieIds(
      {
        id: target.id,
        title: target.title,
        originalTitle: target.original_title,
        releaseYear: target.release_year,
      },
      allRows.map((row) => ({
        id: row.id,
        title: row.title,
        originalTitle: row.original_title,
        releaseYear: row.release_year,
      }))
    );
  };

  const syncDuplicateMovieVideos = (
    db: ReturnType<typeof getDb>,
    sourceMovieId: string,
    targetMovieIds: string[]
  ): void => {
    if (targetMovieIds.length === 0) return;
    const sourceVideos = db
      .prepare(
        `SELECT source_name, mp4_url, hls_url, quality, subtitle_url, download_url, provider, status, last_error, is_primary
         FROM movie_videos WHERE movie_id = ? ORDER BY is_primary DESC, created_at ASC`
      )
      .all(sourceMovieId) as Array<{
      source_name: string;
      mp4_url: string;
      hls_url: string;
      quality: string;
      subtitle_url: string;
      download_url: string;
      provider: string;
      status: string;
      last_error: string;
      is_primary: number;
    }>;

    const deleteVideosStmt = db.prepare('DELETE FROM movie_videos WHERE movie_id = ?');
    const insertVideoStmt = db.prepare(`
      INSERT INTO movie_videos (
        id, movie_id, source_name, mp4_url, hls_url, quality, subtitle_url, download_url, provider, status, last_error, is_primary
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const dupId of targetMovieIds) {
      deleteVideosStmt.run(dupId);
      for (const vid of sourceVideos) {
        insertVideoStmt.run(
          makeId('vid'),
          dupId,
          vid.source_name,
          vid.mp4_url,
          vid.hls_url,
          vid.quality,
          vid.subtitle_url,
          vid.download_url,
          vid.provider,
          vid.status,
          vid.last_error || '',
          vid.is_primary ? 1 : 0
        );
      }
      syncMovieVideoHealth(dupId);
    }
  };

  router.get('/admin/movies', (req, res) => {
    const db = getDb();
    const search = String(req.query.search || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim();
    const language = String(req.query.language || '').trim();
    const year = String(req.query.year || '').trim();
    const status = String(req.query.status || '').trim();
    const linkStatus = String(req.query.linkStatus || '').trim();
    const sectionFilter = String(req.query.section || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.max(5, Math.min(500, Number(req.query.pageSize) || 8));

    const allRows = db
      .prepare('SELECT * FROM movies ORDER BY added_at DESC, created_at DESC, rowid DESC')
      .all() as unknown as DbMovieRow[];

    const videoRows = db
      .prepare('SELECT * FROM movie_videos')
      .all() as Array<{
        id: string;
        movie_id: string;
        source_name: string;
        mp4_url: string;
        hls_url: string;
        quality: string;
        subtitle_url: string;
        download_url: string;
        provider: string;
        status: string;
        is_primary: number;
      }>;

    const videosByMovie = new Map<string, typeof videoRows>();
    for (const v of videoRows) {
      const list = videosByMovie.get(v.movie_id) || [];
      list.push(v);
      videosByMovie.set(v.movie_id, list);
    }

    let activeSectionRule: {
      id: string;
      ruleType: string;
      ruleValue: string;
      movieIds: string[];
    } | null = null;
    if (sectionFilter) {
      const secRow = db
        .prepare(
          `SELECT id, rule_type AS ruleType, rule_value AS ruleValue, movie_ids_json AS movieIdsJson
           FROM homepage_sections WHERE id = ?`
        )
        .get(sectionFilter) as
        | { id: string; ruleType: string; ruleValue: string; movieIdsJson: string }
        | undefined;
      if (secRow) {
        activeSectionRule = {
          id: String(secRow.id),
          ruleType: String(secRow.ruleType || 'section'),
          ruleValue: String(secRow.ruleValue || ''),
          movieIds: safeJsonArray<string>(String(secRow.movieIdsJson || '[]'), []),
        };
      } else {
        activeSectionRule = {
          id: sectionFilter,
          ruleType: 'section',
          ruleValue: sectionFilter,
          movieIds: [],
        };
      }
    }

    const categoriesSet = new Set<string>();
    const languagesSet = new Set<string>();
    const yearsSet = new Set<number>();

    for (const r of allRows) {
      languagesSet.add(r.language_label);
      yearsSet.add(r.release_year);
      for (const c of safeJsonArray<string>(r.categories_json, [])) {
        categoriesSet.add(c);
      }
    }

    const filtered = allRows.filter((row) => {
      const cats = safeJsonArray<string>(row.categories_json, ['Movies']);
      const genres = safeJsonArray<string>(row.genres_json, ['Drama']);
      const cast = safeJsonArray<string>(row.cast_json, []);
      const sections = safeJsonArray<string>(row.sections_json, ['recently-added']);
      const movieVideos = videosByMovie.get(row.id) || [];
      if (category && !cats.includes(category) && !genres.includes(category)) return false;
      if (language && row.language_label !== language) return false;
      if (year && String(row.release_year) !== year) return false;
      if (status && row.publish_status !== status) return false;
      if (linkStatus && !matchesMovieLinkFilter(movieVideos, linkStatus)) return false;
      if (activeSectionRule) {
        const hasStream = summarizeMovieLinks(movieVideos).hasStream;
        if (
          !matchesHomepageSection(
            { id: row.id, sections, categories: cats, genres, hasStream },
            activeSectionRule
          )
        ) {
          return false;
        }
      }
      if (search) {
        const hay = `${row.title} ${row.original_title} ${row.director} ${row.language_label} ${cast.join(' ')} ${genres.join(' ')}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;

    const items = filtered.slice(start, start + pageSize).map((row) => ({
      id: row.id,
      title: row.title,
      originalTitle: row.original_title,
      slug: row.slug,
      languageLabel: row.language_label,
      releaseYear: row.release_year,
      releasedDate: row.released_date,
      duration: row.duration,
      country: row.country,
      director: row.director,
      quality: row.quality,
      posterUrl: row.poster_url,
      backdropUrl: row.backdrop_url,
      imdbRating: row.imdb_rating,
      description: row.description,
      sections: safeJsonArray<string>(row.sections_json, ['recently-added']),
      categories: safeJsonArray<string>(row.categories_json, ['Movies']),
      genres: safeJsonArray<string>(row.genres_json, ['Drama']),
      cast: safeJsonArray<string>(row.cast_json, []),
      isFeatured: Boolean(row.is_featured),
      publishStatus: row.publish_status,
      videoStatus: row.video_status,
      viewsCount: row.views_count,
      watchTimeMinutes: row.watch_time_minutes,
      addedAt: row.added_at,
      createdAt: row.created_at,
      videos: videosByMovie.get(row.id) || [],
    }));

    res.json({
      items,
      total,
      page: safePage,
      pageSize,
      totalPages,
      filterOptions: {
        categories: Array.from(categoriesSet).sort(),
        languages: Array.from(languagesSet).sort(),
        years: Array.from(yearsSet).sort((a, b) => b - a),
      },
    });
  });

  router.post('/admin/movies', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const body = req.body || {};
    const title = String(body.title || '').trim();
    const originalTitle = String(body.originalTitle || title).trim();
    const releaseYear = Number(body.releaseYear);
    const languageLabel = String(body.languageLabel || '').trim();

    if (!title) {
      res.status(400).json({ error: 'Movie Title is required.' });
      return;
    }
    if (!Number.isFinite(releaseYear) || releaseYear < 1900 || releaseYear > 2100) {
      res.status(400).json({ error: 'Release Year must be between 1900 and 2100.' });
      return;
    }
    if (!languageLabel) {
      res.status(400).json({ error: 'Language is required.' });
      return;
    }

    const db = getDb();
    const movieId = makeId('mov');
    const baseSlug = slugify(String(body.slug || title)) || movieId;
    const slugExists = db.prepare('SELECT id FROM movies WHERE slug = ?').get(baseSlug);
    const finalSlug = slugExists ? `${baseSlug}-${movieId.slice(-4)}` : baseSlug;

    const posterUrl = sanitizeDisplayUrl(String(body.posterUrl || ''));
    const backdropUrl = sanitizeDisplayUrl(String(body.backdropUrl || '')) || posterUrl;
    const genres = Array.isArray(body.genres) && body.genres.length > 0 ? body.genres : ['Drama'];
    const categories = Array.isArray(body.categories) && body.categories.length > 0 ? body.categories : ['New release', 'Movies', ...genres];
    const sections = Array.isArray(body.sections) && body.sections.length > 0 ? body.sections : ['recently-added'];
    const cast = Array.isArray(body.cast)
      ? body.cast
      : String(body.cast || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
    const imdbRating = body.imdbRating !== '' && body.imdbRating !== null && body.imdbRating !== undefined
      ? Math.max(0, Math.min(10, Number(body.imdbRating)))
      : null;
    const publishStatus = body.publishStatus === 'draft' ? 'draft' : 'published';
    const isFeatured = body.isFeatured ? 1 : 0;
    const quality = ['HD', 'HD-CAM', 'CAM'].includes(body.quality) ? body.quality : 'HD';
    const nowInt = Number(new Date().toISOString().slice(0, 10).replace(/-/g, ''));

    db.prepare(`
      INSERT INTO movies (
        id, title, original_title, slug, language_label, release_year, released_date,
        duration, country, director, quality, poster_url, backdrop_url, imdb_rating,
        description, sections_json, categories_json, genres_json, cast_json,
        is_featured, publish_status, video_status, views_count, watch_time_minutes, added_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'healthy', 0, 0, ?)
    `).run(
      movieId,
      title,
      originalTitle,
      finalSlug,
      languageLabel,
      releaseYear,
      String(body.releasedDate || '').trim(),
      String(body.duration || '2h 15m').trim(),
      String(body.country || 'India').trim(),
      String(body.director || '').trim(),
      quality,
      posterUrl,
      backdropUrl,
      Number.isFinite(imdbRating) ? imdbRating : null,
      String(body.description || '').trim() || `Watch ${title} (${releaseYear}) in ${quality}.`,
      JSON.stringify(sections),
      JSON.stringify(categories),
      JSON.stringify(genres),
      JSON.stringify(cast),
      isFeatured,
      publishStatus,
      nowInt
    );

    const isDownloadOnly = Boolean(body.downloadOnly);
    const primaryMp4 = isDownloadOnly ? '' : sanitizeDisplayUrl(String(body.mp4Url || ''));
    const primaryHls = isDownloadOnly ? '' : sanitizeDisplayUrl(String(body.hlsUrl || ''));
    const primaryDl = sanitizeDisplayUrl(String(body.downloadUrl || ''));
    db.prepare(`
      INSERT INTO movie_videos (
        id, movie_id, source_name, mp4_url, hls_url, quality, subtitle_url, download_url, provider, status, is_primary
      ) VALUES (?, ?, 'Server 1 - HD', ?, ?, '1080p', ?, ?, 'Seniflex CDN', 'active', 1)
    `).run(
      makeId('vid'),
      movieId,
      primaryMp4,
      primaryHls,
      sanitizeDisplayUrl(String(body.subtitleUrl || '')),
      primaryDl
    );

    const dl2 = sanitizeDisplayUrl(String(body.downloadUrl2 || ''));
    if (dl2) {
      db.prepare(`
        INSERT INTO movie_videos (
          id, movie_id, source_name, mp4_url, hls_url, quality, subtitle_url, download_url, provider, status, is_primary
        ) VALUES (?, ?, 'Server 2 - Fast', '', '', '720p', '', ?, 'Cloudflare Stream', 'active', 0)
      `).run(makeId('vid'), movieId, dl2);
    }

    const dl3 = sanitizeDisplayUrl(String(body.downloadUrl3 || ''));
    if (dl3) {
      db.prepare(`
        INSERT INTO movie_videos (
          id, movie_id, source_name, mp4_url, hls_url, quality, subtitle_url, download_url, provider, status, is_primary
        ) VALUES (?, ?, 'Server 3 - Multi Audio', '', '', '480p', '', ?, 'Edge Mirror', 'active', 0)
      `).run(makeId('vid'), movieId, dl3);
    }

    if (req.adminSession) {
      recordActivity(req.adminSession, `Created movie "${title}"`, 'movie', movieId, `Status: ${publishStatus}`);
    }

    notifyCatalogChanged('movie-created');
    const [createdMovie] = loadAdminMovieItemsByIds(db, [movieId]);
    res.status(201).json({ id: movieId, slug: finalSlug, ok: true, movie: createdMovie });
  });

  router.put('/admin/movies/:id', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM movies WHERE id = ?').get(req.params.id) as DbMovieRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }

    const body = req.body || {};
    const title = String(body.title ?? existing.title).trim();
    const releaseYear = Number(body.releaseYear ?? existing.release_year);
    const languageLabel = String(body.languageLabel ?? existing.language_label).trim();

    if (!title || !Number.isFinite(releaseYear) || releaseYear < 1900 || releaseYear > 2100 || !languageLabel) {
      res.status(400).json({ error: 'Valid title, release year, and language are required.' });
      return;
    }

    const requestedSlug = slugify(String(body.slug || existing.slug)) || existing.slug;
    const conflictingSlug = db
      .prepare('SELECT id FROM movies WHERE slug = ? AND id != ?')
      .get(requestedSlug, existing.id);
    const finalSlug = conflictingSlug ? `${requestedSlug}-${existing.id.slice(-4)}` : requestedSlug;

    const genres = Array.isArray(body.genres) ? body.genres : safeJsonArray<string>(existing.genres_json, ['Drama']);
    const categories = Array.isArray(body.categories) ? body.categories : safeJsonArray<string>(existing.categories_json, ['Movies']);
    const sections = Array.isArray(body.sections) ? body.sections : safeJsonArray<string>(existing.sections_json, ['recently-added']);
    const cast = Array.isArray(body.cast)
      ? body.cast
      : typeof body.cast === 'string'
      ? body.cast.split(',').map((s: string) => s.trim()).filter(Boolean)
      : safeJsonArray<string>(existing.cast_json, []);

    const imdbRating =
      body.imdbRating === '' || body.imdbRating === null
        ? null
        : body.imdbRating !== undefined
        ? Math.max(0, Math.min(10, Number(body.imdbRating)))
        : existing.imdb_rating;

    const publishStatus = body.publishStatus === 'draft' ? 'draft' : 'published';
    const isFeatured = body.isFeatured !== undefined ? (body.isFeatured ? 1 : 0) : existing.is_featured;
    const quality = ['HD', 'HD-CAM', 'CAM'].includes(body.quality) ? body.quality : existing.quality;

    const duplicateIds = findDuplicateMovieIds(db, existing);
    const nextOriginalTitle = String(body.originalTitle ?? existing.original_title).trim();
    const nextReleasedDate = String(body.releasedDate ?? existing.released_date).trim();
    const nextDuration = String(body.duration ?? existing.duration).trim();
    const nextCountry = String(body.country ?? existing.country).trim();
    const nextDirector = String(body.director ?? existing.director).trim();
    const nextPosterUrl = sanitizeDisplayUrl(String(body.posterUrl ?? existing.poster_url)) || existing.poster_url;
    const nextBackdropUrl = sanitizeDisplayUrl(String(body.backdropUrl ?? existing.backdrop_url)) || existing.backdrop_url;
    const nextImdbRating = imdbRating !== null && Number.isFinite(imdbRating) ? imdbRating : null;
    const nextDescription = String(body.description ?? existing.description).trim();
    const nextCategoriesJson = JSON.stringify(categories);
    const nextGenresJson = JSON.stringify(genres);
    const nextCastJson = JSON.stringify(cast);

    db.prepare(`
      UPDATE movies SET
        title = ?, original_title = ?, slug = ?, language_label = ?, release_year = ?,
        released_date = ?, duration = ?, country = ?, director = ?, quality = ?,
        poster_url = ?, backdrop_url = ?, imdb_rating = ?, description = ?,
        sections_json = ?, categories_json = ?, genres_json = ?, cast_json = ?,
        is_featured = ?, publish_status = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      title,
      nextOriginalTitle,
      finalSlug,
      languageLabel,
      releaseYear,
      nextReleasedDate,
      nextDuration,
      nextCountry,
      nextDirector,
      quality,
      nextPosterUrl,
      nextBackdropUrl,
      nextImdbRating,
      nextDescription,
      JSON.stringify(sections),
      nextCategoriesJson,
      nextGenresJson,
      nextCastJson,
      isFeatured,
      publishStatus,
      existing.id
    );

    // Keep duplicate entries across other sections synchronized (preserving each copy's own id, slug, sections, and stats)
    if (duplicateIds.length > 0) {
      const updateDupStmt = db.prepare(`
        UPDATE movies SET
          title = ?, original_title = ?, language_label = ?, release_year = ?,
          released_date = ?, duration = ?, country = ?, director = ?, quality = ?,
          poster_url = ?, backdrop_url = ?, imdb_rating = ?, description = ?,
          categories_json = ?, genres_json = ?, cast_json = ?,
          is_featured = ?, publish_status = ?, updated_at = datetime('now')
        WHERE id = ?
      `);
      for (const dupId of duplicateIds) {
        updateDupStmt.run(
          title,
          nextOriginalTitle,
          languageLabel,
          releaseYear,
          nextReleasedDate,
          nextDuration,
          nextCountry,
          nextDirector,
          quality,
          nextPosterUrl,
          nextBackdropUrl,
          nextImdbRating,
          nextDescription,
          nextCategoriesJson,
          nextGenresJson,
          nextCastJson,
          isFeatured,
          publishStatus,
          dupId
        );
      }
    }

    const existingVideos = db
      .prepare('SELECT id, source_name, mp4_url, hls_url, subtitle_url, download_url, is_primary FROM movie_videos WHERE movie_id = ? ORDER BY is_primary DESC, created_at ASC')
      .all(existing.id) as Array<{
        id: string;
        source_name: string;
        mp4_url: string;
        hls_url: string;
        subtitle_url: string;
        download_url: string;
        is_primary: number;
      }>;

    const isDownloadOnly = Boolean(body.downloadOnly);
    const clearedAllPrimaryStreams =
      body.mp4Url !== undefined &&
      body.hlsUrl !== undefined &&
      !sanitizeDisplayUrl(String(body.mp4Url)) &&
      !sanitizeDisplayUrl(String(body.hlsUrl));

    if (
      isDownloadOnly ||
      body.mp4Url !== undefined ||
      body.hlsUrl !== undefined ||
      body.subtitleUrl !== undefined ||
      body.downloadUrl !== undefined
    ) {
      const primaryRow = existingVideos.find((v) => v.is_primary === 1) || existingVideos[0];
      const nextMp4 = isDownloadOnly
        ? ''
        : body.mp4Url !== undefined
        ? sanitizeDisplayUrl(String(body.mp4Url))
        : (primaryRow?.mp4_url || '');
      const nextHls = isDownloadOnly
        ? ''
        : body.hlsUrl !== undefined
        ? sanitizeDisplayUrl(String(body.hlsUrl))
        : (primaryRow?.hls_url || '');
      const nextSub = body.subtitleUrl !== undefined ? sanitizeDisplayUrl(String(body.subtitleUrl)) : (primaryRow?.subtitle_url || '');
      const nextDl = body.downloadUrl !== undefined ? sanitizeDisplayUrl(String(body.downloadUrl)) : (primaryRow?.download_url || '');
      if (primaryRow) {
        db.prepare(`UPDATE movie_videos SET mp4_url = ?, hls_url = ?, subtitle_url = ?, download_url = ? WHERE id = ?`)
          .run(nextMp4, nextHls, nextSub, nextDl, primaryRow.id);
      } else {
        db.prepare(`
          INSERT INTO movie_videos (
            id, movie_id, source_name, mp4_url, hls_url, quality, subtitle_url, download_url, provider, status, is_primary
          ) VALUES (?, ?, 'Server 1 - HD', ?, ?, '1080p', ?, ?, 'Seniflex CDN', 'active', 1)
        `).run(makeId('vid'), existing.id, nextMp4, nextHls, nextSub, nextDl);
      }
    }

    // Guarantee Download-Only mode clears streaming links on secondary mirrors too while preserving download URLs
    if (isDownloadOnly || clearedAllPrimaryStreams) {
      db.prepare(`UPDATE movie_videos SET mp4_url = '', hls_url = '', status = 'active', last_error = '' WHERE movie_id = ?`)
        .run(existing.id);
    }

    if (body.downloadUrl2 !== undefined) {
      const dl2 = sanitizeDisplayUrl(String(body.downloadUrl2));
      const row2 = existingVideos.find((v) => v.source_name.includes('Server 2')) || existingVideos[1];
      if (row2) {
        db.prepare(`UPDATE movie_videos SET download_url = ? WHERE id = ?`).run(dl2, row2.id);
      } else if (dl2) {
        db.prepare(`
          INSERT INTO movie_videos (
            id, movie_id, source_name, mp4_url, hls_url, quality, subtitle_url, download_url, provider, status, is_primary
          ) VALUES (?, ?, 'Server 2 - Fast', '', '', '720p', '', ?, 'Cloudflare Stream', 'active', 0)
        `).run(makeId('vid'), existing.id, dl2);
      }
    }

    if (body.downloadUrl3 !== undefined) {
      const dl3 = sanitizeDisplayUrl(String(body.downloadUrl3));
      const row3 = existingVideos.find((v) => v.source_name.includes('Server 3')) || existingVideos[2];
      if (row3) {
        db.prepare(`UPDATE movie_videos SET download_url = ? WHERE id = ?`).run(dl3, row3.id);
      } else if (dl3) {
        db.prepare(`
          INSERT INTO movie_videos (
            id, movie_id, source_name, mp4_url, hls_url, quality, subtitle_url, download_url, provider, status, is_primary
          ) VALUES (?, ?, 'Server 3 - Multi Audio', '', '', '480p', '', ?, 'Edge Mirror', 'active', 0)
        `).run(makeId('vid'), existing.id, dl3);
      }
    }

    syncMovieVideoHealth(existing.id);
    if (duplicateIds.length > 0) {
      syncDuplicateMovieVideos(db, existing.id, duplicateIds);
    }

    if (req.adminSession) {
      recordActivity(
        req.adminSession,
        `Updated movie "${title}"`,
        'movie',
        existing.id,
        duplicateIds.length > 0
          ? `Status: ${publishStatus} · Synced ${duplicateIds.length} duplicate(s)`
          : `Status: ${publishStatus}`
      );
    }

    notifyCatalogChanged('movie-updated');
    const syncedIds = [existing.id, ...duplicateIds];
    const syncedMovies = loadAdminMovieItemsByIds(db, syncedIds);
    res.json({
      ok: true,
      id: existing.id,
      movie: syncedMovies[0],
      syncedIds,
      syncedMovies,
      syncedDuplicateCount: duplicateIds.length,
    });
  });

  router.delete('/admin/movies/:id', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const db = getDb();
    const movie = db.prepare('SELECT id, title FROM movies WHERE id = ?').get(req.params.id) as
      | { id: string; title: string }
      | undefined;
    if (!movie) {
      res.status(404).json({ error: 'Movie not found.' });
      return;
    }
    deleteMovieCascade(db, movie.id, movie.title);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Deleted movie "${movie.title}"`, 'movie', movie.id, 'Permanently removed from catalog');
    }
    notifyCatalogChanged('movie-deleted');
    res.json({ ok: true, deletedId: movie.id });
  });

  router.post('/admin/movies/bulk', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const { ids, action } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0 || !['publish', 'draft', 'delete'].includes(action)) {
      res.status(400).json({ error: 'Valid movie IDs and bulk action (publish, draft, delete) are required.' });
      return;
    }
    const db = getDb();
    const cleanIds = ids.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
    if (cleanIds.length === 0) {
      res.status(400).json({ error: 'No valid IDs selected.' });
      return;
    }

    let affectedCount = 0;
    if (action === 'delete') {
      for (const id of cleanIds) {
        if (deleteMovieCascade(db, id)) affectedCount += 1;
      }
    } else {
      const nextStatus = action === 'publish' ? 'published' : 'draft';
      const stmt = db.prepare(`UPDATE movies SET publish_status = ?, updated_at = datetime('now') WHERE id = ?`);
      for (const id of cleanIds) {
        const info = stmt.run(nextStatus, id);
        affectedCount += Number(info.changes || 0);
      }
    }

    if (req.adminSession) {
      recordActivity(
        req.adminSession,
        `Bulk ${action} on ${affectedCount} movies`,
        'movie',
        cleanIds.join(','),
        `${affectedCount} items affected`
      );
    }

    notifyCatalogChanged(`movie-bulk-${action}`);
    res.json({ ok: true, count: affectedCount });
  });

  router.post(
    '/admin/movies/delete-scope',
    requireRole(['super_admin', 'content_manager']),
    (req: AuthedRequest, res) => {
      const scope = String(req.body?.scope || '').trim();
      const sectionId = String(req.body?.sectionId || '').trim();
      const dryRun = Boolean(req.body?.dryRun);

      if (scope !== 'all' && scope !== 'section') {
        res.status(400).json({ error: 'Scope must be "all" or "section".' });
        return;
      }
      if (scope === 'section' && !sectionId) {
        res.status(400).json({ error: 'Section ID is required when deleting a section.' });
        return;
      }

      const db = getDb();
      const allMovies = db
        .prepare(
          'SELECT id, title, sections_json, categories_json, genres_json FROM movies'
        )
        .all() as Array<{
          id: string;
          title: string;
          sections_json: string;
          categories_json: string;
          genres_json: string;
        }>;

      let matchedMovies = allMovies;
      let sectionTitle: string | undefined;

      if (scope === 'section') {
        const secRow = db
          .prepare(
            `SELECT id, title, rule_type AS ruleType, rule_value AS ruleValue, movie_ids_json AS movieIdsJson
             FROM homepage_sections WHERE id = ?`
          )
          .get(sectionId) as
          | { id: string; title: string; ruleType: string; ruleValue: string; movieIdsJson: string }
          | undefined;

        if (!secRow) {
          res.status(404).json({ error: 'Homepage section not found.' });
          return;
        }
        sectionTitle = String(secRow.title || sectionId);
        const sectionRule = {
          id: String(secRow.id),
          ruleType: String(secRow.ruleType || 'section'),
          ruleValue: String(secRow.ruleValue || ''),
          movieIds: safeJsonArray<string>(String(secRow.movieIdsJson || '[]'), []),
        };

        const streamRows = db
          .prepare('SELECT movie_id, mp4_url, hls_url FROM movie_videos')
          .all() as Array<{ movie_id: string; mp4_url: string; hls_url: string }>;
        const streamByMovie = new Set<string>();
        for (const vr of streamRows) {
          if (String(vr.mp4_url || '').trim() || String(vr.hls_url || '').trim()) {
            streamByMovie.add(String(vr.movie_id));
          }
        }

        matchedMovies = allMovies.filter((m) =>
          matchesHomepageSection(
            {
              id: m.id,
              sections: safeJsonArray<string>(m.sections_json, ['recently-added']),
              categories: safeJsonArray<string>(m.categories_json, ['Movies']),
              genres: safeJsonArray<string>(m.genres_json, ['Drama']),
              hasStream: streamByMovie.has(m.id),
            },
            sectionRule
          )
        );
      }

      if (dryRun) {
        res.json({
          ok: true,
          count: matchedMovies.length,
          ids: [],
          ...(sectionTitle ? { sectionTitle } : {}),
        });
        return;
      }

      const deletedIds: string[] = [];
      for (const movie of matchedMovies) {
        if (deleteMovieCascade(db, movie.id, movie.title)) {
          deletedIds.push(movie.id);
        }
      }

      if (deletedIds.length > 0) {
        const deletedSet = new Set(deletedIds);
        const manualSections = db
          .prepare('SELECT id, movie_ids_json FROM homepage_sections')
          .all() as Array<{ id: string; movie_ids_json: string }>;
        const updateManual = db.prepare(
          `UPDATE homepage_sections SET movie_ids_json = ?, updated_at = datetime('now') WHERE id = ?`
        );
        for (const sec of manualSections) {
          const ids = safeJsonArray<string>(sec.movie_ids_json, []);
          const pruned = ids.filter((id) => !deletedSet.has(id));
          if (pruned.length !== ids.length) {
            updateManual.run(JSON.stringify(pruned), sec.id);
          }
        }
      }

      if (req.adminSession) {
        recordActivity(
          req.adminSession,
          scope === 'all'
            ? `Deleted all ${deletedIds.length} movies from catalog`
            : `Deleted ${deletedIds.length} movies from section "${sectionTitle || sectionId}"`,
          'movie',
          scope === 'all' ? 'all' : sectionId,
          `${deletedIds.length} items removed`
        );
      }

      notifyCatalogChanged(scope === 'all' ? 'movie-delete-all' : 'movie-delete-section');
      res.json({
        ok: true,
        count: deletedIds.length,
        ids: deletedIds,
        ...(sectionTitle ? { sectionTitle } : {}),
      });
    }
  );

  router.post(
    '/admin/movies/lookup-metadata',
    requireRole(['super_admin', 'content_manager']),
    async (req: AuthedRequest, res) => {
      const rawMovies = Array.isArray(req.body?.movies) ? req.body.movies : [];
      if (rawMovies.length === 0) {
        res.status(400).json({ error: 'Provide at least one movie to look up.' });
        return;
      }
      if (rawMovies.length > 8) {
        res.status(400).json({ error: 'Lookup batch is limited to 8 movies per request.' });
        return;
      }

      const items = rawMovies
        .map((entry: unknown, idx: number) => {
          const obj = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
          const title = String(obj.title || '').trim().slice(0, 200);
          const yearRaw = Math.round(Number(obj.year) || new Date().getFullYear());
          const year = Math.max(1900, Math.min(2100, yearRaw));
          const id = String(obj.id || `row-${idx}`).trim().slice(0, 80);
          return { id, title, year };
        })
        .filter((item: { id: string; title: string; year: number }) => item.title.length > 0);

      if (items.length === 0) {
        res.status(400).json({ error: 'Valid movie titles are required for metadata search.' });
        return;
      }

      try {
        const outcome = await lookupMovieMetadataBatch(items);
        res.json(outcome);
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Unable to search movie details right now.',
        });
      }
    }
  );

  router.post(
    '/admin/movies/bulk-import',
    requireRole(['super_admin', 'content_manager']),
    (req: AuthedRequest, res) => {
      const rawMovies = Array.isArray(req.body?.movies) ? req.body.movies : [];
      if (rawMovies.length === 0) {
        res.status(400).json({ error: 'No movies provided for import.' });
        return;
      }
      if (rawMovies.length > 100) {
        res.status(400).json({ error: 'You can import up to 100 movies at a time.' });
        return;
      }

      const db = getDb();
      const nowInt = Number(new Date().toISOString().slice(0, 10).replace(/-/g, ''));
      const defaultStatus = req.body?.defaultPublishStatus === 'published' ? 'published' : 'draft';
      const defaultLanguage = String(req.body?.defaultLanguage || 'Hindi + English').trim().slice(0, 100) || 'Hindi + English';
      const defaultSections = Array.isArray(req.body?.defaultSections)
        ? req.body.defaultSections
            .map((s: unknown) => String(s || '').trim().slice(0, 80))
            .filter(Boolean)
            .slice(0, 10)
        : ['recently-added'];
      const safeSections = defaultSections.length > 0 ? defaultSections : ['recently-added'];

      const createdIds: string[] = [];
      const selectSlug = db.prepare('SELECT id FROM movies WHERE slug = ?');
      const insertMovie = db.prepare(`
        INSERT INTO movies (
          id, title, original_title, slug, language_label, release_year, released_date,
          duration, country, director, quality, poster_url, backdrop_url, imdb_rating,
          description, sections_json, categories_json, genres_json, cast_json,
          is_featured, publish_status, video_status, views_count, watch_time_minutes, added_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'pending', 0, 0, ?)
      `);
      const insertVideo = db.prepare(`
        INSERT INTO movie_videos (
          id, movie_id, source_name, mp4_url, hls_url, quality, subtitle_url, download_url, provider, status, is_primary
        ) VALUES (?, ?, 'Server 1 - HD', '', '', '1080p', '', '', 'Seniflex CDN', 'active', 1)
      `);

      db.exec('BEGIN IMMEDIATE');
      try {
        for (const raw of rawMovies) {
          if (!raw || typeof raw !== 'object') continue;
          const m = raw as Record<string, unknown>;
          const title = String(m.title || '').trim().slice(0, 200);
          if (!title) continue;

          const yearRaw = Math.round(Number(m.releaseYear ?? m.year) || new Date().getFullYear());
          const releaseYear = Math.max(1900, Math.min(2100, yearRaw));
          const qualityRaw = String(m.quality || 'HD').trim().toUpperCase();
          const quality = ['HD', 'HD-CAM', 'CAM'].includes(qualityRaw) ? qualityRaw : 'HD';
          const languageLabel =
            String(m.languageLabel || '').trim().slice(0, 100) || defaultLanguage;
          const releasedDate = String(m.releasedDate || '').trim().slice(0, 60);
          const duration = String(m.duration || '').trim().slice(0, 60) || 'TBD';
          const country = String(m.country || '').trim().slice(0, 80) || 'India';
          const director = String(m.director || '').trim().slice(0, 120);
          const posterUrl = sanitizeDisplayUrl(String(m.posterUrl || ''));
          const backdropUrl = sanitizeDisplayUrl(String(m.backdropUrl || '')) || posterUrl;
          const rawRating = m.imdbRating;
          const parsedRating =
            rawRating !== '' && rawRating !== null && rawRating !== undefined
              ? Number(rawRating)
              : NaN;
          const imdbRating =
            Number.isFinite(parsedRating) && parsedRating > 0 && parsedRating <= 10
              ? Math.round(parsedRating * 10) / 10
              : null;
          const genresList = Array.isArray(m.genres)
            ? m.genres
                .map((g) => String(g || '').trim().slice(0, 60))
                .filter(Boolean)
                .slice(0, 6)
            : [];
          const finalGenres = genresList.length > 0 ? genresList : ['Drama'];
          const categories = Array.from(
            new Set(['New release', 'Movies', ...finalGenres].map((c) => c.slice(0, 60)))
          ).slice(0, 15);
          const castList = Array.isArray(m.cast)
            ? m.cast
                .map((c) => String(c || '').trim().slice(0, 80))
                .filter(Boolean)
                .slice(0, 20)
            : String(m.cast || '')
                .split(',')
                .map((c) => c.trim().slice(0, 80))
                .filter(Boolean)
                .slice(0, 20);
          const description =
            String(m.description || '').trim().slice(0, 2500) ||
            `${title} (${releaseYear}) in ${quality}.`;
          const publishStatus =
            m.publishStatus === 'published' || m.publishStatus === 'draft'
              ? m.publishStatus
              : defaultStatus;

          const movieId = makeId('mov');
          const baseSlug = slugify(title) || movieId;
          const slugOwner = selectSlug.get(baseSlug);
          const finalSlug = slugOwner ? `${baseSlug.slice(0, 72)}-${movieId.slice(-6)}` : baseSlug;

          insertMovie.run(
            movieId,
            title,
            title,
            finalSlug,
            languageLabel,
            releaseYear,
            releasedDate,
            duration,
            country,
            director,
            quality,
            posterUrl,
            backdropUrl,
            imdbRating,
            description,
            JSON.stringify(safeSections),
            JSON.stringify(categories),
            JSON.stringify(finalGenres),
            JSON.stringify(castList),
            publishStatus,
            nowInt
          );

          insertVideo.run(makeId('vid'), movieId);
          createdIds.push(movieId);
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to save imported movies.',
        });
        return;
      }

      if (createdIds.length === 0) {
        res.status(400).json({ error: 'No valid movie entries could be imported.' });
        return;
      }

      if (req.adminSession) {
        recordActivity(
          req.adminSession,
          `Imported ${createdIds.length} movies via CSV`,
          'movie',
          createdIds.slice(0, 10).join(','),
          `Default status: ${defaultStatus}`
        );
      }

      notifyCatalogChanged('movies-bulk-imported');
      const createdMovies = loadAdminMovieItemsByIds(db, createdIds);
      res.status(201).json({ ok: true, count: createdIds.length, ids: createdIds, movies: createdMovies });
    }
  );

  // ==========================================
  // 3. CATEGORIES & GENRES
  // ==========================================

  router.get('/admin/categories', (_req, res) => {
    const db = getDb();
    const categories = db
      .prepare('SELECT id, name, slug, description, sort_order AS sortOrder, is_active AS isActive FROM categories ORDER BY sort_order ASC, name ASC')
      .all();
    res.json({ categories });
  });

  router.post('/admin/categories', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const { name, description = '', sortOrder = 99 } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const db = getDb();
    const cleanName = name.trim();
    const slug = slugify(cleanName);
    const exists = db.prepare('SELECT id FROM categories WHERE slug = ? OR LOWER(name) = LOWER(?)').get(slug, cleanName);
    if (exists) {
      res.status(409).json({ error: 'Category already exists.' });
      return;
    }
    const id = makeId('cat');
    db.prepare('INSERT INTO categories (id, name, slug, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)')
      .run(id, cleanName, slug, String(description).trim(), Number(sortOrder) || 99);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Created category "${cleanName}"`, 'category', id, '');
    }
    notifyCatalogChanged('category-created');
    res.status(201).json({ id, name: cleanName, slug });
  });

  router.put('/admin/categories/:id', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const { name, description = '', isActive = true } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const db = getDb();
    const cleanName = name.trim();
    db.prepare('UPDATE categories SET name = ?, slug = ?, description = ?, is_active = ? WHERE id = ?')
      .run(cleanName, slugify(cleanName), String(description).trim(), isActive ? 1 : 0, req.params.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Updated category "${cleanName}"`, 'category', req.params.id, '');
    }
    notifyCatalogChanged('category-updated');
    res.json({ ok: true });
  });

  router.delete('/admin/categories/:id', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT id, name FROM categories WHERE id = ?').get(req.params.id) as
      | { id: string; name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    db.prepare('DELETE FROM categories WHERE id = ?').run(existing.id);
    stripTagFromAllMovies(db, 'categories_json', existing.name);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Deleted category "${existing.name}"`, 'category', existing.id, '');
    }
    notifyCatalogChanged('category-deleted');
    res.json({ ok: true });
  });

  router.get('/admin/genres', (_req, res) => {
    const db = getDb();
    const genres = db
      .prepare('SELECT id, name, slug, description, is_active AS isActive FROM genres ORDER BY name ASC')
      .all();
    res.json({ genres });
  });

  router.post('/admin/genres', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const { name, description = '' } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Genre name is required.' });
      return;
    }
    const db = getDb();
    const cleanName = name.trim();
    const slug = slugify(cleanName);
    const exists = db.prepare('SELECT id FROM genres WHERE slug = ? OR LOWER(name) = LOWER(?)').get(slug, cleanName);
    if (exists) {
      res.status(409).json({ error: 'Genre already exists.' });
      return;
    }
    const id = makeId('gen');
    db.prepare('INSERT INTO genres (id, name, slug, description, is_active) VALUES (?, ?, ?, ?, 1)')
      .run(id, cleanName, slug, String(description).trim());
    if (req.adminSession) {
      recordActivity(req.adminSession, `Created genre "${cleanName}"`, 'genre', id, '');
    }
    notifyCatalogChanged('genre-created');
    res.status(201).json({ id, name: cleanName, slug });
  });

  router.put('/admin/genres/:id', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const { name, description = '', isActive = true } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Genre name is required.' });
      return;
    }
    const db = getDb();
    const cleanName = name.trim();
    db.prepare('UPDATE genres SET name = ?, slug = ?, description = ?, is_active = ? WHERE id = ?')
      .run(cleanName, slugify(cleanName), String(description).trim(), isActive ? 1 : 0, req.params.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Updated genre "${cleanName}"`, 'genre', req.params.id, '');
    }
    notifyCatalogChanged('genre-updated');
    res.json({ ok: true });
  });

  router.delete('/admin/genres/:id', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT id, name FROM genres WHERE id = ?').get(req.params.id) as
      | { id: string; name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Genre not found.' });
      return;
    }
    db.prepare('DELETE FROM genres WHERE id = ?').run(existing.id);
    stripTagFromAllMovies(db, 'genres_json', existing.name);
    stripTagFromAllMovies(db, 'categories_json', existing.name);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Deleted genre "${existing.name}"`, 'genre', existing.id, '');
    }
    notifyCatalogChanged('genre-deleted');
    res.json({ ok: true });
  });

  // ==========================================
  // 4. VIDEO MANAGEMENT & STREAM PROBING
  // ==========================================

  router.get('/admin/videos', (req, res) => {
    const db = getDb();
    const search = String(req.query.search || '').trim().toLowerCase();
    const status = String(req.query.status || '').trim();

    const rows = db
      .prepare(`
        SELECT v.id, v.movie_id AS movieId, v.source_name AS sourceName,
               v.mp4_url AS mp4Url, v.hls_url AS hlsUrl, v.quality,
               v.subtitle_url AS subtitleUrl, v.download_url AS downloadUrl,
               v.provider, v.status, v.last_checked_at AS lastCheckedAt,
               v.last_error AS lastError, v.is_primary AS isPrimary,
               m.title AS movieTitle, m.poster_url AS posterUrl
        FROM movie_videos v
        JOIN movies m ON m.id = v.movie_id
        ORDER BY v.is_primary DESC, v.created_at DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const filtered = rows.filter((row) => {
      if (status && row.status !== status) return false;
      if (search) {
        const hay = `${row.movieTitle} ${row.sourceName} ${row.provider} ${row.mp4Url} ${row.hlsUrl}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const movieOptions = db
      .prepare('SELECT id, title FROM movies ORDER BY title ASC')
      .all();

    res.json({ videos: filtered, movieOptions });
  });

  router.post('/admin/videos', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const body = req.body || {};
    const movieId = String(body.movieId || '').trim();
    const mp4Url = sanitizeDisplayUrl(String(body.mp4Url || ''));
    const hlsUrl = sanitizeDisplayUrl(String(body.hlsUrl || ''));
    const downloadUrl = sanitizeDisplayUrl(String(body.downloadUrl || ''));
    if (!movieId || (!mp4Url && !hlsUrl && !downloadUrl)) {
      res.status(400).json({ error: 'Select a movie and provide a streaming URL (MP4/HLS) or a Download link.' });
      return;
    }
    const db = getDb();
    const movie = db.prepare('SELECT id, title FROM movies WHERE id = ?').get(movieId) as
      | { id: string; title: string }
      | undefined;
    if (!movie) {
      res.status(404).json({ error: 'Target movie not found.' });
      return;
    }
    const quality = ['360p', '480p', '720p', '1080p'].includes(body.quality) ? body.quality : '1080p';
    const status = ['active', 'broken', 'checking'].includes(body.status) ? body.status : 'active';
    const id = makeId('vid');

    if (body.isPrimary) {
      db.prepare('UPDATE movie_videos SET is_primary = 0 WHERE movie_id = ?').run(movieId);
    }

    db.prepare(`
      INSERT INTO movie_videos (
        id, movie_id, source_name, mp4_url, hls_url, quality, subtitle_url, download_url, provider, status, is_primary
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      movieId,
      String(body.sourceName || 'Mirror Source').trim(),
      mp4Url,
      hlsUrl,
      quality,
      sanitizeDisplayUrl(String(body.subtitleUrl || '')),
      sanitizeDisplayUrl(String(body.downloadUrl || '')),
      String(body.provider || 'Seniflex CDN').trim(),
      status,
      body.isPrimary ? 1 : 0
    );

    syncMovieVideoHealth(movieId);
    const movieFull = db
      .prepare('SELECT id, title, original_title, release_year FROM movies WHERE id = ?')
      .get(movieId) as { id: string; title: string; original_title: string; release_year: number } | undefined;
    const duplicateIds = movieFull ? findDuplicateMovieIds(db, movieFull) : [];
    if (duplicateIds.length > 0) {
      syncDuplicateMovieVideos(db, movieId, duplicateIds);
    }
    if (req.adminSession) {
      recordActivity(
        req.adminSession,
        `Added video source for "${movie.title}"`,
        'video',
        id,
        duplicateIds.length > 0
          ? `${quality} · ${body.provider || 'Seniflex CDN'} · Synced ${duplicateIds.length} duplicate(s)`
          : `${quality} · ${body.provider || 'Seniflex CDN'}`
      );
    }
    notifyCatalogChanged('video-created');
    const syncedIds = [movieId, ...duplicateIds];
    const syncedMovies = loadAdminMovieItemsByIds(db, syncedIds);
    res.status(201).json({
      id,
      ok: true,
      syncedIds,
      syncedMovies,
      syncedDuplicateCount: duplicateIds.length,
    });
  });

  router.put('/admin/videos/:id', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM movie_videos WHERE id = ?').get(req.params.id) as
      | { id: string; movie_id: string; source_name: string; mp4_url: string; hls_url: string; quality: string; subtitle_url: string; download_url: string; provider: string; status: string; is_primary: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Video source not found.' });
      return;
    }

    const body = req.body || {};
    const mp4Url = body.mp4Url !== undefined ? sanitizeDisplayUrl(String(body.mp4Url)) : existing.mp4_url;
    const hlsUrl = body.hlsUrl !== undefined ? sanitizeDisplayUrl(String(body.hlsUrl)) : existing.hls_url;
    const downloadUrl = body.downloadUrl !== undefined ? sanitizeDisplayUrl(String(body.downloadUrl)) : existing.download_url;
    if (!mp4Url && !hlsUrl && !downloadUrl) {
      res.status(400).json({ error: 'Provide at least one streaming URL (MP4/HLS) or a Download link.' });
      return;
    }

    if (body.isPrimary) {
      db.prepare('UPDATE movie_videos SET is_primary = 0 WHERE movie_id = ?').run(existing.movie_id);
    }

    const quality = ['360p', '480p', '720p', '1080p'].includes(body.quality) ? body.quality : existing.quality;
    const status = ['active', 'broken', 'checking'].includes(body.status) ? body.status : existing.status;

    db.prepare(`
      UPDATE movie_videos SET
        source_name = ?, mp4_url = ?, hls_url = ?, quality = ?,
        subtitle_url = ?, download_url = ?, provider = ?, status = ?,
        last_error = ?, is_primary = ?
      WHERE id = ?
    `).run(
      String(body.sourceName ?? existing.source_name).trim(),
      mp4Url,
      hlsUrl,
      quality,
      body.subtitleUrl !== undefined ? sanitizeDisplayUrl(String(body.subtitleUrl)) : existing.subtitle_url,
      body.downloadUrl !== undefined ? sanitizeDisplayUrl(String(body.downloadUrl)) : existing.download_url,
      String(body.provider ?? existing.provider).trim(),
      status,
      status === 'active' ? '' : String(body.lastError ?? ''),
      body.isPrimary !== undefined ? (body.isPrimary ? 1 : 0) : existing.is_primary,
      existing.id
    );

    syncMovieVideoHealth(existing.movie_id);
    const movieFull = db
      .prepare('SELECT id, title, original_title, release_year FROM movies WHERE id = ?')
      .get(existing.movie_id) as { id: string; title: string; original_title: string; release_year: number } | undefined;
    const duplicateIds = movieFull ? findDuplicateMovieIds(db, movieFull) : [];
    if (duplicateIds.length > 0) {
      syncDuplicateMovieVideos(db, existing.movie_id, duplicateIds);
    }
    if (req.adminSession) {
      recordActivity(
        req.adminSession,
        `Updated video source ${existing.source_name}`,
        'video',
        existing.id,
        duplicateIds.length > 0
          ? `Status: ${status} · Synced ${duplicateIds.length} duplicate(s)`
          : `Status: ${status}`
      );
    }
    notifyCatalogChanged('video-updated');
    const syncedIds = [existing.movie_id, ...duplicateIds];
    const syncedMovies = loadAdminMovieItemsByIds(db, syncedIds);
    res.json({
      ok: true,
      syncedIds,
      syncedMovies,
      syncedDuplicateCount: duplicateIds.length,
    });
  });

  router.delete('/admin/videos/:id', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT id, movie_id, source_name FROM movie_videos WHERE id = ?').get(req.params.id) as
      | { id: string; movie_id: string; source_name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Video source not found.' });
      return;
    }
    db.prepare('DELETE FROM movie_videos WHERE id = ?').run(existing.id);
    syncMovieVideoHealth(existing.movie_id);
    const movieFull = db
      .prepare('SELECT id, title, original_title, release_year FROM movies WHERE id = ?')
      .get(existing.movie_id) as { id: string; title: string; original_title: string; release_year: number } | undefined;
    const duplicateIds = movieFull ? findDuplicateMovieIds(db, movieFull) : [];
    if (duplicateIds.length > 0) {
      syncDuplicateMovieVideos(db, existing.movie_id, duplicateIds);
    }
    if (req.adminSession) {
      recordActivity(
        req.adminSession,
        `Deleted video source "${existing.source_name}"`,
        'video',
        existing.id,
        duplicateIds.length > 0 ? `Synced ${duplicateIds.length} duplicate(s)` : ''
      );
    }
    notifyCatalogChanged('video-deleted');
    const syncedIds = [existing.movie_id, ...duplicateIds];
    const syncedMovies = loadAdminMovieItemsByIds(db, syncedIds);
    res.json({
      ok: true,
      syncedIds,
      syncedMovies,
      syncedDuplicateCount: duplicateIds.length,
    });
  });

  router.post('/admin/videos/probe', async (req: AuthedRequest, res) => {
    const { url, videoId } = req.body || {};
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'Video URL is required to run stream check.' });
      return;
    }
    const result = await probeVideoStreamUrl(url, publicDirRoot);

    if (typeof videoId === 'string' && videoId.trim()) {
      const db = getDb();
      const row = db.prepare('SELECT id, movie_id FROM movie_videos WHERE id = ?').get(videoId) as
        | { id: string; movie_id: string }
        | undefined;
      if (row) {
        db.prepare(
          `UPDATE movie_videos SET status = ?, last_checked_at = datetime('now'), last_error = ? WHERE id = ?`
        ).run(result.status, result.ok ? '' : result.message, row.id);
        syncMovieVideoHealth(row.movie_id);
        notifyCatalogChanged('video-probed');
      }
    }

    res.json(result);
  });

  router.post('/admin/videos/scan', async (req: AuthedRequest, res) => {
    const db = getDb();
    const videos = db
      .prepare('SELECT id, movie_id, mp4_url, hls_url, download_url FROM movie_videos')
      .all() as Array<{ id: string; movie_id: string; mp4_url: string; hls_url: string; download_url: string }>;

    let activeCount = 0;
    let brokenCount = 0;
    const affectedMovies = new Set<string>();

    for (const v of videos) {
      const targetUrl = (v.hls_url || v.mp4_url || '').trim();
      if (!targetUrl && (v.download_url || '').trim()) {
        // Download-Only source: keep active instead of flagging missing stream URL as broken
        db.prepare(
          `UPDATE movie_videos SET status = 'active', last_checked_at = datetime('now'), last_error = '' WHERE id = ?`
        ).run(v.id);
        activeCount += 1;
        affectedMovies.add(v.movie_id);
        continue;
      }
      const probe = await probeVideoStreamUrl(targetUrl, publicDirRoot);
      if (probe.ok) activeCount += 1;
      else brokenCount += 1;
      db.prepare(
        `UPDATE movie_videos SET status = ?, last_checked_at = datetime('now'), last_error = ? WHERE id = ?`
      ).run(probe.status, probe.ok ? '' : probe.message, v.id);
      affectedMovies.add(v.movie_id);
    }

    for (const movId of affectedMovies) {
      syncMovieVideoHealth(movId);
    }

    if (brokenCount > 0) {
      db.prepare(
        `INSERT INTO notifications (id, title, message, category, is_read, is_demo)
         VALUES (?, 'Broken video links detected', ?, 'video', 0, 0)`
      ).run(makeId('not'), `Stream scan found ${brokenCount} broken source(s) across catalog.`);
    }

    if (req.adminSession) {
      recordActivity(
        req.adminSession,
        'Ran full broken video link scan',
        'video',
        'all',
        `Checked ${videos.length}: ${activeCount} active, ${brokenCount} broken`
      );
    }

    notifyCatalogChanged('videos-scanned');
    res.json({ checked: videos.length, active: activeCount, broken: brokenCount });
  });

  // ==========================================
  // 4B. PERMANENT MEDIA IMAGE UPLOADS
  // ==========================================

  router.post('/admin/uploads/image', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const { dataUrl, filename = 'upload.jpg' } = req.body || {};
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      res.status(400).json({ error: 'Please select a valid JPEG, PNG, WebP, or GIF image file.' });
      return;
    }

    const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      res.status(400).json({ error: 'Unsupported image format. Only JPEG, PNG, WebP, and GIF images are allowed.' });
      return;
    }

    const buffer = Buffer.from(match[2], 'base64');
    const maxBytes = 5 * 1024 * 1024; // 5 MB max decoded
    if (buffer.length === 0 || buffer.length > maxBytes) {
      res.status(400).json({ error: 'Image must be smaller than 5 MB.' });
      return;
    }

    const verifiedMime = detectAllowedImageMime(buffer);
    if (!verifiedMime) {
      res.status(400).json({ error: 'The selected file is not a valid JPEG, PNG, WebP, or GIF image.' });
      return;
    }

    const safeName = String(filename || 'image')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 80);
    const id = makeId('img');
    const db = getDb();

    db.prepare(`
      INSERT INTO media_uploads (id, mime_type, filename, data, byte_size)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, verifiedMime, safeName, buffer, buffer.length);

    if (req.adminSession) {
      recordActivity(
        req.adminSession,
        `Uploaded image "${safeName}"`,
        'media',
        id,
        `${verifiedMime} · ${(buffer.length / 1024).toFixed(1)} KB`
      );
    }

    res.status(201).json({
      id,
      url: `/api/uploads/${id}`,
      mimeType: verifiedMime,
      byteSize: buffer.length,
    });
  });

  router.delete('/admin/uploads/:id', requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const uploadId = String(req.params.id || '').trim();
    if (!/^img-[a-f0-9]{12}$/i.test(uploadId)) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    const db = getDb();
    const existing = db
      .prepare('SELECT id, filename FROM media_uploads WHERE id = ?')
      .get(uploadId) as { id: string; filename: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    db.prepare('DELETE FROM media_uploads WHERE id = ?').run(existing.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Deleted uploaded image "${existing.filename}"`, 'media', existing.id, '');
    }
    res.json({ ok: true });
  });

  // ==========================================
  // 5. USERS, COMMENTS, HISTORY, REPORTS, NOTIFICATIONS
  // ==========================================

  router.get('/admin/users', (req, res) => {
    const db = getDb();
    const search = String(req.query.search || '').trim().toLowerCase();
    const status = String(req.query.status || '').trim();

    const rows = db
      .prepare(`
        SELECT u.id, u.name, u.email, u.avatar_color AS avatarColor, u.status, u.country,
               u.device_type AS deviceType, u.registered_at AS registeredAt,
               u.last_active_at AS lastActiveAt, u.is_demo AS isDemo,
               COUNT(wh.id) AS watchCount,
               COALESCE(SUM(wh.duration_watched_minutes), 0) AS totalWatchMinutes
        FROM users u
        LEFT JOIN watch_history wh ON wh.user_id = u.id
        GROUP BY u.id
        ORDER BY u.registered_at DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const users = rows.filter((u) => {
      if (status && u.status !== status) return false;
      if (search) {
        const hay = `${u.name} ${u.email} ${u.country}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({ users });
  });

  router.patch('/admin/users/:id/status', requireRole(['super_admin', 'moderator']), (req: AuthedRequest, res) => {
    const { status } = req.body || {};
    if (status !== 'active' && status !== 'blocked') {
      res.status(400).json({ error: 'Status must be active or blocked.' });
      return;
    }
    const db = getDb();
    const user = db.prepare('SELECT id, name FROM users WHERE id = ?').get(req.params.id) as
      | { id: string; name: string }
      | undefined;
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, user.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, `${status === 'blocked' ? 'Blocked' : 'Unblocked'} user "${user.name}"`, 'user', user.id, '');
    }
    res.json({ ok: true, status });
  });

  router.get('/admin/users/:id/history', (req, res) => {
    const db = getDb();
    const user = db
      .prepare('SELECT id, name, email, status, country, device_type AS deviceType, registered_at AS registeredAt FROM users WHERE id = ?')
      .get(req.params.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const history = db
      .prepare(`
        SELECT wh.id, wh.duration_watched_minutes AS durationMinutes, wh.progress_percent AS progressPercent,
               wh.device_type AS deviceType, wh.watched_at AS watchedAt,
               m.id AS movieId, m.title AS movieTitle, m.poster_url AS posterUrl
        FROM watch_history wh
        JOIN movies m ON m.id = wh.movie_id
        WHERE wh.user_id = ?
        ORDER BY wh.watched_at DESC
      `)
      .all(req.params.id);
    res.json({ user, history });
  });

  router.delete('/admin/users/:id', requireRole(['super_admin', 'moderator']), (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.prepare('SELECT id, name FROM users WHERE id = ?').get(req.params.id) as
      | { id: string; name: string }
      | undefined;
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    db.prepare('DELETE FROM watch_history WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM comments_reviews WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Deleted user "${user.name}"`, 'user', user.id, 'Permanently deleted user account');
    }
    res.json({ ok: true });
  });

  router.get('/admin/comments', (req, res) => {
    const db = getDb();
    const status = String(req.query.status || '').trim();
    const rows = db
      .prepare(`
        SELECT c.id, c.movie_id AS movieId, c.author_name AS authorName, c.rating, c.comment,
               c.status, c.created_at AS createdAt, c.is_demo AS isDemo, m.title AS movieTitle
        FROM comments_reviews c
        JOIN movies m ON m.id = c.movie_id
        ORDER BY c.created_at DESC
      `)
      .all() as Array<Record<string, unknown>>;
    const comments = status ? rows.filter((r) => r.status === status) : rows;
    res.json({ comments });
  });

  router.patch('/admin/comments/:id', requireRole(['super_admin', 'moderator', 'content_manager']), (req: AuthedRequest, res) => {
    const { status } = req.body || {};
    if (!['approved', 'pending', 'hidden'].includes(status)) {
      res.status(400).json({ error: 'Invalid moderation status.' });
      return;
    }
    const db = getDb();
    db.prepare('UPDATE comments_reviews SET status = ? WHERE id = ?').run(status, req.params.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Set review status to ${status}`, 'review', req.params.id, '');
    }
    res.json({ ok: true });
  });

  router.delete('/admin/comments/:id', requireRole(['super_admin', 'moderator']), (req: AuthedRequest, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT id FROM comments_reviews WHERE id = ?').get(req.params.id) as
      | { id: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Comment or review not found.' });
      return;
    }
    db.prepare('DELETE FROM comments_reviews WHERE id = ?').run(existing.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, 'Deleted comment/review', 'review', existing.id, '');
    }
    res.json({ ok: true });
  });

  router.get('/admin/watch-history', (_req, res) => {
    const db = getDb();
    const history = db
      .prepare(`
        SELECT wh.id, wh.viewer_label AS viewerLabel, wh.duration_watched_minutes AS durationMinutes,
               wh.progress_percent AS progressPercent, wh.device_type AS deviceType,
               wh.watched_at AS watchedAt, wh.is_demo AS isDemo,
               m.id AS movieId, m.title AS movieTitle, m.poster_url AS posterUrl
        FROM watch_history wh
        JOIN movies m ON m.id = wh.movie_id
        ORDER BY wh.watched_at DESC
        LIMIT 100
      `)
      .all();
    res.json({ history });
  });

  router.delete('/admin/watch-history/:id', requireRole(['super_admin', 'moderator']), (req: AuthedRequest, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT id FROM watch_history WHERE id = ?').get(req.params.id) as
      | { id: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Watch history entry not found.' });
      return;
    }
    db.prepare('DELETE FROM watch_history WHERE id = ?').run(existing.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, 'Deleted watch history log', 'watch_history', existing.id, '');
    }
    res.json({ ok: true });
  });

  router.get('/admin/reports', (req, res) => {
    const db = getDb();
    const status = String(req.query.status || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();
    const rows = db
      .prepare(`
        SELECT id, movie_id AS movieId, movie_title AS movieTitle, reporter_label AS reporterLabel,
               reporter_email AS reporterEmail, issues_json AS issuesJson,
               reason, details, status, created_at AS createdAt, resolved_at AS resolvedAt, is_demo AS isDemo
        FROM reports ORDER BY created_at DESC
      `)
      .all() as Array<{
        id: string;
        movieId: string;
        movieTitle: string;
        reporterLabel: string;
        reporterEmail: string;
        issuesJson: string;
        reason: string;
        details: string;
        status: string;
        createdAt: string;
        resolvedAt: string | null;
        isDemo: number;
      }>;

    const mapped = rows.map(({ issuesJson, ...rest }) => ({
      ...rest,
      issues: safeJsonArray<string>(String(issuesJson || '[]'), []),
    }));

    const reports = mapped.filter((r) => {
      if (status && r.status !== status) return false;
      if (search) {
        const hay = `${r.movieTitle || ''} ${r.reason || ''} ${r.details || ''} ${r.reporterEmail || ''} ${r.reporterLabel || ''} ${r.issues.join(' ')}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });
    res.json({ reports });
  });

  router.patch('/admin/reports/:id', requireRole(['super_admin', 'moderator', 'content_manager']), (req: AuthedRequest, res) => {
    const { status } = req.body || {};
    if (!['open', 'resolved', 'dismissed'].includes(status)) {
      res.status(400).json({ error: 'Invalid report status.' });
      return;
    }
    const db = getDb();
    db.prepare(
      `UPDATE reports SET status = ?, resolved_at = CASE WHEN ? = 'open' THEN NULL ELSE datetime('now') END WHERE id = ?`
    ).run(status, status, req.params.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Marked user report as ${status}`, 'report', req.params.id, '');
    }
    res.json({ ok: true });
  });

  router.delete('/admin/reports/:id', requireRole(['super_admin', 'moderator']), (req: AuthedRequest, res) => {
    const db = getDb();
    const existing = db
      .prepare('SELECT id, movie_title FROM reports WHERE id = ?')
      .get(req.params.id) as { id: string; movie_title: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'User report not found.' });
      return;
    }
    db.prepare('DELETE FROM reports WHERE id = ?').run(existing.id);
    if (req.adminSession) {
      recordActivity(
        req.adminSession,
        `Deleted user report for "${existing.movie_title}"`,
        'report',
        existing.id,
        ''
      );
    }
    res.json({ ok: true });
  });

  router.get('/admin/notifications', (_req, res) => {
    const db = getDb();
    const notifications = db
      .prepare(`
        SELECT id, title, message, category, is_read AS isRead, created_at AS createdAt, is_demo AS isDemo
        FROM notifications ORDER BY is_read ASC, created_at DESC LIMIT 50
      `)
      .all();
    res.json({ notifications });
  });

  router.patch('/admin/notifications/:id', (req, res) => {
    const db = getDb();
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  router.delete('/admin/notifications/:id', requireRole(['super_admin', 'moderator', 'content_manager']), (req: AuthedRequest, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT id FROM notifications WHERE id = ?').get(req.params.id) as
      | { id: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    db.prepare('DELETE FROM notifications WHERE id = ?').run(existing.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, 'Deleted notification', 'notification', existing.id, '');
    }
    res.json({ ok: true });
  });

  router.post('/admin/notifications/read-all', (_req, res) => {
    const db = getDb();
    db.prepare('UPDATE notifications SET is_read = 1').run();
    res.json({ ok: true });
  });

  // ==========================================
  // 6. ANALYTICS
  // ==========================================

  router.get('/admin/analytics', (_req, res) => {
    const db = getDb();
    const monthlySeries = db
      .prepare(
        `SELECT day_label AS label, views, watch_minutes AS watchMinutes, new_users AS newUsers, is_demo AS isDemo
         FROM analytics_daily ORDER BY sort_order ASC`
      )
      .all();

    const mostWatched = db
      .prepare(
        `SELECT id, title, poster_url AS posterUrl, views_count AS viewsCount, watch_time_minutes AS watchTimeMinutes, release_year AS releaseYear
         FROM movies ORDER BY views_count DESC LIMIT 8`
      )
      .all();

    const allMovies = db
      .prepare('SELECT categories_json, views_count FROM movies')
      .all() as Array<{ categories_json: string; views_count: number }>;
    const catTotals = new Map<string, number>();
    for (const m of allMovies) {
      for (const cat of safeJsonArray<string>(m.categories_json, [])) {
        catTotals.set(cat, (catTotals.get(cat) || 0) + (m.views_count || 0));
      }
    }
    const popularCategories = Array.from(catTotals.entries())
      .map(([name, views]) => ({ name, views }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 8);

    const activeUsersRow = db
      .prepare(`
        SELECT
          COUNT(*) AS totalUsers,
          SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS activeUsers,
          SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END) AS blockedUsers
        FROM users
      `)
      .get();

    const deviceStats = db
      .prepare(
        `SELECT device_type AS device, COUNT(*) AS sessions FROM watch_history GROUP BY device_type ORDER BY sessions DESC`
      )
      .all();

    const liveEventStats = db
      .prepare(
        `SELECT COUNT(*) AS liveViews, COALESCE(SUM(duration_watched_minutes), 0) AS liveWatchMinutes FROM watch_history WHERE is_demo = 0`
      )
      .get() as { liveViews: number; liveWatchMinutes: number };

    res.json({
      summary: {
        dailyViews: 1940 + liveEventStats.liveViews,
        weeklyViews: 14280 + liveEventStats.liveViews,
        monthlyViews: 58900 + liveEventStats.liveViews,
        liveViews: liveEventStats.liveViews,
        liveWatchMinutes: liveEventStats.liveWatchMinutes,
      },
      monthlySeries,
      mostWatched,
      popularCategories,
      userSummary: activeUsersRow,
      deviceStats,
    });
  });

  // ==========================================
  // 7. ADMIN MANAGEMENT & SECURITY LOGS
  // ==========================================

  router.get('/admin/admins', (_req, res) => {
    const db = getDb();
    const admins = db
      .prepare(
        `SELECT id, name, email, role, status, last_login_at AS lastLoginAt, created_at AS createdAt
         FROM admins ORDER BY created_at ASC`
      )
      .all();
    res.json({ admins });
  });

  router.post('/admin/admins', requireRole(['super_admin']), (_req: AuthedRequest, res) => {
    res.status(403).json({
      error: 'Owner-only mode is active: other users are not permitted to access the Admin Panel.',
    });
  });

  router.patch('/admin/admins/:id', requireRole(['super_admin']), (req: AuthedRequest, res) => {
    const { role, status } = req.body || {};
    const db = getDb();
    const target = db.prepare('SELECT id, name, role, status FROM admins WHERE id = ?').get(req.params.id) as
      | { id: string; name: string; role: string; status: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'Admin not found.' });
      return;
    }
    if (req.adminSession?.sub === target.id && status === 'disabled') {
      res.status(400).json({ error: 'You cannot disable your own active Super Admin session.' });
      return;
    }
    const nextRole = ['super_admin', 'content_manager', 'moderator'].includes(role) ? role : target.role;
    const nextStatus = status === 'disabled' || status === 'active' ? status : target.status;
    db.prepare('UPDATE admins SET role = ?, status = ? WHERE id = ?').run(nextRole, nextStatus, target.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Updated admin "${target.name}"`, 'admin', target.id, `${nextRole} · ${nextStatus}`);
    }
    res.json({ ok: true });
  });

  router.delete('/admin/admins/:id', requireRole(['super_admin']), (req: AuthedRequest, res) => {
    if (req.adminSession?.sub === req.params.id) {
      res.status(400).json({ error: 'You cannot delete your own active account.' });
      return;
    }
    const db = getDb();
    const target = db.prepare('SELECT id, name FROM admins WHERE id = ?').get(req.params.id) as
      | { id: string; name: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'Admin not found.' });
      return;
    }
    db.prepare('DELETE FROM admins WHERE id = ?').run(target.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Removed admin "${target.name}"`, 'admin', target.id, '');
    }
    res.json({ ok: true });
  });

  router.get('/admin/activity-logs', (_req, res) => {
    const db = getDb();
    const logs = db
      .prepare(
        `SELECT id, actor_name AS actorName, actor_role AS actorRole, action, target_type AS targetType,
                target_id AS targetId, details, created_at AS createdAt
         FROM activity_logs ORDER BY created_at DESC LIMIT 100`
      )
      .all();
    res.json({ logs });
  });

  // ==========================================
  // 8. SITE SETTINGS
  // ==========================================

  router.get('/admin/settings', (_req, res) => {
    const db = getDb();
    res.json({ settings: getAllSettingsMap(db) });
  });

  router.put('/admin/settings', requireRole(['super_admin']), (req: AuthedRequest, res) => {
    const incoming = req.body?.settings;
    if (!incoming || typeof incoming !== 'object') {
      res.status(400).json({ error: 'Settings payload is required.' });
      return;
    }

    const db = getDb();
    const upsert = db.prepare(`
      INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?)
      ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value
    `);

    const allowedKeys = new Set([
      'site_name',
      'site_tagline',
      'site_logo',
      'site_favicon',
      'site_description',
      'theme_accent',
      'theme_secondary',
      'homepage_hero_title',
      'homepage_featured_enabled',
      'social_youtube',
      'social_github',
      'social_instagram',
      'social_facebook',
      'social_telegram',
      'social_email',
      'social_linkedin',
      'seo_keywords',
      'seo_og_image',
      'maintenance_mode',
      'maintenance_message',
      'ads_enabled',
      'ads_interval_seconds',
      'ads_initial_delay_seconds',
      'ads_max_per_session',
      'ads_placements',
      'welcome_notice_enabled',
      'welcome_notice_title',
      'welcome_notice_message',
    ]);

    for (const [key, rawVal] of Object.entries(incoming as Record<string, unknown>)) {
      if (!allowedKeys.has(key)) continue;
      let val = String(rawVal ?? '').trim();
      if (key.startsWith('social_') && key !== 'social_email') {
        val = sanitizeDisplayUrl(val);
      }
      upsert.run(key, val);
    }

    if (req.adminSession) {
      recordActivity(req.adminSession, 'Updated platform settings', 'settings', 'site', 'Saved global site configuration');
    }

    notifyCatalogChanged('settings-updated');
    res.json({ settings: getAllSettingsMap(db), ok: true });
  });

  registerVisitorAndSectionRoutes({
    router,
    requireAdminAuth,
    requireRole,
    recordActivity,
    notifyCatalogChanged,
    onBlockedIpsChanged: options.onBlockedIpsChanged,
  });

  return router;
}
