import { createReadStream, existsSync, realpathSync } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Logger } from './deps.js';

/** `apps/client/dist`, resolved relative to this source file (apps/server/src). */
export const DEFAULT_CLIENT_DIST = fileURLToPath(new URL('../../client/dist/', import.meta.url));

/** CLIENT_DIST env var (resolved against the working directory) or the default. */
export function clientDistFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.CLIENT_DIST?.trim();
  return configured ? path.resolve(configured) : DEFAULT_CLIENT_DIST;
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

export function contentTypeFor(file: string): string {
  return CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

const CACHE_IMMUTABLE = 'public, max-age=31536000, immutable';
const CACHE_NONE = 'no-cache';

export interface StaticHandlerOptions {
  /** Absolute path of the built client (the folder that contains index.html). */
  root: string;
  log: Logger;
}

export interface StaticHandler {
  /** Returns true when the request was handled (always, for GET/HEAD). */
  (req: IncomingMessage, res: ServerResponse): boolean;
  /** True when `<root>/index.html` exists. Logs a build hint once while it does not. */
  ready(): boolean;
  readonly root: string;
}

type Resolved = { ok: true; rel: string } | { ok: false; status: 400 };

/**
 * Turns a request URL into a safe relative path inside the dist root, or rejects it.
 * Rejects `..` and `.` segments (raw or percent-encoded), backslashes, drive letters, NUL and bad encodings.
 */
export function resolveRequestPath(rawUrl: string): Resolved {
  const pathname = rawUrl.split('?')[0]?.split('#')[0] ?? '';
  if (!pathname.startsWith('/') || pathname.startsWith('//')) return { ok: false, status: 400 };
  const segments: string[] = [];
  for (const rawSeg of pathname.slice(1).split('/')) {
    let seg: string;
    try {
      seg = decodeURIComponent(rawSeg);
    } catch {
      return { ok: false, status: 400 };
    }
    if (seg === '..' || seg === '.' || /[\\/:\0]/.test(seg)) return { ok: false, status: 400 };
    if (seg !== '') segments.push(seg);
  }
  return { ok: true, rel: segments.join('/') };
}

function isInside(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function createStaticHandler(opts: StaticHandlerOptions): StaticHandler {
  const root = path.resolve(opts.root);
  let missingLogged = false;
  let realRoot: string | null = null;

  const distReady = (): boolean => {
    if (realRoot && existsSync(path.join(realRoot, 'index.html'))) return true;
    if (existsSync(path.join(root, 'index.html'))) {
      realRoot = realpathSync(root);
      missingLogged = false;
      return true;
    }
    realRoot = null;
    if (!missingLogged) {
      missingLogged = true;
      opts.log.info(`web client not found at ${root}; run "npm run build -w @mobop/client" or set CLIENT_DIST`);
    }
    return false;
  };

  const send = (res: ServerResponse, status: number, body: string): void => {
    res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': CACHE_NONE }).end(body);
  };

  const serveFile = (req: IncomingMessage, res: ServerResponse, file: string, size: number, cache: string): void => {
    res.writeHead(200, {
      'content-type': contentTypeFor(file),
      'content-length': size,
      'cache-control': cache,
      'x-content-type-options': 'nosniff',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = createReadStream(file);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const resolved = resolveRequestPath(req.url ?? '/');
    if (!resolved.ok) {
      send(res, 400, 'bad request');
      return;
    }
    if (!distReady() || !realRoot) {
      send(res, 404, 'web client not built');
      return;
    }
    const base = realRoot;
    const isAsset = resolved.rel === 'assets' || resolved.rel.startsWith('assets/');

    if (resolved.rel !== '') {
      const candidate = path.resolve(base, resolved.rel);
      if (!isInside(base, candidate)) {
        send(res, 400, 'bad request');
        return;
      }
      try {
        // realpath follows symlinks, so a link pointing outside the root is rejected too.
        const real = await realpath(candidate);
        if (!isInside(base, real)) {
          send(res, 404, 'not found');
          return;
        }
        const st = await stat(real);
        if (st.isFile()) {
          // Hashed files under /assets never change; everything else (index.html, icons, manifest) revalidates.
          serveFile(req, res, real, st.size, isAsset ? CACHE_IMMUTABLE : CACHE_NONE);
          return;
        }
      } catch {
        // Missing file: fall through.
      }
      // Missing hashed assets and missing files with an extension (e.g. /favicon.ico) are real 404s.
      if (isAsset || path.extname(resolved.rel) !== '') {
        send(res, 404, 'not found');
        return;
      }
    }

    // SPA fallback: `/`, `/j/ABCD`, `/room/ABCD`, ...
    const index = path.join(base, 'index.html');
    try {
      const st = await stat(index);
      serveFile(req, res, index, st.size, CACHE_NONE);
    } catch {
      send(res, 404, 'web client not built');
    }
  };

  const handler = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    handle(req, res).catch((err: unknown) => {
      opts.log.warn('static file error', { error: err instanceof Error ? err.message : String(err) });
      if (!res.headersSent) send(res, 500, 'internal error');
      else res.destroy();
    });
    return true;
  };
  return Object.assign(handler, { ready: distReady, root });
}
