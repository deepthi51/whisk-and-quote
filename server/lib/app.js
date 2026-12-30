// Minimal dependency-free HTTP framework: routing, cookies, JSON + multipart bodies,
// security headers, rate limiting and compressed static file serving.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}
export const badRequest = (m, f) => new HttpError(400, m, f);
export const unauthorized = (m = 'Please sign in to continue.') => new HttpError(401, m);
export const forbidden = (m = 'You do not have access to this.') => new HttpError(403, m);
export const notFound = (m = 'Not found.') => new HttpError(404, m);
export const conflict = (m) => new HttpError(409, m);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.webmanifest']);

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const value = part.slice(i + 1).trim();
    try { out[part.slice(0, i).trim()] = decodeURIComponent(value); } catch { /* malformed cookie: ignore it */ }
  }
  return out;
}

export function serializeCookie(name, value, opts = {}) {
  let s = `${name}=${encodeURIComponent(value)}; Path=/`;
  if (opts.maxAge != null) s += `; Max-Age=${Math.floor(opts.maxAge)}`;
  if (opts.httpOnly !== false) s += '; HttpOnly';
  s += `; SameSite=${opts.sameSite || 'Lax'}`;
  if (opts.secure) s += '; Secure';
  return s;
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > limit) return reject(new HttpError(413, 'That upload is too large.'));
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'That upload is too large.'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export function parseMultipart(buf, boundary, { maxFiles = 6, maxFileSize = 8 * 1024 * 1024, maxFieldSize = 200 * 1024 } = {}) {
  const fields = {};
  const files = [];
  const delim = Buffer.from('--' + boundary);
  let pos = buf.indexOf(delim);
  while (pos !== -1) {
    let start = pos + delim.length;
    if (buf[start] === 45 && buf[start + 1] === 45) break; // closing delimiter
    start += 2; // CRLF after boundary
    const next = buf.indexOf(delim, start);
    if (next === -1) break;
    const part = buf.subarray(start, next - 2);
    const sep = part.indexOf('\r\n\r\n');
    if (sep === -1) { pos = next; continue; }
    const head = part.subarray(0, sep).toString('utf8');
    const body = part.subarray(sep + 4);
    const disp = /content-disposition:[^\r\n]*/i.exec(head)?.[0] || '';
    const name = /\bname="([^"]*)"/i.exec(disp)?.[1];
    const filename = /\bfilename="([^"]*)"/i.exec(disp)?.[1];
    if (name != null) {
      if (filename != null) {
        if (!filename && body.length === 0) { pos = next; continue; }
        if (files.length >= maxFiles) throw new HttpError(413, `You can upload at most ${maxFiles} files at once.`);
        if (body.length > maxFileSize) throw new HttpError(413, `Each file must be under ${Math.round(maxFileSize / 1048576)} MB.`);
        files.push({ field: name, filename: path.basename(filename), buffer: Buffer.from(body) });
      } else {
        if (body.length > maxFieldSize) throw new HttpError(413, 'A text field is too long.');
        fields[name] = body.toString('utf8');
      }
    }
    pos = next;
  }
  return { fields, files };
}

export function rateLimit({ windowMs, max, key = (req) => req.ip, message = 'Too many attempts. Please wait a moment and try again.' }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();
  const limit = (req) => {
    const k = key(req);
    const now = Date.now();
    let rec = hits.get(k);
    if (!rec || rec.reset < now) rec = { n: 0, reset: now + windowMs };
    rec.n += 1;
    hits.set(k, rec);
    if (rec.n > max) throw new HttpError(429, message);
  };
  limit.reset = (k) => hits.delete(k);
  return limit;
}

