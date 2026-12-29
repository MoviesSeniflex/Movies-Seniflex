import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { NextFunction, Request, Response, Router } from 'express';
import { getDb, safeJsonArray } from './db.ts';
import { sanitizeDisplayUrl, type SessionPayload } from './security.ts';
import {
  computeIdleCappedDeltaSeconds,
  csvEscapeCell,
  extractClientIp,
  extractUtmParams,
  generateReferralCode,
  generateVisitorId,
  isBotUserAgent,
  isPrivateIp,
  isValidVisitorId,
  lookupGeoForIp,
  normalizeIp,
  parseUserAgentAndHints,
  sanitizePagePath,
} from './visitorIntelligence.ts';

interface AuthedRequest extends Request {
  adminSession?: SessionPayload;
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

export interface VisitorRoutesDeps {
  router: Router;
  requireAdminAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireRole: (roles: Array<SessionPayload['role']>) => (req: AuthedRequest, res: Response, next: NextFunction) => void;
  recordActivity: (
    session: Pick<SessionPayload, 'sub' | 'name' | 'role'>,
    action: string,
    targetType: string,
    targetId: string,
    details: string
  ) => void;
  notifyCatalogChanged: (reason: string) => void;
  onBlockedIpsChanged?: () => void;
}

function formatIsoDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function registerVisitorAndSectionRoutes({
  router,
  requireAdminAuth,
  requireRole,
  recordActivity,
  notifyCatalogChanged,
  onBlockedIpsChanged,
}: VisitorRoutesDeps): void {
  const publicVideosDir = path.resolve(process.cwd(), 'public', 'videos');

  // ==========================================
  // PUBLIC VISITOR TRACKING & REFERRAL ROUTES
  // ==========================================

  router.get('/track/blocked-status', (req, res) => {
    const ip = extractClientIp(req);
    const db = getDb();
    const row = db
      .prepare('SELECT id, reason, created_at AS createdAt FROM blocked_ips WHERE ip_address = ?')
      .get(ip) as { id: string; reason: string; createdAt: string } | undefined;
    res.json({ blocked: Boolean(row), ip, reason: row?.reason || '' });
  });

  router.post('/track/visit', async (req, res) => {
    try {
      const body = req.body || {};
      const db = getDb();
      const ip = extractClientIp(req);
      const rawUa = String(req.headers['user-agent'] || '');
      const device = parseUserAgentAndHints(rawUa, {
        model: body.deviceModel,
        platform: body.platform,
        platformVersion: body.platformVersion,
        architecture: body.architecture,
        fullVersionList: body.fullVersionList,
        mobile: body.isMobile,
        screenResolution: body.screenResolution,
        viewport: body.viewport,
        language: body.language,
        timezone: body.timezone,
        cpuCores: body.cpuCores,
        deviceMemory: body.deviceMemory,
        touchPoints: body.touchPoints,
        connectionType: body.connectionType,
        downlink: body.downlink,
        rtt: body.rtt,
        saveData: body.saveData,
        networkInfo: body.networkInfo,
      });

      const requestedVisitorId = isValidVisitorId(body.visitorId) ? body.visitorId.trim() : '';
      const requestedSessionId = isValidVisitorId(body.sessionId) ? body.sessionId.trim() : '';
      const pagePath = sanitizePagePath(body.pagePath || '/');
      const landingPage = sanitizePagePath(body.landingPage || pagePath);
      const pageTitle = String(body.pageTitle || '').trim().slice(0, 180);
      const referrer = String(body.referrer || '').trim().slice(0, 300);
      const loggedInUserId = String(body.loggedInUserId || '').trim().slice(0, 100);
      const rawRef = String(body.referralCode || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      const isNewSessionFlag = Boolean(body.isNewSession);
      const utm = extractUtmParams(
        {
          utmSource: body.utmSource,
          utmMedium: body.utmMedium,
          utmCampaign: body.utmCampaign,
          utmTerm: body.utmTerm,
          utmContent: body.utmContent,
        },
        pagePath
      );

      // Identify visitor strictly by anonymous first-party visitor ID (never merge solely by IP)
      const visitorId = requestedVisitorId || generateVisitorId();
      const existingVisitor = db
        .prepare('SELECT id, total_visits, is_returning, initial_referral_code FROM visitors WHERE id = ?')
        .get(visitorId) as
        | { id: string; total_visits: number; is_returning: number; initial_referral_code: string }
        | undefined;

      const geo = await lookupGeoForIp(ip, String(body.connectionType || body.networkInfo || ''));
      const isLocal = geo.isLocal || isPrivateIp(ip);
      const nowMs = Date.now();
      let isNewVisitor = false;

      // Determine session creation FIRST so total_visits only increments on genuinely new sessions
      let sessionId = requestedSessionId;
      let existingSession: { id: string } | undefined;
      if (sessionId) {
        existingSession = db
          .prepare('SELECT id FROM visitor_sessions WHERE id = ? AND visitor_id = ?')
          .get(sessionId, visitorId) as { id: string } | undefined;
      }
      const createdNewSession = !existingSession || isNewSessionFlag;
      if (createdNewSession) {
        sessionId = makeId('ses');
      }

      if (!existingVisitor) {
        isNewVisitor = true;
        db.prepare(`
          INSERT INTO visitors (
            id, ip_address, logged_in_user_id, first_visit_at, last_visit_at, last_seen_at,
            total_visits, total_page_views, total_downloads, total_shares, total_searches, total_watches,
            total_duration_seconds, is_returning, device_brand, device_model, device_type,
            os_name, os_version, browser_name, browser_version, user_agent, screen_resolution,
            viewport, language, timezone, cpu_cores, device_memory, touch_points,
            connection_type, downlink, rtt, save_data,
            country, country_code, city, region, latitude, longitude,
            isp, connection_provider, network_info, asn,
            is_vpn, is_proxy, is_tor, is_hosting, risk_score, risk_flags,
            is_bot, bot_name, is_local,
            referrer, landing_page, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
            last_page_path, initial_referral_code
          ) VALUES (
            ?, ?, ?, datetime('now'), datetime('now'), datetime('now'),
            1, 1, 0, 0, 0, 0,
            0, 0, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?,
            ?, ?
          )
        `).run(
          visitorId,
          ip,
          loggedInUserId,
          device.deviceBrand,
          device.deviceModel,
          device.deviceType,
          device.osName,
          device.osVersion,
          device.browserName,
          device.browserVersion,
          device.userAgent,
          device.screenResolution,
          device.viewport,
          device.language,
          device.timezone,
          device.cpuCores,
          device.deviceMemory,
          device.touchPoints,
          device.connectionType,
          device.downlink,
          device.rtt,
          device.saveData ? 1 : 0,
          geo.country,
          geo.countryCode,
          geo.city,
          geo.region,
          geo.latitude,
          geo.longitude,
          geo.isp,
          geo.connectionProvider,
          geo.networkInfo,
          geo.asn,
          geo.isVpn ? 1 : 0,
          geo.isProxy ? 1 : 0,
          geo.isTor ? 1 : 0,
          geo.isHosting ? 1 : 0,
          geo.riskScore,
          geo.riskFlags.join(','),
          device.isBot ? 1 : 0,
          device.botName,
          isLocal ? 1 : 0,
          referrer,
          landingPage,
          utm.utmSource,
          utm.utmMedium,
          utm.utmCampaign,
          utm.utmTerm,
          utm.utmContent,
          pagePath,
          rawRef
        );
      } else {
        // Strictly increment total_visits ONLY when a genuinely new session is started
        const bumpVisit = createdNewSession ? 1 : 0;
        db.prepare(`
          UPDATE visitors SET
            ip_address = ?,
            logged_in_user_id = CASE WHEN ? != '' THEN ? ELSE logged_in_user_id END,
            last_visit_at = CASE WHEN ? = 1 THEN datetime('now') ELSE last_visit_at END,
            last_seen_at = datetime('now'),
            total_visits = total_visits + ?,
            total_page_views = total_page_views + 1,
            is_returning = CASE WHEN ? = 1 OR total_visits >= 2 THEN 1 ELSE is_returning END,
            device_brand = CASE WHEN ? != 'Unknown' THEN ? ELSE device_brand END,
            device_model = CASE WHEN ? != 'Unknown' THEN ? ELSE device_model END,
            device_type = CASE WHEN ? != 'Unknown' THEN ? ELSE device_type END,
            os_name = CASE WHEN ? != 'Unknown' THEN ? ELSE os_name END,
            os_version = CASE WHEN ? != 'Unknown' THEN ? ELSE os_version END,
            browser_name = CASE WHEN ? != 'Unknown' THEN ? ELSE browser_name END,
            browser_version = CASE WHEN ? != 'Unknown' THEN ? ELSE browser_version END,
            user_agent = ?,
            screen_resolution = CASE WHEN ? != 'Unknown' THEN ? ELSE screen_resolution END,
            viewport = CASE WHEN ? != 'Unknown' THEN ? ELSE viewport END,
            language = CASE WHEN ? != 'Unknown' THEN ? ELSE language END,
            timezone = CASE WHEN ? != 'Unknown' THEN ? ELSE timezone END,
            cpu_cores = COALESCE(?, cpu_cores),
            device_memory = COALESCE(?, device_memory),
            touch_points = COALESCE(?, touch_points),
            connection_type = CASE WHEN ? != 'Unknown' THEN ? ELSE connection_type END,
            downlink = COALESCE(?, downlink),
            rtt = COALESCE(?, rtt),
            save_data = ?,
            country = CASE WHEN ? != 'Unknown' THEN ? ELSE country END,
            country_code = CASE WHEN ? != '' THEN ? ELSE country_code END,
            city = CASE WHEN ? != 'Unknown' THEN ? ELSE city END,
            region = CASE WHEN ? != 'Unknown' THEN ? ELSE region END,
            latitude = COALESCE(?, latitude),
            longitude = COALESCE(?, longitude),
            isp = CASE WHEN ? != 'Unknown' THEN ? ELSE isp END,
            connection_provider = CASE WHEN ? != 'Unknown' THEN ? ELSE connection_provider END,
            network_info = CASE WHEN ? != 'Unknown' THEN ? ELSE network_info END,
            asn = CASE WHEN ? != '' THEN ? ELSE asn END,
            is_vpn = ?,
            is_proxy = ?,
            is_tor = ?,
            is_hosting = ?,
            risk_score = ?,
            risk_flags = ?,
            is_bot = CASE WHEN ? = 1 THEN 1 ELSE is_bot END,
            bot_name = CASE WHEN ? != '' THEN ? ELSE bot_name END,
            is_local = ?,
            referrer = CASE WHEN referrer = '' AND ? != '' THEN ? ELSE referrer END,
            utm_source = CASE WHEN ? != '' THEN ? ELSE utm_source END,
            utm_medium = CASE WHEN ? != '' THEN ? ELSE utm_medium END,
            utm_campaign = CASE WHEN ? != '' THEN ? ELSE utm_campaign END,
            utm_term = CASE WHEN ? != '' THEN ? ELSE utm_term END,
            utm_content = CASE WHEN ? != '' THEN ? ELSE utm_content END,
            last_page_path = ?,
            updated_at = datetime('now')
          WHERE id = ?
        `).run(
          ip,
          loggedInUserId,
          loggedInUserId,
          bumpVisit,
          bumpVisit,
          bumpVisit,
          device.deviceBrand,
          device.deviceBrand,
          device.deviceModel,
          device.deviceModel,
          device.deviceType,
          device.deviceType,
          device.osName,
          device.osName,
          device.osVersion,
          device.osVersion,
          device.browserName,
          device.browserName,
          device.browserVersion,
          device.browserVersion,
          device.userAgent,
          device.screenResolution,
          device.screenResolution,
          device.viewport,
          device.viewport,
          device.language,
          device.language,
          device.timezone,
          device.timezone,
          device.cpuCores,
          device.deviceMemory,
          device.touchPoints,
          device.connectionType,
          device.connectionType,
          device.downlink,
          device.rtt,
          device.saveData ? 1 : 0,
          geo.country,
          geo.country,
          geo.countryCode,
          geo.countryCode,
          geo.city,
          geo.city,
          geo.region,
          geo.region,
          geo.latitude,
          geo.longitude,
          geo.isp,
          geo.isp,
          geo.connectionProvider,
          geo.connectionProvider,
          geo.networkInfo,
          geo.networkInfo,
          geo.asn,
          geo.asn,
          geo.isVpn ? 1 : 0,
          geo.isProxy ? 1 : 0,
          geo.isTor ? 1 : 0,
          geo.isHosting ? 1 : 0,
          geo.riskScore,
          geo.riskFlags.join(','),
          device.isBot ? 1 : 0,
          device.botName,
          device.botName,
          isLocal ? 1 : 0,
          referrer,
          referrer,
          utm.utmSource,
          utm.utmSource,
          utm.utmMedium,
          utm.utmMedium,
          utm.utmCampaign,
          utm.utmCampaign,
          utm.utmTerm,
          utm.utmTerm,
          utm.utmContent,
          utm.utmContent,
          pagePath,
          visitorId
        );
      }

      if (createdNewSession) {
        db.prepare(`
          INSERT INTO visitor_sessions (
            id, visitor_id, ip_address, started_at, last_heartbeat_at, last_heartbeat_ms,
            duration_seconds, page_views, is_active, entry_page, referral_code, device_type, country
          ) VALUES (?, ?, ?, datetime('now'), datetime('now'), ?, 0, 1, 1, ?, ?, ?, ?)
        `).run(sessionId, visitorId, ip, nowMs, pagePath, rawRef, device.deviceType, geo.country);
      } else {
        db.prepare(`
          UPDATE visitor_sessions SET
            last_heartbeat_at = datetime('now'),
            last_heartbeat_ms = ?,
            page_views = page_views + 1,
            is_active = 1
          WHERE id = ?
        `).run(nowMs, sessionId);
      }

      // Record page view
      db.prepare(`
        INSERT INTO page_views (id, visitor_id, session_id, page_path, page_title, referrer)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(makeId('pv'), visitorId, sessionId, pagePath, pageTitle, referrer);

      // Record activity timeline entry
      db.prepare(`
        INSERT INTO visitor_activity_logs (id, visitor_id, session_id, event_type, summary, page_path)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        makeId('vlog'),
        visitorId,
        sessionId,
        createdNewSession ? 'visit' : 'pageview',
        createdNewSession
          ? `Started ${isNewVisitor ? 'first' : 'returning'} visit on ${pagePath}${device.isBot ? ` [Bot: ${device.botName}]` : ''}`
          : `Viewed ${pageTitle || pagePath}`,
        pagePath
      );

      // Attribute referral visits when ?ref=<code> is present on a new session
      if (rawRef && createdNewSession) {
        db.prepare(`
          INSERT INTO referral_events (id, referral_code, visitor_id, session_id, is_new_visitor, converted, landing_page)
          VALUES (?, ?, ?, ?, ?, 0, ?)
        `).run(makeId('ref'), rawRef, visitorId, sessionId, isNewVisitor ? 1 : 0, pagePath);

        db.prepare(`UPDATE share_events SET clicks_count = clicks_count + 1 WHERE referral_code = ?`).run(rawRef);

        db.prepare(`
          INSERT INTO visitor_activity_logs (id, visitor_id, session_id, event_type, summary, page_path, metadata_json)
          VALUES (?, ?, ?, 'referral', ?, ?, ?)
        `).run(
          makeId('vlog'),
          visitorId,
          sessionId,
          `Arrived via referral link (${rawRef})`,
          pagePath,
          JSON.stringify({ referralCode: rawRef, isNewVisitor })
        );
      }

      res.status(201).json({
        ok: true,
        visitorId,
        sessionId,
        isNewVisitor,
        isBot: device.isBot,
        isLocal,
      });
    } catch (err) {
      console.error('track/visit error:', err);
      res.status(500).json({ error: 'Unable to record visit event.' });
    }
  });

  router.post('/track/heartbeat', (req, res) => {
    const body = typeof req.body === 'string'
      ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })()
      : req.body || {};
    const { visitorId, sessionId, isVisible = true, activeDeltaSeconds } = body;
    if (!isValidVisitorId(visitorId) || !isValidVisitorId(sessionId)) {
      res.status(400).json({ error: 'Valid visitorId and sessionId required.' });
      return;
    }
    const db = getDb();
    const sessionRow = db
      .prepare('SELECT id, last_heartbeat_ms FROM visitor_sessions WHERE id = ? AND visitor_id = ?')
      .get(sessionId, visitorId) as { id: string; last_heartbeat_ms: number } | undefined;
    if (!sessionRow) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    const nowMs = Date.now();
    const serverCap = computeIdleCappedDeltaSeconds(sessionRow.last_heartbeat_ms, nowMs, 60);
    const clientNum = Number(activeDeltaSeconds);
    const hasClientDelta = Number.isFinite(clientNum) && clientNum >= 0;
    const delta = hasClientDelta
      ? Math.min(60, Math.round(clientNum), Math.max(serverCap, 1))
      : isVisible
      ? serverCap
      : 0;

    db.prepare(`
      UPDATE visitor_sessions SET
        last_heartbeat_at = datetime('now'),
        last_heartbeat_ms = ?,
        duration_seconds = duration_seconds + ?,
        is_active = ?
      WHERE id = ?
    `).run(nowMs, delta, isVisible ? 1 : 0, sessionId);

    db.prepare(`
      UPDATE visitors SET
        total_duration_seconds = total_duration_seconds + ?,
        last_seen_at = datetime('now'),
        updated_at = datetime('now')
      WHERE id = ?
    `).run(delta, visitorId);

    res.json({ ok: true, deltaSeconds: delta });
  });

