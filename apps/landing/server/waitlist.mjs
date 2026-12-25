// Ruvee landing waitlist service. Node built-ins only, no dependencies.
//
//   POST /api/waitlist  {"email": "...", "company": ""}  -> 204 (stored or already present)
//   GET  /api/waitlist/health                              -> 200
//
// Emails are appended to a JSON Lines file (one {"email","at"} per line, mode 0600). No IP
// addresses are stored; they are only kept in memory for rate limiting.
//
// Environment:
//   RUVEE_WAITLIST_HOST   default 127.0.0.1 (keep it on loopback; Caddy proxies to it)
//   RUVEE_WAITLIST_PORT   default 4300
//   RUVEE_WAITLIST_FILE   default ./waitlist.jsonl
//   RUVEE_LANDING_STATIC  set to a directory to also serve the static site (local development)
import { createServer } from 'node:http';
import { appendFile, mkdir, readFile, stat } from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';

const HOST = process.env.RUVEE_WAITLIST_HOST ?? '127.0.0.1';
const PORT = Number(process.env.RUVEE_WAITLIST_PORT ?? 4300);
const FILE = resolve(process.env.RUVEE_WAITLIST_FILE ?? 'waitlist.jsonl');
const STATIC = process.env.RUVEE_LANDING_STATIC ? resolve(process.env.RUVEE_LANDING_STATIC) : null;

const MAX_BODY = 2048;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 6;
const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/;

await mkdir(dirname(FILE), { recursive: true, mode: 0o700 });

const known = new Set();
if (existsSync(FILE)) {
  for (const line of (await readFile(FILE, 'utf8')).split('\n')) {
    if (!line.trim()) continue;
    try {
      known.add(JSON.parse(line).email);
    } catch {
      /* skip a damaged line */
    }
  }
}

const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  return list.length > RATE_MAX;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, list] of hits) if (list.every((t) => now - t >= RATE_WINDOW_MS)) hits.delete(ip);
}, RATE_WINDOW_MS).unref();

// Writes are serialised so concurrent requests never interleave lines.
let queue = Promise.resolve();
const store = (email) =>
  (queue = queue.then(() =>
    appendFile(FILE, JSON.stringify({ email, at: new Date().toISOString() }) + '\n', {
      mode: 0o600,
    }),
  ));

function send(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((ok, fail) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        fail(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    req.on('error', fail);
  });
}

async function waitlist(req, res) {
  // Caddy replaces X-Forwarded-For with the client address (it trusts no upstream proxy).
  const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress)
    .split(',')[0]
    .trim();
  if (limited(ip)) return send(res, 429, { error: 'rate_limited' });
  if (!String(req.headers['content-type']).startsWith('application/json')) {
    return send(res, 415, { error: 'unsupported_media_type' });
  }
  let data;
  try {
    data = JSON.parse(await readBody(req));
  } catch (e) {
    return send(res, e.status ?? 400, { error: 'bad_request' });
  }
  // Honeypot: bots fill the hidden field. Answer as if it worked, store nothing.
  if (typeof data?.company === 'string' && data.company.length > 0) return send(res, 204);

  const email = typeof data?.email === 'string' ? data.email.trim().toLowerCase() : '';
  if (email.length > 254 || !EMAIL.test(email)) return send(res, 422, { error: 'invalid_email' });

  if (!known.has(email)) {
    known.add(email);
    try {
      await store(email);
    } catch (e) {
      known.delete(email);
      console.error('waitlist: write failed', e.code ?? e.message);
      return send(res, 500, { error: 'storage' });
    }
    console.log(`waitlist: +1 (total ${known.size})`);
  }
  return send(res, 204);
}

// ---------- Local development only: static files with the production headers ----------
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
};
const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; " +
  "connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  if (path.endsWith('/')) path += 'index.html';
  const file = join(STATIC, path);
  if (!file.startsWith(STATIC)) return send(res, 404, { error: 'not_found' });
  try {
    const s = await stat(file);
    if (!s.isFile()) throw new Error();
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    createReadStream(file).pipe(res);
  } catch {
    send(res, 404, { error: 'not_found' });
  }
}

const server = createServer(async (req, res) => {
  try {
    const path = req.url.split('?')[0];
    if (path === '/api/waitlist' && req.method === 'POST') return await waitlist(req, res);
    if (path === '/api/waitlist/health' && req.method === 'GET')
      return send(res, 200, { ok: true });
    if (STATIC && (req.method === 'GET' || req.method === 'HEAD'))
      return await serveStatic(req, res);
    send(res, 404, { error: 'not_found' });
  } catch (e) {
    console.error('waitlist: unexpected', e);
    if (!res.headersSent) send(res, 500, { error: 'internal' });
  }
});
server.requestTimeout = 10_000;
server.headersTimeout = 5_000;
server.listen(PORT, HOST, () => {
  console.log(`waitlist: listening on http://${HOST}:${PORT} (${known.size} stored, file ${FILE})`);
  if (STATIC) console.log(`waitlist: serving static files from ${STATIC}`);
});