export function createApp({ publicDir, csp, secureCookies = false, paymentPopups = false }) {
  const routes = [];
  const globals = [];
  const gzipCache = new Map();
  const pages = new Map(); // plain HTML pages: address -> function returning the HTML, or null for "not found"
  const webhooks = new Set(); // called by other companies' servers, which prove who they are with a signature

  function add(method, pattern, ...handlers) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([a-zA-Z_]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    routes.push({ method, re, keys, handlers });
  }

  function decorate(req, res, url) {
    req.url_ = url;
    req.query = Object.fromEntries(url.searchParams);
    // Behind a hosting proxy / Cloudflare every request arrives from the proxy, so read the visitor's address from its
    // header, but only when TRUST_PROXY=true (otherwise anyone could spoof it to dodge rate limits).
    const fwd = process.env.TRUST_PROXY === 'true' ? (req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) : '';
    req.ip = fwd || req.socket.remoteAddress;
    req.cookies = parseCookies(req.headers.cookie || '');
    req.params = {};
    req.json = async () => {
      const ct = req.headers['content-type'] || '';
      if (!ct.includes('application/json')) throw badRequest('Expected a JSON request.');
      const raw = await readRaw(req, 512 * 1024);
      try { return raw.length ? JSON.parse(raw.toString('utf8')) : {}; } catch { throw badRequest('Malformed JSON.'); }
    };
    req.raw = () => readRaw(req, 1024 * 1024);
    req.multipart = async (opts) => {
      const ct = req.headers['content-type'] || '';
      const m = /multipart\/form-data;\s*boundary=(?:"([^"]+)"|([^;]+))/i.exec(ct);
      if (!m) throw badRequest('Expected a form upload.');
      const raw = await readRaw(req, 45 * 1024 * 1024);
      return parseMultipart(raw, m[1] || m[2], opts);
    };
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (data, status) => {
      if (status) res.statusCode = status;
      const body = JSON.stringify(data);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(body);
    };
    res.setCookie = (name, value, opts) => {
      const prev = res.getHeader('Set-Cookie') || [];
      res.setHeader('Set-Cookie', [].concat(prev, serializeCookie(name, value, { secure: secureCookies, ...opts })));
    };
  }

  function securityHeaders(res) {
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', `geolocation=(), microphone=(), payment=(self${paymentPopups ? ' "https://api.razorpay.com"' : ''})`);
    // Razorpay opens the bank's page in a pop-up and has to hear back from it.
    res.setHeader('Cross-Origin-Opener-Policy', paymentPopups ? 'same-origin-allow-popups' : 'same-origin');
    if (secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }

  async function serveStatic(req, res, pathname) {
    let rel = decodeURIComponent(pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const full = path.normalize(path.join(publicDir, rel));
    if (!full.startsWith(publicDir + path.sep) && full !== publicDir) throw notFound();
    let stat;
    try { stat = await fs.promises.stat(full); } catch { throw notFound(); }
    if (!stat.isFile()) throw notFound();
    const ext = path.extname(full).toLowerCase();
    const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    if (req.headers['if-none-match'] === etag) { res.statusCode = 304; return res.end(); }
    let data = await fs.promises.readFile(full);
    if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      const ck = full + etag;
      let gz = gzipCache.get(ck);
      if (!gz) { gz = zlib.gzipSync(data); gzipCache.set(ck, gz); }
      data = gz;
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
    }
    res.setHeader('Content-Length', data.length);
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    decorate(req, res, url);
    securityHeaders(res);
    try {
      const isApi = url.pathname.startsWith('/api/');
      if (!isApi) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
        const page = pages.get(url.pathname.replace(/(.)\/$/, '$1'));
        if (page) {
          const html = page();
          if (!html) throw notFound();
          res.setHeader('Content-Type', MIME['.html']);
          res.setHeader('Cache-Control', 'no-cache');
          return res.end(req.method === 'HEAD' ? undefined : html);
        }
        return await serveStatic(req, res, url.pathname);
      }
      // CSRF defence in depth (cookies are also SameSite=Lax): state-changing calls need a custom header,
      // which cross-site forms cannot set and cross-origin fetches cannot send without a CORS preflight.
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !req.headers['x-requested-with'] && !webhooks.has(url.pathname)) {
        throw forbidden('Missing request header.');
      }
      for (const g of globals) await g(req, res);
      let matchedPath = false;
      for (const r of routes) {
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        matchedPath = true;
        if (r.method !== req.method) continue;
        r.keys.forEach((k, i) => { req.params[k] = decodeURIComponent(m[i + 1]); });
        for (const h of r.handlers) {
          const out = await h(req, res);
          if (res.writableEnded || res.destroyed) return;
          if (out !== undefined) return res.json(out);
        }
        if (!res.writableEnded && !res.destroyed) res.json({ ok: true });
        return;
      }
      throw matchedPath ? new HttpError(405, 'Method not allowed.') : notFound('Unknown API endpoint.');
    } catch (err) {
      if (res.headersSent) return res.end();
      if (err instanceof HttpError) {
        return res.json({ error: err.message, fields: err.fields }, err.status);
      }
      console.error('[error]', req.method, req.url, err);
      res.json({ error: 'Something went wrong on our side. Please try again.' }, 500);
    }
  }

  // A request so malformed that handle() can't even start (e.g. an unparseable URL) must never take the server down.
  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.error('[error] bad request:', err.message);
      if (res.headersSent) return res.destroy();
      res.statusCode = 400;
      res.end('Bad request');
    });
  });
  server.requestTimeout = 60_000;
  server.headersTimeout = 20_000;

  return {
    use: (fn) => globals.push(fn),
    get: (p, ...h) => add('GET', p, ...h),
    post: (p, ...h) => add('POST', p, ...h),
    page: (p, fn) => pages.set(p, fn),
    webhook: (p, ...h) => { webhooks.add(p); add('POST', p, ...h); },
    put: (p, ...h) => add('PUT', p, ...h),
    delete: (p, ...h) => add('DELETE', p, ...h),
    server,
    listen: (port, host) => new Promise((res) => server.listen(port, host, () => res(server))),
  };
}

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
