import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

let cachedFallbackSecret: string | null = null;

function getSigningSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (cachedFallbackSecret) {
    return cachedFallbackSecret;
  }
  const secretPath = path.resolve(process.cwd(), 'data', '.session-secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) {
        cachedFallbackSecret = existing;
        return existing;
      }
    }
    fs.mkdirSync(path.dirname(secretPath), { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { encoding: 'utf8', mode: 0o600 });
    cachedFallbackSecret = generated;
    return generated;
  } catch {
    cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
    return cachedFallbackSecret;
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface SessionPayload {
  sub: string;
  email: string;
  name: string;
  role: 'super_admin' | 'content_manager' | 'moderator';
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>, ttlMs = 1000 * 60 * 60 * 12): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + ttlMs,
  };
  const body = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.sub || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedGoogleCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedGoogleCerts && cachedGoogleCerts.expiresAt > now) {
    return cachedGoogleCerts.certs;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Unable to fetch Google public keys (HTTP ${res.status}).`);
    }
    const certs = (await res.json()) as Record<string, string>;
    const cc = res.headers.get('cache-control') || '';
    const match = cc.match(/max-age=(\d+)/i);
    const maxAgeSec = match ? Math.max(60, Math.min(21600, Number(match[1]))) : 3600;
    cachedGoogleCerts = { certs, expiresAt: now + maxAgeSec * 1000 };
    return certs;
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<VerifiedFirebaseToken> {
  if (!expectedProjectId) {
    throw new Error('Firebase projectId is not configured on the server.');
  }
  const trimmed = String(idToken || '').trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || trimmed.length > 8192) {
    throw new Error('Invalid authentication token format.');
  }

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new Error('Malformed authentication token payload.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported authentication token algorithm or key ID.');
  }

  let certs = await fetchGooglePublicCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGooglePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error('Authentication token signing key not found.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const signature = Buffer.from(parts[2], 'base64url');
  if (!verifier.verify(pem, signature)) {
    throw new Error('Authentication token signature verification failed.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;
  if (payload.iss !== expectedIssuer || payload.aud !== expectedProjectId) {
    throw new Error('Authentication token issuer or audience mismatch.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('Authentication token missing valid subject.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Authentication token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new Error('Authentication token issued-at time is invalid.');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 60) {
    throw new Error('Authentication token auth_time is invalid.');
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;
  const name =
    typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim().slice(0, 80)
      : email.split('@')[0] || 'Site Owner';

  return {
    uid: payload.sub,
    email,
    emailVerified,
    name,
  };
}

export function sanitizeDisplayUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
    return '';
  } catch {
    return '';
  }
}

const DISALLOWED_SHARE_PAGE_HOSTS = new Set([
  'drive.google.com',
  'docs.google.com',
  'www.dropbox.com',
  'dropbox.com',
  'mega.nz',
  'www.mediafire.com',
  'mediafire.com',
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
  'vimeo.com',
  'terabox.com',
  'www.terabox.com',
]);

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const octets = host.split('.').map(Number);
    if (octets[0] === 127 || octets[0] === 10 || octets[0] === 0) return true;
    if (octets[0] === 169 && octets[1] === 254) return true;
    if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return true;
    if (octets[0] === 192 && octets[1] === 168) return true;
  }
  if (ipVersion === 6) {
    if (host === '::1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
      return true;
    }
  }
  return false;
}

export interface VideoProbeResult {
  ok: boolean;
  status: 'active' | 'broken';
  kind: 'mp4' | 'hls' | 'local' | 'embed' | 'invalid';
  httpStatus?: number;
  contentType?: string;
  contentLength?: number;
  message: string;
}

export async function probeVideoStreamUrl(
  rawUrl: string,
  publicDirRoot: string
): Promise<VideoProbeResult> {
  const url = rawUrl.trim();
  if (!url) {
    return {
      ok: false,
      status: 'broken',
      kind: 'invalid',
      message: 'Video URL is empty.',
    };
  }

  // Allow local bundled stream assets inside public/videos/ with strict path confinement
  if (url.startsWith('/videos/')) {
    const videosRoot = path.resolve(publicDirRoot, 'videos');
    const fileName = url.slice('/videos/'.length);
    const resolved = path.resolve(videosRoot, fileName);
    if (!resolved.startsWith(videosRoot + path.sep)) {
      return {
        ok: false,
        status: 'broken',
        kind: 'invalid',
        message: 'Invalid local video path.',
      };
    }
    if (!fs.existsSync(resolved)) {
      return {
        ok: false,
        status: 'broken',
        kind: 'local',
        message: `Local stream file not found: ${url}`,
      };
    }
    const stat = fs.statSync(resolved);
    return {
      ok: true,
      status: 'active',
      kind: url.endsWith('.m3u8') ? 'hls' : 'mp4',
      httpStatus: 200,
      contentType: url.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp4',
      contentLength: stat.size,
      message: `Verified local direct stream (${(stat.size / 1024).toFixed(1)} KB).`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return {
      ok: false,
      status: 'broken',
      kind: 'invalid',
      message: 'Malformed URL. Provide an authorized https:// direct MP4/M3U8 URL or /videos/*.mp4 asset.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      status: 'broken',
      kind: 'invalid',
      message: 'Only HTTP/HTTPS direct streaming URLs are allowed.',
    };
  }

  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return {
      ok: false,
      status: 'broken',
      kind: 'invalid',
      message: 'Private or loopback network URLs cannot be probed.',
    };
  }

  if (DISALLOWED_SHARE_PAGE_HOSTS.has(parsed.hostname.toLowerCase())) {
    return {
      ok: false,
      status: 'broken',
      kind: 'invalid',
      message: `Cloud share webpage (${parsed.hostname}) is not a direct playable MP4 or HLS stream URL.`,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    let response = await fetch(parsed.toString(), {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
    });

    if (response.status === 405 || response.status === 403) {
      response = await fetch(parsed.toString(), {
        method: 'GET',
        headers: { Range: 'bytes=0-1024' },
        redirect: 'follow',
        signal: controller.signal,
      });
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const contentLength = Number(response.headers.get('content-length') || 0) || undefined;

    if (!response.ok && response.status !== 206) {
      return {
        ok: false,
        status: 'broken',
        kind: 'invalid',
        httpStatus: response.status,
        contentType,
        message: `Remote server returned HTTP ${response.status}.`,
      };
    }

    if (contentType.includes('text/html')) {
      const xFrame = (response.headers.get('x-frame-options') || '').toLowerCase();
      const csp = (response.headers.get('content-security-policy') || '').toLowerCase();
      const blocksFrame =
        xFrame.includes('deny') ||
        xFrame.includes('sameorigin') ||
        csp.includes("frame-ancestors 'none'") ||
        csp.includes("frame-ancestors 'self'");
      if (blocksFrame) {
        return {
          ok: false,
          status: 'broken',
          kind: 'invalid',
          httpStatus: response.status,
          contentType,
          message:
            'URL is an HTML webpage that blocks embedded playback. Provide a direct .mp4/.m3u8 stream or an embeddable player URL.',
        };
      }
      return {
        ok: true,
        status: 'active',
        kind: 'embed',
        httpStatus: response.status,
        contentType,
        message:
          'Embeddable watch page detected — supported via Embedded Player (iframe). For fastest native playback, use a direct .mp4 or .m3u8 stream.',
      };
    }

    const isHls =
      url.toLowerCase().includes('.m3u8') ||
      contentType.includes('mpegurl') ||
      contentType.includes('m3u8');
    const isMedia =
      isHls ||
      contentType.startsWith('video/') ||
      contentType.includes('octet-stream') ||
      /\.(mp4|webm|m4v)(\?|$)/i.test(url);

    if (!isMedia) {
      return {
        ok: false,
        status: 'broken',
        kind: 'invalid',
        httpStatus: response.status,
        contentType,
        message: `Unsupported media content-type (${contentType || 'unknown'}). Expected video/mp4 or HLS m3u8.`,
      };
    }

    return {
      ok: true,
      status: 'active',
      kind: isHls ? 'hls' : 'mp4',
      httpStatus: response.status,
      contentType: contentType || (isHls ? 'application/vnd.apple.mpegurl' : 'video/mp4'),
      contentLength,
      message: `Stream reachable (${response.status} · ${contentType || 'direct media'}).`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'broken',
      kind: 'invalid',
      message:
        err instanceof Error && err.name === 'AbortError'
          ? 'Stream probe timed out after 7 seconds.'
          : 'Unable to reach remote streaming endpoint.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