  router.post('/track/session-end', (req, res) => {
    const body = typeof req.body === 'string'
      ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })()
      : req.body || {};
    const { visitorId, sessionId, activeDeltaSeconds } = body;
    if (!isValidVisitorId(visitorId) || !isValidVisitorId(sessionId)) {
      res.status(400).json({ error: 'Valid visitorId and sessionId required.' });
      return;
    }
    const db = getDb();
    const sessionRow = db
      .prepare('SELECT id, last_heartbeat_ms FROM visitor_sessions WHERE id = ? AND visitor_id = ?')
      .get(sessionId, visitorId) as { id: string; last_heartbeat_ms: number } | undefined;
    if (sessionRow) {
      const nowMs = Date.now();
      const serverCap = computeIdleCappedDeltaSeconds(sessionRow.last_heartbeat_ms, nowMs, 60);
      const clientNum = Number(activeDeltaSeconds);
      const delta = Number.isFinite(clientNum) && clientNum >= 0
        ? Math.min(60, Math.round(clientNum), Math.max(serverCap, 1))
        : serverCap;
      db.prepare(`
        UPDATE visitor_sessions SET
          ended_at = datetime('now'),
          last_heartbeat_at = datetime('now'),
          last_heartbeat_ms = ?,
          duration_seconds = duration_seconds + ?,
          is_active = 0
        WHERE id = ?
      `).run(nowMs, delta, sessionId);
      db.prepare(`
        UPDATE visitors SET
          total_duration_seconds = total_duration_seconds + ?,
          last_seen_at = datetime('now'),
          updated_at = datetime('now')
        WHERE id = ?
      `).run(delta, visitorId);
      db.prepare(`
        INSERT INTO visitor_activity_logs (id, visitor_id, session_id, event_type, summary, page_path)
        VALUES (?, ?, ?, 'session_end', ?, '/')
      `).run(makeId('vlog'), visitorId, sessionId, `Session ended (+${delta}s active)`);
    }
    res.json({ ok: true });
  });

  router.post('/track/search', (req, res) => {
    const { visitorId, sessionId = '', query = '' } = req.body || {};
    const cleanQuery = String(query || '').trim().replace(/[\r\n\t]/g, ' ').slice(0, 120);
    if (!isValidVisitorId(visitorId) || cleanQuery.length < 2) {
      res.status(400).json({ error: 'Valid visitorId and query required.' });
      return;
    }
    const db = getDb();
    if (db.prepare('SELECT id FROM visitors WHERE id = ?').get(visitorId)) {
      db.prepare(`
        UPDATE visitors SET total_searches = total_searches + 1, last_seen_at = datetime('now'), updated_at = datetime('now') WHERE id = ?
      `).run(visitorId);
      db.prepare(`
        INSERT INTO visitor_activity_logs (id, visitor_id, session_id, event_type, summary, page_path, metadata_json)
        VALUES (?, ?, ?, 'search', ?, '/', ?)
      `).run(
        makeId('vlog'),
        visitorId,
        isValidVisitorId(sessionId) ? sessionId : '',
        `Searched for "${cleanQuery}"`,
        JSON.stringify({ query: cleanQuery })
      );
    }
    res.status(201).json({ ok: true });
  });

  router.post('/track/watch', (req, res) => {
    const { visitorId, sessionId = '', movieId = '', title = '' } = req.body || {};
    const cleanMovieId = String(movieId || '').trim().slice(0, 120);
    const cleanTitle = String(title || cleanMovieId || 'movie').trim().replace(/[\r\n\t]/g, ' ').slice(0, 140);
    if (!isValidVisitorId(visitorId) || !cleanMovieId) {
      res.status(400).json({ error: 'Valid visitorId and movieId required.' });
      return;
    }
    const db = getDb();
    if (db.prepare('SELECT id FROM visitors WHERE id = ?').get(visitorId)) {
      db.prepare(`
        UPDATE visitors SET total_watches = total_watches + 1, last_seen_at = datetime('now'), updated_at = datetime('now') WHERE id = ?
      `).run(visitorId);
      db.prepare(`
        INSERT INTO visitor_activity_logs (id, visitor_id, session_id, event_type, summary, page_path, metadata_json)
        VALUES (?, ?, ?, 'watch', ?, ?, ?)
      `).run(
        makeId('vlog'),
        visitorId,
        isValidVisitorId(sessionId) ? sessionId : '',
        `Started watching "${cleanTitle}"`,
        `/watch/${cleanMovieId}`,
        JSON.stringify({ movieId: cleanMovieId, title: cleanTitle })
      );
    }
    res.status(201).json({ ok: true });
  });

  // Privacy-respecting screenshot / screen-capture attempt log (never captures screens!)
  router.post('/track/capture-event', (req, res) => {
    const { visitorId, sessionId = '', method = 'unknown', pagePath = '/', details = '' } = req.body || {};
    if (!isValidVisitorId(visitorId)) {
      res.status(400).json({ error: 'Valid visitorId required.' });
      return;
    }
    const safeMethods = new Set([
      'printscreen_key',
      'display_media_api',
      'capture_button',
      'clipboard_copy',
      'visibility_shortcut',
      'context_save',
    ]);
    const safeMethod = safeMethods.has(method) ? method : 'unknown';
    const cleanPath = sanitizePagePath(pagePath);
    const cleanDetails = String(details || '').trim().slice(0, 180);

    const db = getDb();
    const visitor = db.prepare('SELECT id FROM visitors WHERE id = ?').get(visitorId);
    if (!visitor) {
      res.status(404).json({ error: 'Visitor not found.' });
      return;
    }

    db.prepare(`
      INSERT INTO visitor_activity_logs (id, visitor_id, session_id, event_type, summary, page_path, detection_method, metadata_json)
      VALUES (?, ?, ?, 'capture_attempt', ?, ?, ?, ?)
    `).run(
      makeId('vlog'),
      visitorId,
      isValidVisitorId(sessionId) ? sessionId : '',
      `Browser-detected capture/copy event (${safeMethod})${cleanDetails ? `: ${cleanDetails}` : ''}`,
      cleanPath,
      safeMethod,
      JSON.stringify({
        disclaimer: 'Browser-supported events only; OS shortcuts and external cameras cannot be detected.',
      })
    );

    res.status(201).json({ ok: true });
  });

  router.post('/track/share', (req, res) => {
    const {
      visitorId,
      sessionId = '',
      movieId = '',
      platform = 'copy_link',
      targetPath = '/',
    } = req.body || {};
    const db = getDb();
    const safeVisitorId = isValidVisitorId(visitorId) ? visitorId : '';
    const safeSessionId = isValidVisitorId(sessionId) ? sessionId : '';
    const safePlatform = String(platform || 'copy_link')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 40) || 'copy_link';
    const cleanPath = sanitizePagePath(targetPath);
    const referralCode = generateReferralCode();
    const separator = cleanPath.includes('?') ? '&' : '?';
    const trackedPath = `${cleanPath}${separator}ref=${referralCode}`;

    if (safeVisitorId) {
      const exists = db.prepare('SELECT id FROM visitors WHERE id = ?').get(safeVisitorId);
      if (exists) {
        db.prepare(`
          INSERT INTO share_events (id, visitor_id, session_id, movie_id, referral_code, platform, target_url)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(makeId('shr'), safeVisitorId, safeSessionId, String(movieId || '').slice(0, 120), referralCode, safePlatform, trackedPath);

        db.prepare(`
          UPDATE visitors SET total_shares = total_shares + 1, updated_at = datetime('now') WHERE id = ?
        `).run(safeVisitorId);

        db.prepare(`
          INSERT INTO visitor_activity_logs (id, visitor_id, session_id, event_type, summary, page_path, metadata_json)
          VALUES (?, ?, ?, 'share', ?, ?, ?)
        `).run(
          makeId('vlog'),
          safeVisitorId,
          safeSessionId,
          `Shared link via ${safePlatform} (ref: ${referralCode})`,
          cleanPath,
          JSON.stringify({ referralCode, platform: safePlatform, movieId: String(movieId || '').slice(0, 120) })
        );
      }
    }

    res.status(201).json({
      ok: true,
      referralCode,
      trackedPath,
    });
  });

  router.post('/track/download-click', (req, res) => {
    const {
      visitorId,
      sessionId = '',
      movieId = '',
      videoId = '',
      fileLabel = 'download',
      sourcePage = '/',
    } = req.body || {};
    const db = getDb();
    const safeVisitorId = isValidVisitorId(visitorId) ? visitorId : '';
    const safeSessionId = isValidVisitorId(sessionId) ? sessionId : '';
    const safeMovieId = String(movieId || '').trim().slice(0, 120);
    const safeVideoId = String(videoId || '').trim().slice(0, 120);
    const safeFileName = String(fileLabel || 'download')
      .replace(/[^a-zA-Z0-9\s._-]/g, '')
      .trim()
      .slice(0, 120) || 'download';
    const cleanPath = sanitizePagePath(sourcePage);
    const ip = extractClientIp(req);

    if (safeVisitorId && db.prepare('SELECT id FROM visitors WHERE id = ?').get(safeVisitorId)) {
      db.prepare(`
        INSERT INTO download_events (
          id, visitor_id, session_id, movie_id, video_id, file_name, file_type,
          file_size_bytes, bytes_sent, status, source_page, ip_address
        ) VALUES (?, ?, ?, ?, ?, ?, 'external/link', 0, 0, 'redirected', ?, ?)
      `).run(makeId('dl'), safeVisitorId, safeSessionId, safeMovieId, safeVideoId, safeFileName, cleanPath, ip);
      db.prepare(`UPDATE visitors SET total_downloads = total_downloads + 1, updated_at = datetime('now') WHERE id = ?`).run(safeVisitorId);
      db.prepare(`UPDATE referral_events SET converted = 1 WHERE visitor_id = ?`).run(safeVisitorId);
      db.prepare(`
        INSERT INTO visitor_activity_logs (id, visitor_id, session_id, event_type, summary, page_path, metadata_json)
        VALUES (?, ?, ?, 'download', ?, ?, ?)
      `).run(
        makeId('vlog'),
        safeVisitorId,
        safeSessionId,
        `Opened direct download link: ${safeFileName}`,
        cleanPath,
        JSON.stringify({ movieId: safeMovieId, videoId: safeVideoId, status: 'redirected' })
      );
    }

    res.status(201).json({ ok: true });
  });

  // Server-verified download tracking endpoint (streams local files with byte verification, logs redirects for external URLs)
  router.get('/download/:movieId/:videoId', (req, res) => {
    const movieId = String(req.params.movieId || '').trim();
    const videoId = String(req.params.videoId || '').trim();
    const visitorId = isValidVisitorId(req.query.vid) ? String(req.query.vid) : '';
    const sessionId = isValidVisitorId(req.query.sid) ? String(req.query.sid) : '';
    const sourcePage = sanitizePagePath(req.query.src || '/');
    const ip = extractClientIp(req);

    const db = getDb();
    const videoRow = db
      .prepare(`
        SELECT mv.id, mv.movie_id, mv.source_name, mv.quality, mv.download_url, mv.mp4_url, m.title AS movie_title
        FROM movie_videos mv
        JOIN movies m ON m.id = mv.movie_id
        WHERE mv.movie_id = ? AND mv.id = ?
      `)
      .get(movieId, videoId) as
      | {
          id: string;
          movie_id: string;
          source_name: string;
          quality: string;
          download_url: string;
          mp4_url: string;
          movie_title: string;
        }
      | undefined;

    if (!videoRow) {
      res.status(404).json({ error: 'Download source not found.' });
      return;
    }

    const rawUrl = (videoRow.download_url || videoRow.mp4_url || '').trim();
    const safeUrl = sanitizeDisplayUrl(rawUrl);
    if (!safeUrl) {
      res.status(404).json({ error: 'No valid download link configured.' });
      return;
    }

    const cleanBaseName = videoRow.movie_title
      .replace(/[^a-zA-Z0-9\s._-]/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 80) || 'movie';
    const fileName = `${cleanBaseName}_${videoRow.quality}.mp4`;
    const dlEventId = makeId('dl');
    const hasVisitor = Boolean(visitorId && db.prepare('SELECT id FROM visitors WHERE id = ?').get(visitorId));

    // Check if local video inside public/videos/
    const isLocalVideo = safeUrl.startsWith('/videos/');
    if (isLocalVideo) {
      const relativeName = path.basename(safeUrl.split('?')[0]);
      const resolvedPath = path.resolve(publicVideosDir, relativeName);
      if (!resolvedPath.startsWith(publicVideosDir + path.sep) || !fs.existsSync(resolvedPath)) {
        res.status(404).json({ error: 'Requested file not available.' });
        return;
      }

      const stat = fs.statSync(resolvedPath);
      if (hasVisitor) {
        db.prepare(`
          INSERT INTO download_events (
            id, visitor_id, session_id, movie_id, video_id, file_name, file_type,
            file_size_bytes, bytes_sent, status, source_page, ip_address
          ) VALUES (?, ?, ?, ?, ?, ?, 'video/mp4', ?, 0, 'initiated', ?, ?)
        `).run(dlEventId, visitorId, sessionId, movieId, videoId, fileName, stat.size, sourcePage, ip);
      }

      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');

      let bytesSent = 0;
      let finalized = false;
      const finalize = (completed: boolean) => {
        if (finalized) return;
        finalized = true;
        if (!hasVisitor) return;
        const status = completed && bytesSent >= stat.size ? 'completed' : 'aborted';
        db.prepare(`UPDATE download_events SET bytes_sent = ?, status = ? WHERE id = ?`).run(
          bytesSent,
          status,
          dlEventId
        );
        if (status === 'completed') {
          db.prepare(`UPDATE visitors SET total_downloads = total_downloads + 1, updated_at = datetime('now') WHERE id = ?`).run(visitorId);
          db.prepare(`UPDATE referral_events SET converted = 1 WHERE visitor_id = ?`).run(visitorId);
        }
        db.prepare(`
          INSERT INTO visitor_activity_logs (id, visitor_id, session_id, event_type, summary, page_path, metadata_json)
          VALUES (?, ?, ?, 'download', ?, ?, ?)
        `).run(
          makeId('vlog'),
          visitorId,
          sessionId,
          `${status === 'completed' ? 'Downloaded' : 'Aborted download of'} ${fileName}`,
          sourcePage,
          JSON.stringify({ movieId, videoId, status, bytesSent, fileSize: stat.size })
        );
      };

      const stream = fs.createReadStream(resolvedPath);
      stream.on('data', (chunk) => {
        bytesSent += chunk.length;
      });
      res.on('finish', () => finalize(true));
      res.on('close', () => finalize(false));
      stream.on('error', () => {
        finalize(false);
        if (!res.headersSent) res.status(500).end();
      });
      stream.pipe(res);
      return;
    }

    // External download URL: record accurate 'redirected' status (we cannot verify external server completion)
    if (hasVisitor) {
      db.prepare(`
        INSERT INTO download_events (
          id, visitor_id, session_id, movie_id, video_id, file_name, file_type,
          file_size_bytes, bytes_sent, status, source_page, ip_address
        ) VALUES (?, ?, ?, ?, ?, ?, 'external/link', 0, 0, 'redirected', ?, ?)
      `).run(dlEventId, visitorId, sessionId, movieId, videoId, fileName, sourcePage, ip);
      db.prepare(`UPDATE visitors SET total_downloads = total_downloads + 1, updated_at = datetime('now') WHERE id = ?`).run(visitorId);
      db.prepare(`UPDATE referral_events SET converted = 1 WHERE visitor_id = ?`).run(visitorId);
      db.prepare(`
        INSERT INTO visitor_activity_logs (id, visitor_id, session_id, event_type, summary, page_path, metadata_json)
        VALUES (?, ?, ?, 'download', ?, ?, ?)
      `).run(
        makeId('vlog'),
        visitorId,
        sessionId,
        `Opened download link for ${fileName} (external redirect)`,
        sourcePage,
        JSON.stringify({ movieId, videoId, status: 'redirected' })
      );
    }
    res.redirect(302, safeUrl);
  });

  // ==========================================
  // ADMIN: USER INFO & VISITOR INTELLIGENCE
  // ==========================================

  router.get('/admin/user-info/overview', requireAdminAuth, (req, res) => {
    const db = getDb();
    const hideBots = String(req.query.hideBots ?? '1') !== '0';
    const filterWhere = hideBots ? 'WHERE is_bot = 0 AND is_local = 0' : '';
    const activeCutoffMs = Date.now() - 2 * 60 * 1000;

    const kpi = db
      .prepare(`
        SELECT
          COUNT(*) AS totalVisitors,
          COALESCE(SUM(CASE WHEN is_returning = 1 THEN 1 ELSE 0 END), 0) AS returningVisitors,
          COALESCE(SUM(CASE WHEN is_returning = 0 THEN 1 ELSE 0 END), 0) AS newVisitors,
          COALESCE(SUM(total_visits), 0) AS totalVisits,
          COALESCE(SUM(total_page_views), 0) AS totalPageViews,
          COALESCE(SUM(total_shares), 0) AS totalShares,
          COALESCE(SUM(total_searches), 0) AS totalSearches,
          COALESCE(SUM(total_watches), 0) AS totalWatches,
          COALESCE(SUM(CASE WHEN is_vpn = 1 OR is_proxy = 1 OR is_tor = 1 THEN 1 ELSE 0 END), 0) AS vpnProxyVisitors,
          COALESCE(SUM(CASE WHEN risk_score >= 50 THEN 1 ELSE 0 END), 0) AS highRiskVisitors,
          COALESCE(AVG(NULLIF(total_duration_seconds, 0)), 0) AS avgDurationSeconds
        FROM visitors
        ${filterWhere}
      `)
      .get() as Record<string, number>;

    const botAndLocalCounts = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN is_bot = 1 THEN 1 ELSE 0 END), 0) AS botsCount,
          COALESCE(SUM(CASE WHEN is_local = 1 THEN 1 ELSE 0 END), 0) AS localCount
        FROM visitors
      `)
      .get() as { botsCount: number; localCount: number };

    const todayVisitors = db
      .prepare(`SELECT COUNT(*) AS cnt FROM visitors ${filterWhere ? `${filterWhere} AND` : 'WHERE'} date(COALESCE(NULLIF(last_seen_at, ''), last_visit_at)) = date('now')`)
      .get() as { cnt: number };

    const activeNow = db
      .prepare(`
        SELECT COUNT(DISTINCT s.visitor_id) AS cnt
        FROM visitor_sessions s
        JOIN visitors v ON v.id = s.visitor_id
        WHERE s.is_active = 1 AND s.last_heartbeat_ms >= ?
        ${hideBots ? 'AND v.is_bot = 0 AND v.is_local = 0' : ''}
      `)
      .get(activeCutoffMs) as { cnt: number };

    const downloadsCount = db
      .prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed, SUM(CASE WHEN status = 'redirected' THEN 1 ELSE 0 END) AS redirected, SUM(CASE WHEN status = 'aborted' THEN 1 ELSE 0 END) AS aborted FROM download_events`)
      .get() as { total: number; completed: number; redirected: number; aborted: number };

    const referralCount = db
      .prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN is_new_visitor = 1 THEN 1 ELSE 0 END) AS newUsers, SUM(CASE WHEN converted = 1 THEN 1 ELSE 0 END) AS converted FROM referral_events`)
      .get() as { total: number; newUsers: number; converted: number };

    const captureCount = db
      .prepare(`SELECT COUNT(*) AS cnt FROM visitor_activity_logs WHERE event_type = 'capture_attempt'`)
      .get() as { cnt: number };

    const blockedCount = db
      .prepare(`SELECT COUNT(*) AS cnt FROM blocked_ips`)
      .get() as { cnt: number };

    // Time-series charts: daily (last 14 days)
    const dailyRows = db
      .prepare(`
        SELECT date(s.started_at) AS day, COUNT(*) AS visits, COUNT(DISTINCT s.visitor_id) AS uniqueVisitors
        FROM visitor_sessions s
        JOIN visitors v ON v.id = s.visitor_id
        WHERE s.started_at >= datetime('now', '-14 days')
        ${hideBots ? 'AND v.is_bot = 0 AND v.is_local = 0' : ''}
        GROUP BY date(s.started_at)
        ORDER BY day ASC
      `)
      .all() as Array<{ day: string; visits: number; uniqueVisitors: number }>;

    const dailyMap = new Map(dailyRows.map((r) => [r.day, r]));
    const dailySeries: Array<{ label: string; visits: number; uniqueVisitors: number }> = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() - i);
      const key = formatIsoDayKey(d);
      const hit = dailyMap.get(key);
      dailySeries.push({
        label: key.slice(5),
        visits: hit?.visits || 0,
        uniqueVisitors: hit?.uniqueVisitors || 0,
      });
    }

    const weeklySeries = db
      .prepare(`
        SELECT strftime('%Y-W%W', s.started_at) AS label, COUNT(*) AS visits, COUNT(DISTINCT s.visitor_id) AS uniqueVisitors
        FROM visitor_sessions s
        JOIN visitors v ON v.id = s.visitor_id
        WHERE s.started_at >= datetime('now', '-84 days')
        ${hideBots ? 'AND v.is_bot = 0 AND v.is_local = 0' : ''}
        GROUP BY label
        ORDER BY label ASC
        LIMIT 12
      `)
      .all() as Array<{ label: string; visits: number; uniqueVisitors: number }>;

    const monthlySeries = db
      .prepare(`
        SELECT strftime('%Y-%m', s.started_at) AS label, COUNT(*) AS visits, COUNT(DISTINCT s.visitor_id) AS uniqueVisitors
        FROM visitor_sessions s
        JOIN visitors v ON v.id = s.visitor_id
        WHERE s.started_at >= datetime('now', '-365 days')
        ${hideBots ? 'AND v.is_bot = 0 AND v.is_local = 0' : ''}
        GROUP BY label
        ORDER BY label ASC
        LIMIT 12
      `)
      .all() as Array<{ label: string; visits: number; uniqueVisitors: number }>;

    const deviceBrands = db
      .prepare(`SELECT device_brand AS label, COUNT(*) AS count FROM visitors ${filterWhere} GROUP BY device_brand ORDER BY count DESC LIMIT 10`)
      .all() as Array<{ label: string; count: number }>;

    const browsers = db
      .prepare(`SELECT browser_name AS label, COUNT(*) AS count FROM visitors ${filterWhere} GROUP BY browser_name ORDER BY count DESC LIMIT 8`)
      .all() as Array<{ label: string; count: number }>;

    const countries = db
      .prepare(`SELECT country AS label, COUNT(*) AS count FROM visitors ${filterWhere} GROUP BY country ORDER BY count DESC LIMIT 10`)
      .all() as Array<{ label: string; count: number }>;

    const deviceTypes = db
      .prepare(`SELECT device_type AS label, COUNT(*) AS count FROM visitors ${filterWhere} GROUP BY device_type ORDER BY count DESC`)
      .all() as Array<{ label: string; count: number }>;

    const isps = db
      .prepare(`SELECT isp AS label, COUNT(*) AS count FROM visitors ${filterWhere} GROUP BY isp ORDER BY count DESC LIMIT 8`)
      .all() as Array<{ label: string; count: number }>;

    const downloadStats = [
      { label: 'Completed', count: downloadsCount.completed || 0 },
      { label: 'Redirected', count: downloadsCount.redirected || 0 },
      { label: 'Aborted', count: downloadsCount.aborted || 0 },
    ];

    const referralStats = db
      .prepare(`
        SELECT s.referral_code AS code, s.platform, s.clicks_count AS clicks,
               (SELECT COUNT(*) FROM referral_events r WHERE r.referral_code = s.referral_code AND r.converted = 1) AS conversions
        FROM share_events s
        ORDER BY s.clicks_count DESC, s.created_at DESC
        LIMIT 8
      `)
      .all();

    res.json({
      kpis: {
        totalUniqueVisitors: kpi.totalVisitors || 0,
        todayVisitors: todayVisitors.cnt || 0,
        activeVisitorsNow: activeNow.cnt || 0,
        returningVisitors: kpi.returningVisitors || 0,
        newVisitors: kpi.newVisitors || 0,
        totalVisits: kpi.totalVisits || 0,
        totalPageViews: kpi.totalPageViews || 0,
        totalDownloads: downloadsCount.total || 0,
        totalShares: kpi.totalShares || 0,
        totalSearches: kpi.totalSearches || 0,
        totalWatches: kpi.totalWatches || 0,
        vpnProxyVisitors: kpi.vpnProxyVisitors || 0,
        highRiskVisitors: kpi.highRiskVisitors || 0,
        botsCount: botAndLocalCounts.botsCount || 0,
        localCount: botAndLocalCounts.localCount || 0,
        referralVisits: referralCount.total || 0,
        referralNewVisitors: referralCount.newUsers || 0,
        referralConversions: referralCount.converted || 0,
        avgDurationSeconds: Math.round(kpi.avgDurationSeconds || 0),
        captureAttempts: captureCount.cnt || 0,
        blockedIpsCount: blockedCount.cnt || 0,
      },
      charts: {
        dailySeries,
        weeklySeries,
        monthlySeries,
        deviceBrands,
        browsers,
        countries,
        deviceTypes,
        isps,
        downloadStats,
        referralStats,
      },
    });
  });

  const VISITOR_SELECT_COLS = `
    id, ip_address AS ipAddress, logged_in_user_id AS loggedInUserId,
    first_visit_at AS firstVisitAt, last_visit_at AS lastVisitAt,
    COALESCE(NULLIF(last_seen_at, ''), last_visit_at) AS lastSeenAt,
    total_visits AS totalVisits, total_page_views AS totalPageViews,
    total_downloads AS totalDownloads, total_shares AS totalShares,
    total_searches AS totalSearches, total_watches AS totalWatches,
    total_duration_seconds AS totalDurationSeconds, is_returning AS isReturning,
    device_brand AS deviceBrand, device_model AS deviceModel, device_type AS deviceType,
    os_name AS osName, os_version AS osVersion,
    browser_name AS browserName, browser_version AS browserVersion,
    user_agent AS userAgent, screen_resolution AS screenResolution,
    viewport, language, timezone,
    cpu_cores AS cpuCores, device_memory AS deviceMemory, touch_points AS touchPoints,
    connection_type AS connectionType, downlink, rtt, save_data AS saveData,
    country, country_code AS countryCode, city, region, latitude, longitude,
    isp, connection_provider AS connectionProvider, network_info AS networkInfo, asn,
    is_vpn AS isVpn, is_proxy AS isProxy, is_tor AS isTor, is_hosting AS isHosting,
    risk_score AS riskScore, risk_flags AS riskFlags,
    is_bot AS isBot, bot_name AS botName, is_local AS isLocal,
    referrer, landing_page AS landingPage,
    utm_source AS utmSource, utm_medium AS utmMedium, utm_campaign AS utmCampaign,
    utm_term AS utmTerm, utm_content AS utmContent,
    last_page_path AS lastPagePath, initial_referral_code AS initialReferralCode
  `;

  const mapVisitorRow = (r: Record<string, unknown>, blockedSet?: Set<string>) => ({
    ...r,
    isReturning: Boolean(r.isReturning),
    isVpn: Boolean(r.isVpn),
    isProxy: Boolean(r.isProxy),
    isTor: Boolean(r.isTor),
    isHosting: Boolean(r.isHosting),
    isBot: Boolean(r.isBot),
    isLocal: Boolean(r.isLocal),
    saveData: Boolean(r.saveData),
    riskScore: Number(r.riskScore || 0),
    riskFlags: String(r.riskFlags || '')
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean),
    isIpBlocked: blockedSet ? blockedSet.has(String(r.ipAddress || '')) : false,
  });

  router.get('/admin/user-info/visitors', requireAdminAuth, (req, res) => {
    const db = getDb();
    const search = String(req.query.search || '').trim().toLowerCase();
    const deviceType = String(req.query.deviceType || '').trim();
    const country = String(req.query.country || '').trim();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();
    const hideBots = String(req.query.hideBots ?? '1') !== '0';
    const riskFilter = String(req.query.riskFilter || '').trim();
    const visitorType = String(req.query.visitorType || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.max(5, Math.min(100, Number(req.query.pageSize) || 15));

    const blockedSet = new Set(
      (db.prepare('SELECT ip_address FROM blocked_ips').all() as Array<{ ip_address: string }>).map(
        (r) => r.ip_address
      )
    );

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (hideBots) {
      conditions.push('is_bot = 0 AND is_local = 0');
    }
    if (search) {
      const like = `%${search}%`;
      conditions.push(`(LOWER(id) LIKE ? OR LOWER(ip_address) LIKE ? OR LOWER(city) LIKE ? OR LOWER(country) LIKE ? OR LOWER(isp) LIKE ? OR LOWER(asn) LIKE ? OR LOWER(device_brand) LIKE ? OR LOWER(device_model) LIKE ? OR LOWER(browser_name) LIKE ? OR LOWER(utm_source) LIKE ? OR LOWER(utm_campaign) LIKE ?)`);
      params.push(like, like, like, like, like, like, like, like, like, like, like);
    }
    if (deviceType) {
      conditions.push('device_type = ?');
      params.push(deviceType);
    }
    if (country) {
      conditions.push('country = ?');
      params.push(country);
    }
    if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      conditions.push("date(COALESCE(NULLIF(last_seen_at, ''), last_visit_at)) >= ?");
      params.push(dateFrom);
    }
    if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      conditions.push("date(COALESCE(NULLIF(last_seen_at, ''), last_visit_at)) <= ?");
      params.push(dateTo);
    }
    if (riskFilter === 'vpn-proxy') {
      conditions.push('(is_vpn = 1 OR is_proxy = 1 OR is_tor = 1 OR is_hosting = 1)');
    } else if (riskFilter === 'high-risk') {
      conditions.push('risk_score >= 50');
    } else if (riskFilter === 'clean') {
      conditions.push('risk_score = 0 AND is_vpn = 0 AND is_proxy = 0 AND is_tor = 0 AND is_hosting = 0');
    }
    if (visitorType === 'new') {
      conditions.push('is_returning = 0');
    } else if (visitorType === 'returning') {
      conditions.push('is_returning = 1');
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const totalRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM visitors ${whereSql}`)
      .get(...params) as { cnt: number };

    const total = totalRow.cnt || 0;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const rows = db
      .prepare(`
        SELECT ${VISITOR_SELECT_COLS}
        FROM visitors
        ${whereSql}
        ORDER BY COALESCE(NULLIF(last_seen_at, ''), last_visit_at) DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pageSize, offset) as Array<Record<string, unknown>>;

    const countriesFilter = (
      db.prepare(`SELECT DISTINCT country FROM visitors WHERE country != '' ORDER BY country ASC`).all() as Array<{
        country: string;
      }>
    ).map((r) => r.country);

    res.json({
      items: rows.map((r) => mapVisitorRow(r, blockedSet)),
      total,
      page: safePage,
      pageSize,
      totalPages,
      filterOptions: { countries: countriesFilter },
    });
  });

  router.get('/admin/user-info/visitors/:id', requireAdminAuth, (req, res) => {
    const db = getDb();
    const visitorId = String(req.params.id || '').trim();
    const visitor = db
      .prepare(`SELECT ${VISITOR_SELECT_COLS} FROM visitors WHERE id = ?`)
      .get(visitorId) as Record<string, unknown> | undefined;

    if (!visitor) {
      res.status(404).json({ error: 'Visitor not found.' });
      return;
    }

    const isIpBlocked = Boolean(
      db.prepare('SELECT id FROM blocked_ips WHERE ip_address = ?').get(String(visitor.ipAddress || ''))
    );

    const sessions = db
      .prepare(`
        SELECT id, started_at AS startedAt, last_heartbeat_at AS lastHeartbeatAt, ended_at AS endedAt,
               duration_seconds AS durationSeconds, page_views AS pageViews, is_active AS isActive,
               entry_page AS entryPage, referral_code AS referralCode, ip_address AS ipAddress
        FROM visitor_sessions WHERE visitor_id = ? ORDER BY started_at DESC LIMIT 30
      `)
      .all(visitorId);

    const pageViews = db
      .prepare(`
        SELECT id, session_id AS sessionId, page_path AS pagePath, page_title AS pageTitle,
               referrer, created_at AS createdAt
        FROM page_views WHERE visitor_id = ? ORDER BY created_at DESC LIMIT 50
      `)
      .all(visitorId);

    const downloads = db
      .prepare(`
        SELECT id, movie_id AS movieId, file_name AS fileName, file_type AS fileType,
               file_size_bytes AS fileSizeBytes, bytes_sent AS bytesSent, status,
               source_page AS sourcePage, created_at AS createdAt
        FROM download_events WHERE visitor_id = ? ORDER BY created_at DESC LIMIT 50
      `)
      .all(visitorId);

    const shares = db
      .prepare(`
        SELECT id, referral_code AS referralCode, platform, target_url AS targetUrl,
               clicks_count AS clicksCount, created_at AS createdAt
        FROM share_events WHERE visitor_id = ? ORDER BY created_at DESC LIMIT 30
      `)
      .all(visitorId);

    const timeline = db
      .prepare(`
        SELECT id, event_type AS eventType, summary, page_path AS pagePath,
               detection_method AS detectionMethod, created_at AS createdAt
        FROM visitor_activity_logs WHERE visitor_id = ? ORDER BY created_at DESC LIMIT 80
      `)
      .all(visitorId);

    res.json({
      visitor: { ...mapVisitorRow(visitor), isIpBlocked },
      sessions,
      pageViews,
      downloads,
      shares,
      timeline,
    });
  });

  router.delete('/admin/user-info/visitors/:id', requireAdminAuth, requireRole(['super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const visitorId = String(req.params.id || '').trim();
    const row = db.prepare('SELECT id, ip_address FROM visitors WHERE id = ?').get(visitorId) as
      | { id: string; ip_address: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Visitor record not found.' });
      return;
    }
    db.prepare('DELETE FROM visitors WHERE id = ?').run(visitorId);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Deleted visitor data "${visitorId}"`, 'visitor', visitorId, `IP: ${row.ip_address}`);
    }
    res.json({ ok: true });
  });

  router.get('/admin/user-info/downloads', requireAdminAuth, (_req, res) => {
    const db = getDb();
    const items = db
      .prepare(`
        SELECT d.id, d.visitor_id AS visitorId, d.movie_id AS movieId, d.file_name AS fileName,
               d.file_type AS fileType, d.file_size_bytes AS fileSizeBytes, d.bytes_sent AS bytesSent,
               d.status, d.source_page AS sourcePage, d.ip_address AS ipAddress, d.created_at AS createdAt,
               v.device_brand AS deviceBrand, v.country
        FROM download_events d
        LEFT JOIN visitors v ON v.id = d.visitor_id
        ORDER BY d.created_at DESC
        LIMIT 100
      `)
      .all();
    res.json({ items });
  });

  router.get('/admin/user-info/shares', requireAdminAuth, (_req, res) => {
    const db = getDb();
    const shares = db
      .prepare(`
        SELECT s.id, s.visitor_id AS visitorId, s.referral_code AS referralCode,
               s.platform, s.target_url AS targetUrl, s.clicks_count AS clicksCount,
               s.created_at AS createdAt,
               (SELECT COUNT(*) FROM referral_events r WHERE r.referral_code = s.referral_code AND r.is_new_visitor = 1) AS newVisitors,
               (SELECT COUNT(*) FROM referral_events r WHERE r.referral_code = s.referral_code AND r.converted = 1) AS conversions
        FROM share_events s
        ORDER BY s.created_at DESC
        LIMIT 100
      `)
      .all();
    const referrals = db
      .prepare(`
        SELECT id, referral_code AS referralCode, visitor_id AS visitorId,
               is_new_visitor AS isNewVisitor, converted, landing_page AS landingPage,
               created_at AS createdAt
        FROM referral_events
        ORDER BY created_at DESC
        LIMIT 100
      `)
      .all();
    res.json({ shares, referrals });
  });

  router.get('/admin/user-info/capture-events', requireAdminAuth, (_req, res) => {
    const db = getDb();
    const items = db
      .prepare(`
        SELECT l.id, l.visitor_id AS visitorId, l.summary, l.page_path AS pagePath,
               l.detection_method AS detectionMethod, l.created_at AS createdAt,
               v.ip_address AS ipAddress, v.device_brand AS deviceBrand, v.browser_name AS browserName
        FROM visitor_activity_logs l
        LEFT JOIN visitors v ON v.id = l.visitor_id
        WHERE l.event_type = 'capture_attempt'
        ORDER BY l.created_at DESC
        LIMIT 100
      `)
      .all();
    res.json({ items });
  });

  router.get('/admin/user-info/export.csv', requireAdminAuth, (req, res) => {
    const db = getDb();
    const hideBots = String(req.query.hideBots ?? '1') !== '0';
    const rows = db
      .prepare(`
        SELECT id, ip_address, first_visit_at, last_visit_at, COALESCE(NULLIF(last_seen_at, ''), last_visit_at) AS last_seen_at,
               total_visits, total_page_views, total_downloads, total_shares, total_searches, total_watches,
               total_duration_seconds, is_returning, device_brand, device_model, device_type,
               os_name, os_version, browser_name, browser_version, screen_resolution, viewport,
               language, timezone, cpu_cores, device_memory, connection_type, downlink, rtt,
               country, city, region, isp, asn, is_vpn, is_proxy, is_tor, is_hosting,
               risk_score, risk_flags, is_bot, bot_name, is_local,
               referrer, landing_page, utm_source, utm_medium, utm_campaign
        FROM visitors
        ${hideBots ? 'WHERE is_bot = 0 AND is_local = 0' : ''}
        ORDER BY COALESCE(NULLIF(last_seen_at, ''), last_visit_at) DESC
        LIMIT 5000
      `)
      .all() as Array<Record<string, unknown>>;

    const headers = [
      'Visitor ID', 'IP Address', 'First Visit', 'Last Visit', 'Last Seen', 'Visits', 'Page Views',
      'Downloads', 'Shares', 'Searches', 'Watches', 'Active Seconds', 'Returning',
      'Device Brand', 'Device Model', 'Device Type', 'OS', 'OS Version',
      'Browser', 'Browser Version', 'Screen', 'Viewport', 'Language', 'Timezone',
      'CPU Cores', 'Memory (GB)', 'Connection', 'Downlink (Mbps)', 'RTT (ms)',
      'Country', 'City', 'Region', 'ISP', 'ASN', 'VPN', 'Proxy', 'Tor', 'Hosting',
      'Risk Score', 'Risk Flags', 'Bot', 'Bot Name', 'Local IP',
      'Referrer', 'Landing Page', 'UTM Source', 'UTM Medium', 'UTM Campaign',
    ];
    const lines = [headers.map(csvEscapeCell).join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.id, r.ip_address, r.first_visit_at, r.last_visit_at, r.last_seen_at,
          r.total_visits, r.total_page_views, r.total_downloads, r.total_shares,
          r.total_searches, r.total_watches, r.total_duration_seconds,
          r.is_returning ? 'Yes' : 'No', r.device_brand, r.device_model, r.device_type,
          r.os_name, r.os_version, r.browser_name, r.browser_version,
          r.screen_resolution, r.viewport, r.language, r.timezone,
          r.cpu_cores ?? '', r.device_memory ?? '', r.connection_type, r.downlink ?? '', r.rtt ?? '',
          r.country, r.city, r.region, r.isp, r.asn,
          r.is_vpn ? 'Yes' : 'No', r.is_proxy ? 'Yes' : 'No', r.is_tor ? 'Yes' : 'No', r.is_hosting ? 'Yes' : 'No',
          r.risk_score, r.risk_flags, r.is_bot ? 'Yes' : 'No', r.bot_name, r.is_local ? 'Yes' : 'No',
          r.referrer, r.landing_page, r.utm_source, r.utm_medium, r.utm_campaign,
        ]
          .map(csvEscapeCell)
          .join(',')
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="seniflex-visitors.csv"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(lines.join('\r\n'));
  });

  // ==========================================
  // ADMIN: IP ADDRESS BLOCKING
  // ==========================================

  router.get('/admin/blocked-ips', requireAdminAuth, (_req, res) => {
    const db = getDb();
    const items = db
      .prepare(`
        SELECT id, ip_address AS ipAddress, reason, blocked_by AS blockedBy, created_at AS createdAt
        FROM blocked_ips ORDER BY created_at DESC
      `)
      .all();
    res.json({ items });
  });

  router.post('/admin/blocked-ips', requireAdminAuth, requireRole(['super_admin']), (req: AuthedRequest, res) => {
    const rawIp = String(req.body?.ipAddress || '').trim();
    const ip = normalizeIp(rawIp);
    const reason = String(req.body?.reason || 'Blocked by owner administrator').trim().slice(0, 240);
    if (!ip || net.isIP(ip) === 0) {
      res.status(400).json({ error: 'Please provide a valid IPv4 or IPv6 address.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM blocked_ips WHERE ip_address = ?').get(ip) as { id: string } | undefined;
    if (existing) {
      db.prepare('UPDATE blocked_ips SET reason = ? WHERE id = ?').run(reason, existing.id);
      onBlockedIpsChanged?.();
      res.json({ ok: true, id: existing.id, ipAddress: ip });
      return;
    }

    const id = makeId('ipb');
    db.prepare(`
      INSERT INTO blocked_ips (id, ip_address, reason, blocked_by)
      VALUES (?, ?, ?, ?)
    `).run(id, ip, reason, req.adminSession?.name || 'Owner Admin');

    if (req.adminSession) {
      recordActivity(req.adminSession, `Blocked IP ${ip}`, 'security', id, reason);
    }
    onBlockedIpsChanged?.();
    res.status(201).json({ ok: true, id, ipAddress: ip });
  });

  router.delete('/admin/blocked-ips/:id', requireAdminAuth, requireRole(['super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const target = db.prepare('SELECT id, ip_address FROM blocked_ips WHERE id = ?').get(req.params.id) as
      | { id: string; ip_address: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'Blocked IP entry not found.' });
      return;
    }
    db.prepare('DELETE FROM blocked_ips WHERE id = ?').run(target.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Unblocked IP ${target.ip_address}`, 'security', target.id, 'Restored storefront access');
    }
    onBlockedIpsChanged?.();
    res.json({ ok: true });
  });

  // ==========================================
  // ADMIN: CUSTOM HOMEPAGE SECTIONS MANAGER
  // ==========================================

  router.get('/admin/sections', requireAdminAuth, (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(`
        SELECT id, title, subtitle, rule_type AS ruleType, rule_value AS ruleValue,
               movie_ids_json AS movieIdsJson, sort_order AS sortOrder, is_active AS isActive,
               created_at AS createdAt, updated_at AS updatedAt
        FROM homepage_sections ORDER BY sort_order ASC, created_at ASC
      `)
      .all() as Array<Record<string, unknown>>;

    res.json({
      sections: rows.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        subtitle: String(r.subtitle || ''),
        ruleType: String(r.ruleType || 'section'),
        ruleValue: String(r.ruleValue || ''),
        movieIds: safeJsonArray<string>(String(r.movieIdsJson || '[]'), []),
        sortOrder: Number(r.sortOrder || 0),
        isActive: Boolean(r.isActive),
        createdAt: String(r.createdAt || ''),
        updatedAt: String(r.updatedAt || ''),
      })),
    });
  });

  router.post('/admin/sections', requireAdminAuth, requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const body = req.body || {};
    const title = String(body.title || '').trim().slice(0, 120);
    const subtitle = String(body.subtitle || '').trim().slice(0, 200);
    const ruleType = ['section', 'category', 'genre', 'manual', 'all-recent', 'download-only'].includes(body.ruleType)
      ? String(body.ruleType)
      : 'category';
    const ruleValue = String(body.ruleValue || '').trim().slice(0, 120);
    const movieIds = Array.isArray(body.movieIds)
      ? body.movieIds.map((m: unknown) => String(m || '').trim()).filter(Boolean).slice(0, 60)
      : [];
    const sortOrder = Number.isFinite(Number(body.sortOrder)) ? Math.max(0, Math.min(9999, Number(body.sortOrder))) : 10;
    const isActive = body.isActive === false ? 0 : 1;

    if (!title) {
      res.status(400).json({ error: 'Section title is required.' });
      return;
    }

    const db = getDb();
    const baseSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'section';
    const conflict = db.prepare('SELECT id FROM homepage_sections WHERE id = ?').get(baseSlug);
    const id = conflict ? `${baseSlug}-${crypto.randomBytes(2).toString('hex')}` : baseSlug;

    db.prepare(`
      INSERT INTO homepage_sections (id, title, subtitle, rule_type, rule_value, movie_ids_json, sort_order, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, title, subtitle, ruleType, ruleValue, JSON.stringify(movieIds), sortOrder, isActive);

    if (req.adminSession) {
      recordActivity(req.adminSession, `Created homepage section "${title}"`, 'section', id, `Rule: ${ruleType} (${ruleValue})`);
    }
    notifyCatalogChanged('section-created');
    res.status(201).json({ ok: true, id });
  });

  router.put('/admin/sections/:id', requireAdminAuth, requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM homepage_sections WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Homepage section not found.' });
      return;
    }
    const body = req.body || {};
    const title = String(body.title ?? existing.title).trim().slice(0, 120);
    if (!title) {
      res.status(400).json({ error: 'Section title cannot be empty.' });
      return;
    }
    const subtitle = String(body.subtitle ?? existing.subtitle ?? '').trim().slice(0, 200);
    const ruleType = ['section', 'category', 'genre', 'manual', 'all-recent', 'download-only'].includes(body.ruleType)
      ? String(body.ruleType)
      : String(existing.rule_type || 'section');
    const ruleValue = String(body.ruleValue ?? existing.rule_value ?? '').trim().slice(0, 120);
    const movieIds = Array.isArray(body.movieIds)
      ? body.movieIds.map((m: unknown) => String(m || '').trim()).filter(Boolean).slice(0, 60)
      : safeJsonArray<string>(String(existing.movie_ids_json || '[]'), []);
    const sortOrder = body.sortOrder !== undefined && Number.isFinite(Number(body.sortOrder))
      ? Math.max(0, Math.min(9999, Number(body.sortOrder)))
      : Number(existing.sort_order || 0);
    const isActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : Number(existing.is_active ?? 1);

    db.prepare(`
      UPDATE homepage_sections SET
        title = ?, subtitle = ?, rule_type = ?, rule_value = ?,
        movie_ids_json = ?, sort_order = ?, is_active = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(title, subtitle, ruleType, ruleValue, JSON.stringify(movieIds), sortOrder, isActive, req.params.id);

    if (req.adminSession) {
      recordActivity(req.adminSession, `Updated homepage section "${title}"`, 'section', String(req.params.id), `Active: ${Boolean(isActive)}`);
    }
    notifyCatalogChanged('section-updated');
    res.json({ ok: true, id: req.params.id });
  });

  router.delete('/admin/sections/:id', requireAdminAuth, requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const db = getDb();
    const target = db.prepare('SELECT id, title FROM homepage_sections WHERE id = ?').get(req.params.id) as
      | { id: string; title: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'Homepage section not found.' });
      return;
    }
    db.prepare('DELETE FROM homepage_sections WHERE id = ?').run(target.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Deleted homepage section "${target.title}"`, 'section', target.id, 'Permanently removed');
    }
    notifyCatalogChanged('section-deleted');
    res.json({ ok: true });
  });

  // ==========================================
  // ADMIN: ADS MANAGER
  // ==========================================

  const sanitizeAdHttpOrLocalUrl = (raw: unknown): string => {
    const trimmed = String(raw || '').trim().slice(0, 1000);
    if (!trimmed) return '';
    if (trimmed.startsWith('/api/uploads/') || trimmed.startsWith('/assets/')) return trimmed;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
      return '';
    } catch {
      return '';
    }
  };

  const VALID_AD_PLACEMENTS = new Set([
    'anywhere',
    'home',
    'movie_card',
    'watch_page',
    'download_button',
    'category_nav',
    'search',
    'actor_page',
    'banner_home',
    'banner_watch',
  ]);

  const cleanAdPlacements = (raw: unknown): string[] => {
    if (!Array.isArray(raw)) return [];
    return Array.from(
      new Set(
        raw
          .map((item) => String(item || '').trim())
          .filter((item) => VALID_AD_PLACEMENTS.has(item))
      )
    ).slice(0, 15);
  };

  router.get('/admin/ads', requireAdminAuth, (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(`
        SELECT id, title, ad_type AS adType, target_url AS targetUrl, image_url AS imageUrl,
               html_code AS htmlCode, duration_seconds AS durationSeconds, sort_order AS sortOrder,
               is_active AS isActive, placements_json AS placementsJson,
               created_at AS createdAt, updated_at AS updatedAt
        FROM ads ORDER BY sort_order ASC, created_at ASC
      `)
      .all() as Array<Record<string, unknown>>;

    res.json({
      ads: rows.map((r) => ({
        id: String(r.id),
        title: String(r.title || ''),
        adType: ['link', 'image', 'embed'].includes(String(r.adType)) ? String(r.adType) : 'link',
        targetUrl: String(r.targetUrl || ''),
        imageUrl: String(r.imageUrl || ''),
        htmlCode: String(r.htmlCode || ''),
        durationSeconds: Number(r.durationSeconds ?? 5),
        sortOrder: Number(r.sortOrder ?? 0),
        isActive: Boolean(r.isActive),
        placements: safeJsonArray<string>(String(r.placementsJson || '[]'), []),
        createdAt: String(r.createdAt || ''),
        updatedAt: String(r.updatedAt || ''),
      })),
    });
  });

  router.post('/admin/ads', requireAdminAuth, requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const body = req.body || {};
    const title = String(body.title || '').trim().slice(0, 120);
    if (!title) {
      res.status(400).json({ error: 'Ad title is required.' });
      return;
    }
    const adType = ['link', 'image', 'embed'].includes(String(body.adType)) ? String(body.adType) : 'link';
    const targetUrl = sanitizeAdHttpOrLocalUrl(body.targetUrl);
    const imageUrl = sanitizeAdHttpOrLocalUrl(body.imageUrl);
    const htmlCode = String(body.htmlCode || '').slice(0, 10000);
    const durationSeconds = Number.isFinite(Number(body.durationSeconds))
      ? Math.max(0, Math.min(120, Math.round(Number(body.durationSeconds))))
      : 5;
    const sortOrder = Number.isFinite(Number(body.sortOrder))
      ? Math.max(0, Math.min(10000, Math.round(Number(body.sortOrder))))
      : 1;
    const isActive = body.isActive === false ? 0 : 1;
    const placements = cleanAdPlacements(body.placements);

    const db = getDb();
    const baseSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 42) || 'ad';
    const id = `ad-${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;

    db.prepare(`
      INSERT INTO ads (id, title, ad_type, target_url, image_url, html_code, duration_seconds, sort_order, is_active, placements_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, title, adType, targetUrl, imageUrl, htmlCode, durationSeconds, sortOrder, isActive, JSON.stringify(placements));

    if (req.adminSession) {
      recordActivity(req.adminSession, `Created ad "${title}"`, 'ad', id, `Type: ${adType}, Duration: ${durationSeconds}s`);
    }
    notifyCatalogChanged('ad-created');
    res.status(201).json({ ok: true, id });
  });

  router.put('/admin/ads/:id', requireAdminAuth, requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM ads WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Ad not found.' });
      return;
    }
    const body = req.body || {};
    const title = String(body.title ?? existing.title).trim().slice(0, 120);
    if (!title) {
      res.status(400).json({ error: 'Ad title cannot be empty.' });
      return;
    }
    const adType = ['link', 'image', 'embed'].includes(String(body.adType))
      ? String(body.adType)
      : String(existing.ad_type || 'link');
    const targetUrl =
      body.targetUrl !== undefined
        ? sanitizeAdHttpOrLocalUrl(body.targetUrl)
        : String(existing.target_url || '');
    const imageUrl =
      body.imageUrl !== undefined
        ? sanitizeAdHttpOrLocalUrl(body.imageUrl)
        : String(existing.image_url || '');
    const htmlCode =
      body.htmlCode !== undefined
        ? String(body.htmlCode || '').slice(0, 10000)
        : String(existing.html_code || '');
    const durationSeconds =
      body.durationSeconds !== undefined && Number.isFinite(Number(body.durationSeconds))
        ? Math.max(0, Math.min(120, Math.round(Number(body.durationSeconds))))
        : Number(existing.duration_seconds ?? 5);
    const sortOrder =
      body.sortOrder !== undefined && Number.isFinite(Number(body.sortOrder))
        ? Math.max(0, Math.min(10000, Math.round(Number(body.sortOrder))))
        : Number(existing.sort_order ?? 0);
    const isActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : Number(existing.is_active ?? 1);
    const placements =
      body.placements !== undefined
        ? cleanAdPlacements(body.placements)
        : safeJsonArray<string>(String(existing.placements_json || '[]'), []);

    db.prepare(`
      UPDATE ads SET
        title = ?, ad_type = ?, target_url = ?, image_url = ?, html_code = ?,
        duration_seconds = ?, sort_order = ?, is_active = ?, placements_json = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(title, adType, targetUrl, imageUrl, htmlCode, durationSeconds, sortOrder, isActive, JSON.stringify(placements), req.params.id);

    if (req.adminSession) {
      recordActivity(req.adminSession, `Updated ad "${title}"`, 'ad', String(req.params.id), `Active: ${Boolean(isActive)}`);
    }
    notifyCatalogChanged('ad-updated');
    res.json({ ok: true, id: req.params.id });
  });

  router.delete('/admin/ads/:id', requireAdminAuth, requireRole(['super_admin', 'content_manager']), (req: AuthedRequest, res) => {
    const db = getDb();
    const target = db.prepare('SELECT id, title FROM ads WHERE id = ?').get(req.params.id) as
      | { id: string; title: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'Ad not found.' });
      return;
    }
    db.prepare('DELETE FROM ads WHERE id = ?').run(target.id);
    if (req.adminSession) {
      recordActivity(req.adminSession, `Deleted ad "${target.title}"`, 'ad', target.id, 'Permanently removed');
    }
    notifyCatalogChanged('ad-deleted');
    res.json({ ok: true });
  });

  // ==========================================
  // PUBLIC & ADMIN: AD LINK CLICK ANALYTICS
  // ==========================================

  router.post('/public/ads/click', (req, res) => {
    try {
      const body = typeof req.body === 'string'
        ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })()
        : req.body || {};
      const adId = String(body.adId || '').trim().slice(0, 120);
      if (!adId) {
        res.status(400).json({ error: 'adId is required.' });
        return;
      }
      const db = getDb();
      const adRow = db
        .prepare('SELECT id, title, target_url FROM ads WHERE id = ?')
        .get(adId) as { id: string; title: string; target_url: string } | undefined;
      if (!adRow) {
        res.status(404).json({ error: 'Ad not found.' });
        return;
      }

      const rawUa = String(req.headers['user-agent'] || '');
      const botCheck = isBotUserAgent(rawUa);
      const placementRaw = String(body.placement || 'anywhere').trim();
      const placement = VALID_AD_PLACEMENTS.has(placementRaw) ? placementRaw : 'anywhere';
      const visitorId = isValidVisitorId(body.visitorId) ? body.visitorId.trim() : '';
      const deviceType = String(body.deviceType || '').trim().slice(0, 24) || 'Unknown';
      const country = String(body.country || '').trim().slice(0, 80) || 'Unknown';
      const targetUrl = sanitizeAdHttpOrLocalUrl(body.targetUrl) || adRow.target_url || '';

      db.prepare(`
        INSERT INTO ad_clicks (id, ad_id, ad_title, target_url, placement, visitor_id, device_type, country, is_bot)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        makeId('adc'),
        adRow.id,
        adRow.title,
        targetUrl,
        placement,
        visitorId,
        deviceType,
        country,
        botCheck.isBot ? 1 : 0
      );

      res.status(201).json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Unable to record ad click.' });
    }
  });

  router.get('/admin/ads/analytics', requireAdminAuth, (req, res) => {
    const db = getDb();
    const hideBots = String(req.query.hideBots ?? '1') !== '0';
    const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
    const whereClause = hideBots
      ? `WHERE c.is_bot = 0 AND c.created_at >= datetime('now', '-${days} days')`
      : `WHERE c.created_at >= datetime('now', '-${days} days')`;

    const allAds = db
      .prepare('SELECT id, title, ad_type AS adType, target_url AS targetUrl, is_active AS isActive, sort_order AS sortOrder FROM ads ORDER BY sort_order ASC, created_at ASC')
      .all() as Array<{
      id: string;
      title: string;
      adType: string;
      targetUrl: string;
      isActive: number;
      sortOrder: number;
    }>;

    const totalsRow = db
      .prepare(`
        SELECT COUNT(*) AS totalClicks,
               COUNT(DISTINCT CASE WHEN c.visitor_id != '' THEN c.visitor_id END) AS uniqueVisitors
        FROM ad_clicks c
        ${whereClause}
      `)
      .get() as { totalClicks: number; uniqueVisitors: number };

    const perAdRows = db
      .prepare(`
        SELECT c.ad_id AS adId,
               MAX(c.ad_title) AS adTitle,
               MAX(c.target_url) AS targetUrl,
               COUNT(*) AS clicks,
               COUNT(DISTINCT CASE WHEN c.visitor_id != '' THEN c.visitor_id END) AS uniqueVisitors,
               MAX(c.created_at) AS lastClickAt
        FROM ad_clicks c
        ${whereClause}
        GROUP BY c.ad_id
        ORDER BY clicks DESC
      `)
      .all() as Array<{
      adId: string;
      adTitle: string;
      targetUrl: string;
      clicks: number;
      uniqueVisitors: number;
      lastClickAt: string;
    }>;

    const clickMap = new Map(perAdRows.map((r) => [r.adId, r]));
    const totalClicks = totalsRow.totalClicks || 0;

    const byAd = allAds.map((ad) => {
      const hit = clickMap.get(ad.id);
      const clicks = hit?.clicks || 0;
      return {
        adId: ad.id,
        title: ad.title,
        adType: ad.adType,
        targetUrl: ad.targetUrl || hit?.targetUrl || '',
        isActive: Boolean(ad.isActive),
        clicks,
        uniqueVisitors: hit?.uniqueVisitors || 0,
        sharePercent: totalClicks > 0 ? Math.round((clicks / totalClicks) * 1000) / 10 : 0,
        lastClickAt: hit?.lastClickAt || '',
      };
    });

    // Include clicks from deleted ads if they happened within the timeframe
    for (const row of perAdRows) {
      if (!allAds.some((a) => a.id === row.adId)) {
        byAd.push({
          adId: row.adId,
          title: row.adTitle || 'Removed Ad',
          adType: 'link',
          targetUrl: row.targetUrl || '',
          isActive: false,
          clicks: row.clicks,
          uniqueVisitors: row.uniqueVisitors,
          sharePercent: totalClicks > 0 ? Math.round((row.clicks / totalClicks) * 1000) / 10 : 0,
          lastClickAt: row.lastClickAt || '',
        });
      }
    }
    byAd.sort((a, b) => b.clicks - a.clicks);

    const byPlacement = db
      .prepare(`
        SELECT c.placement, COUNT(*) AS clicks
        FROM ad_clicks c
        ${whereClause}
        GROUP BY c.placement
        ORDER BY clicks DESC
      `)
      .all() as Array<{ placement: string; clicks: number }>;

    const flows = db
      .prepare(`
        SELECT c.placement, c.ad_id AS adId, MAX(c.ad_title) AS adTitle, MAX(c.target_url) AS targetUrl, COUNT(*) AS clicks
        FROM ad_clicks c
        ${whereClause}
        GROUP BY c.placement, c.ad_id
        ORDER BY clicks DESC
        LIMIT 25
      `)
      .all() as Array<{ placement: string; adId: string; adTitle: string; targetUrl: string; clicks: number }>;

    const dailySeriesRows = db
      .prepare(`
        SELECT date(c.created_at) AS day, COUNT(*) AS clicks
        FROM ad_clicks c
        ${whereClause}
        GROUP BY date(c.created_at)
        ORDER BY day ASC
      `)
      .all() as Array<{ day: string; clicks: number }>;

    const dailyMap = new Map(dailySeriesRows.map((r) => [r.day, r.clicks]));
    const chartDays = Math.min(14, days);
    const dailySeries: Array<{ label: string; clicks: number }> = [];
    for (let i = chartDays - 1; i >= 0; i -= 1) {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() - i);
      const key = formatIsoDayKey(d);
      dailySeries.push({ label: key.slice(5), clicks: dailyMap.get(key) || 0 });
    }

    res.json({
      days,
      totalClicks,
      uniqueVisitors: totalsRow.uniqueVisitors || 0,
      activeLinksCount: allAds.filter((a) => Boolean(a.isActive)).length,
      topAd: byAd[0] || null,
      byAd,
      byPlacement,
      flows,
      dailySeries,
    });
  });
}
