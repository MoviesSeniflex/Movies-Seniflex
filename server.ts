import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { getDb, loadBlockedIpSet } from './server/db.ts';
import { createApiRouter } from './server/routes.ts';
import { extractClientIp } from './server/visitorIntelligence.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  process.env.npm_lifecycle_event === 'start';

const COMPRESSIBLE_EXT_RE = /\.(?:js|mjs|css|html|svg|json|txt|xml)$/i;
const gzipFileCache = new Map<string, { mtimeMs: number; size: number; gzipped: Buffer }>();

function compressionMiddleware(req: Request, res: Response, next: NextFunction): void {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (
    !acceptEncoding.includes('gzip') ||
    req.method === 'HEAD' ||
    req.path === '/api/catalog/events'
  ) {
    next();
    return;
  }

  const origJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    const serialized = JSON.stringify(body);
    if (serialized.length < 512 || res.headersSent || res.getHeader('Content-Encoding')) {
      return origJson(body);
    }
    zlib.gzip(Buffer.from(serialized, 'utf8'), { level: 6 }, (err, compressed) => {
      if (err || res.headersSent) {
        origJson(body);
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.length));
      res.end(compressed);
    });
    return res;
  }) as typeof res.json;

  next();
}

function sendGzippedStaticFile(req: Request, res: Response, filePath: string, cacheControl: string): boolean {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip') || !COMPRESSIBLE_EXT_RE.test(filePath)) {
    return false;
  }
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 512) return false;

    const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}-gz"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('Vary', 'Accept-Encoding');
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return true;
    }

    let cached = gzipFileCache.get(filePath);
    if (!cached || cached.mtimeMs !== stat.mtimeMs || cached.size !== stat.size) {
      const raw = fs.readFileSync(filePath);
      const gzipped = zlib.gzipSync(raw, { level: 6 });
      cached = { mtimeMs: stat.mtimeMs, size: stat.size, gzipped };
      if (gzipFileCache.size > 120) {
        const firstKey = gzipFileCache.keys().next().value;
        if (firstKey) gzipFileCache.delete(firstKey);
      }
      gzipFileCache.set(filePath, cached);
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType =
      ext === '.js' || ext === '.mjs'
        ? 'application/javascript; charset=utf-8'
        : ext === '.css'
        ? 'text/css; charset=utf-8'
        : ext === '.html'
        ? 'text/html; charset=utf-8'
        : ext === '.svg'
        ? 'image/svg+xml'
        : ext === '.json'
        ? 'application/json; charset=utf-8'
        : 'text/plain; charset=utf-8';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(cached.gzipped.length));
    res.end(cached.gzipped);
    return true;
  } catch {
    return false;
  }
}

async function startServer() {
  // Initialize SQLite schema & seed initial catalog on boot
  const db = getDb();
  let blockedIpsCache = loadBlockedIpSet(db);
  const refreshBlockedIps = () => {
    blockedIpsCache = loadBlockedIpSet(getDb());
  };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(compressionMiddleware);
  app.use(express.json({ limit: '10mb' }));

  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  // Enforce IP blocking on storefront and public APIs (never lock out /admin, /api/admin, /healthz, or static assets)
  app.use((req, res, next) => {
    const reqPath = req.path || '/';
    if (
      reqPath === '/healthz' ||
      reqPath === '/admin' ||
      reqPath.startsWith('/admin/') ||
      reqPath.startsWith('/api/admin') ||
      reqPath === '/api/track/blocked-status' ||
      /\.(?:js|mjs|css|jpe?g|png|webp|gif|svg|woff2?|ico|json)$/i.test(reqPath)
    ) {
      next();
      return;
    }
    const clientIp = extractClientIp(req);
    if (!blockedIpsCache.has(clientIp)) {
      next();
      return;
    }
    if (reqPath.startsWith('/api/')) {
      res.status(403).json({
        error: 'Your IP address has been blocked by the site administrator.',
        blocked: true,
        ip: clientIp,
      });
      return;
    }
    res
      .status(403)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Access Blocked — Movies Seniflex</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0e131f;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}.card{max-width:440px;background:#161d2f;border:1px solid #2b344a;border-radius:16px;padding:32px}h1{margin:0 0 12px;font-size:22px;color:#f8fafc}p{margin:0;color:#94a3b8;line-height:1.6;font-size:14px}.badge{display:inline-block;margin-top:16px;padding:6px 12px;border-radius:8px;background:rgba(244,63,94,.12);color:#fb7185;font-size:12px;font-family:monospace}</style></head><body><div class="card"><h1>Access Blocked</h1><p>Access from your network address has been restricted by the site administrator. If you believe this is a mistake, please contact support.</p><div class="badge">${clientIp.replace(/[<>&"']/g, '')}</div></div></body></html>`);
  });

  // Fast browser caching for static poster & media assets
  app.use((req, res, next) => {
    if (
      req.method === 'GET' &&
      /\.(jpe?g|png|webp|gif|woff2?|mp4|ico)$/i.test(req.path) &&
      !req.path.startsWith('/api/')
    ) {
      res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=604800');
    }
    next();
  });

  app.use('/api', createApiRouter({ onBlockedIpsChanged: refreshBlockedIps }));

  let mountedVite = false;
  if (!IS_PROD) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
      mountedVite = true;
    } catch (err) {
      console.warn('Vite dev middleware unavailable, serving built dist output:', err);
    }
  }

  if (!mountedVite) {
    const distDir = path.resolve(process.cwd(), 'dist');

    // Serve pre-gzipped & cached static JS/CSS/HTML/SVG bundles in production
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) {
        next();
        return;
      }
      const reqPath = req.path === '/' ? '/index.html' : req.path;
      if (!COMPRESSIBLE_EXT_RE.test(reqPath)) {
        next();
        return;
      }
      const safeRel = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
      const fullPath = path.join(distDir, safeRel);
      if (!fullPath.startsWith(distDir + path.sep)) {
        next();
        return;
      }
      const cacheControl = reqPath.endsWith('index.html')
        ? 'no-cache'
        : reqPath.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=604800';
      if (sendGzippedStaticFile(req, res, fullPath, cacheControl)) {
        return;
      }
      next();
    });

    app.use(
      express.static(distDir, {
        maxAge: '30d',
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.use((req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        if (sendGzippedStaticFile(req, res, indexHtml, 'no-cache')) {
          return;
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Movies Seniflex server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
