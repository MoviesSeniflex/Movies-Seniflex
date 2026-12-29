/**
 * Cloudflare Workers + D1 Backend Entrypoint for Movies Seniflex
 * Schema: /db/schema.sql | Binding: env.DB (D1Database)
 */

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

export interface Env {
  DB: D1Database;
  SESSION_SECRET?: string;
}

const DISALLOWED_SHARE_HOSTS = new Set([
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
  'terabox.com',
]);

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function hashPasswordWebCrypto(password: string): Promise<string> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const saltHex = Array.from(saltBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  const hashHex = Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `pbkdf2:${saltHex}:${hashHex}`;
}

async function verifyPasswordWebCrypto(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2') return false;
  const [, saltHex, expectedHex] = parts;
  const saltBytes = new Uint8Array(saltHex.match(/.{2}/g)?.map((h) => parseInt(h, 16)) || []);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  const actualHex = Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return actualHex === expectedHex;
}

async function signWorkerToken(
  payload: { sub: string; email: string; name: string; role: string },
  secret: string
): Promise<string> {
  const exp = Date.now() + 1000 * 60 * 60 * 12;
  const body = btoa(JSON.stringify({ ...payload, exp }));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  const sigHex = Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${body}.${sigHex}`;
}

async function verifyWorkerToken(
  token: string,
  secret: string
): Promise<{ sub: string; email: string; name: string; role: string; exp: number } | null> {
  const [body, sigHex] = token.split('.');
  if (!body || !sigHex) return null;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const sigBytes = new Uint8Array(sigHex.match(/.{2}/g)?.map((h) => parseInt(h, 16)) || []);
  const valid = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(body));
  if (!valid) return null;
  const parsed = JSON.parse(atob(body));
  if (!parsed.exp || parsed.exp < Date.now()) return null;
  return parsed;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const secret = env.SESSION_SECRET || crypto.randomUUID();

    if (url.pathname === '/api/catalog' && request.method === 'GET') {
      const { results: movies } = await env.DB.prepare(
        `SELECT * FROM movies WHERE publish_status = 'published' ORDER BY added_at DESC`
      ).all();
      const { results: actors } = await env.DB.prepare(
        `SELECT id, name, industry, avatar_url AS avatarUrl, accent_color AS accentColor, bio FROM actors`
      ).all();
      const { results: settingsRows } = await env.DB.prepare(
        `SELECT setting_key, setting_value FROM site_settings`
      ).all<{ setting_key: string; setting_value: string }>();
      const settings: Record<string, string> = {};
      for (const row of settingsRows) settings[row.setting_key] = row.setting_value;
      return jsonResponse({ movies, actors, settings });
    }

    if (url.pathname === '/api/admin/auth/status' && request.method === 'GET') {
      const row = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM admins').first<{ cnt: number }>();
      const needsSetup = (row?.cnt ?? 0) === 0;
      const auth = request.headers.get('Authorization') || '';
      if (!auth.startsWith('Bearer ')) {
        return jsonResponse({ needsSetup, authenticated: false, admin: null });
      }
      const session = await verifyWorkerToken(auth.slice(7).trim(), secret);
      return jsonResponse({ needsSetup, authenticated: Boolean(session), admin: session });
    }

    if (url.pathname === '/api/admin/auth/setup' && request.method === 'POST') {
      const row = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM admins').first<{ cnt: number }>();
      if ((row?.cnt ?? 0) > 0) {
        return jsonResponse({ error: 'Admin account already initialized.' }, 409);
      }
      const body = (await request.json()) as { name?: string; email?: string; password?: string };
      if (!body.name || !body.email?.includes('@') || !body.password || body.password.length < 6) {
        return jsonResponse({ error: 'Name, email, and 6+ character password required.' }, 400);
      }
      const id = `adm-${crypto.randomUUID().slice(0, 8)}`;
      const hash = await hashPasswordWebCrypto(body.password);
      await env.DB.prepare(
        `INSERT INTO admins (id, name, email, password_hash, role, status) VALUES (?, ?, ?, ?, 'super_admin', 'active')`
      )
        .bind(id, body.name.trim(), body.email.trim().toLowerCase(), hash)
        .run();
      const token = await signWorkerToken(
        { sub: id, email: body.email.trim().toLowerCase(), name: body.name.trim(), role: 'super_admin' },
        secret
      );
      return jsonResponse({ token, admin: { id, name: body.name.trim(), email: body.email, role: 'super_admin' } }, 201);
    }

    if (url.pathname === '/api/admin/auth/login' && request.method === 'POST') {
      const body = (await request.json()) as { email?: string; password?: string };
      if (!body.email || !body.password) {
        return jsonResponse({ error: 'Email and password required.' }, 400);
      }
      const admin = await env.DB.prepare(
        `SELECT id, name, email, password_hash, role, status FROM admins WHERE email = ?`
      )
        .bind(body.email.trim().toLowerCase())
        .first<{ id: string; name: string; email: string; password_hash: string; role: string; status: string }>();

      if (!admin || !(await verifyPasswordWebCrypto(body.password, admin.password_hash))) {
        return jsonResponse({ error: 'Invalid credentials.' }, 401);
      }
      if (admin.status !== 'active') {
        return jsonResponse({ error: 'Account disabled.' }, 403);
      }
      const token = await signWorkerToken(
        { sub: admin.id, email: admin.email, name: admin.name, role: admin.role },
        secret
      );
      return jsonResponse({ token, admin: { id: admin.id, name: admin.name, email: admin.email, role: admin.role } });
    }

    // Protected Admin Routes
    if (url.pathname.startsWith('/api/admin/')) {
      const auth = request.headers.get('Authorization') || '';
      if (!auth.startsWith('Bearer ')) {
        return jsonResponse({ error: 'Authentication required.' }, 401);
      }
      const session = await verifyWorkerToken(auth.slice(7).trim(), secret);
      if (!session) {
        return jsonResponse({ error: 'Invalid or expired session.' }, 401);
      }

      if (url.pathname === '/api/admin/videos/probe' && request.method === 'POST') {
        const body = (await request.json()) as { url?: string };
        const raw = (body.url || '').trim();
        let parsed: URL;
        try {
          parsed = new URL(raw);
        } catch {
          return jsonResponse({ ok: false, status: 'broken', message: 'Invalid URL' }, 400);
        }
        if (DISALLOWED_SHARE_HOSTS.has(parsed.hostname.toLowerCase())) {
          return jsonResponse({
            ok: false,
            status: 'broken',
            message: 'Cloud share webpage is not a direct MP4 or HLS stream URL.',
          });
        }
        const head = await fetch(parsed.toString(), { method: 'HEAD' });
        const ct = head.headers.get('content-type') || '';
        const ok = head.ok && !ct.includes('text/html');
        return jsonResponse({
          ok,
          status: ok ? 'active' : 'broken',
          httpStatus: head.status,
          contentType: ct,
        });
      }

      if (url.pathname === '/api/admin/movies' && request.method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT * FROM movies ORDER BY added_at DESC`
        ).all();
        return jsonResponse({ items: results });
      }
    }

    return jsonResponse({ error: 'Not found' }, 404);
  },
};
