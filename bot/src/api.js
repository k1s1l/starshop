import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { cleanUsername, isUsername } from './catalog.js';
import { isOpen } from './hours.js';

const MAX_RECEIPT = 10 * 1024 * 1024;
const MAX_JSON = 4 * 1024;

/** Receipt type by its first bytes, not by what the browser says. */
export function receiptType(buf) {
  const hex = buf.subarray(0, 12).toString('hex');
  const ascii = buf.subarray(0, 12).toString('latin1');
  if (hex.startsWith('ffd8ff')) return { ext: 'jpg', isImage: true };
  if (hex.startsWith('89504e47')) return { ext: 'png', isImage: true };
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return { ext: 'webp', isImage: true };
  if (ascii.startsWith('%PDF')) return { ext: 'pdf', isImage: false };
  if (ascii.slice(4, 8) === 'ftyp' && /hei|mif1|heix/.test(ascii.slice(8, 12))) return { ext: 'heic', isImage: false };
  return null;
}

/** Simple sliding-window limit per key. */
export function limiter(max, windowMs, now = () => Date.now()) {
  const hits = new Map();
  return (key) => {
    const t = now();
    const list = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (list.length >= max) {
      hits.set(key, list);
      return false;
    }
    list.push(t);
    hits.set(key, list);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((x) => t - x < windowMs)) hits.delete(k);
    return true;
  };
}

const sameToken = (a, b) => {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && timingSafeEqual(x, y);
};

const publicOrder = (o) => ({ code: o.code, status: o.status, kind: o.kind, amount: o.amount, recipient: o.recipient, price: o.price });

/**
 * HTTP API for the site:
 *   POST /api/orders                {kind, amount, recipient} -> {code, token, price, ...}
 *   POST /api/orders/:code/receipt  body = the file, header X-Order-Token
 *   GET  /api/orders/:code          header X-Order-Token -> status
 */
export function createApi({ store, pricing, notifyOrder, allowedOrigins, hours, trustProxy = false, now = () => new Date() }) {
  const createLimit = limiter(10, 15 * 60_000);
  const receiptLimit = limiter(8, 15 * 60_000);
  const statusLimit = limiter(240, 15 * 60_000);

  function cors(req, res) {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Order-Token');
      res.setHeader('Access-Control-Max-Age', '600');
    }
  }

  const send = (res, code, body) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  function readBody(req, max) {
    return new Promise((resolve, reject) => {
      const declared = Number(req.headers['content-length'] || 0);
      if (declared > max) return reject(Object.assign(new Error('too_big'), { status: 413 }));
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > max) {
          reject(Object.assign(new Error('too_big'), { status: 413 }));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  const ipOf = (req) => (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '?';
  const info = () => ({ open: isOpen(now(), hours), hours: { from: hours.from, to: hours.to } });

  async function handle(req, res) {
    cors(req, res);
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    const url = new URL(req.url, 'http://x');
    const path = url.pathname.replace(/\/+$/, '');
    const ip = ipOf(req);

    if (req.method === 'GET' && path === '/api/health') return send(res, 200, { ok: true });

    if (req.method === 'POST' && path === '/api/orders') {
      if (!createLimit(ip)) return send(res, 429, { error: 'too_many' });
      let body;
      try {
        body = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8'));
      } catch {
        return send(res, 400, { error: 'bad_request' });
      }
      const kind = body?.kind === 'premium' ? 'premium' : body?.kind === 'stars' ? 'stars' : null;
      const amount = Number(body?.amount);
      const recipient = cleanUsername(body?.recipient);
      if (!kind || !Number.isSafeInteger(amount)) return send(res, 400, { error: 'bad_request' });
      if (!isUsername(recipient)) return send(res, 400, { error: 'bad_username' });
      // The price is always counted here, never taken from the browser.
      const price = pricing.price(kind, amount);
      if (!price) return send(res, 400, { error: 'unavailable' });
      const o = store.create({ kind, amount, recipient, price });
      return send(res, 201, { ...publicOrder(o), token: o.token, ...info() });
    }

    const m = /^\/api\/orders\/(S\d{5})(\/receipt)?$/i.exec(path);
    if (!m) return send(res, 404, { error: 'not_found' });
    const o = store.byCode(m[1]);
    if (!o || !sameToken(req.headers['x-order-token'], o.token)) return send(res, 404, { error: 'not_found' });

    if (req.method === 'GET' && !m[2]) {
      if (!statusLimit(ip)) return send(res, 429, { error: 'too_many' });
      return send(res, 200, { ...publicOrder(o), ...info() });
    }

    if (req.method === 'POST' && m[2]) {
      if (!receiptLimit(ip)) return send(res, 429, { error: 'too_many' });
      if (!['new', 'rejected'].includes(o.status)) return send(res, 409, { error: 'already_sent', ...publicOrder(o) });
      let buf;
      try {
        buf = await readBody(req, MAX_RECEIPT);
      } catch (e) {
        return send(res, e.status || 400, { error: e.status === 413 ? 'too_big' : 'bad_request' });
      }
      const type = buf.length > 100 ? receiptType(buf) : null;
      if (!type) return send(res, 400, { error: 'bad_file' });
      const claimed = store.claim(o.id);
      if (!claimed) return send(res, 409, { error: 'already_sent', ...publicOrder(store.get(o.id)) });
      const delivered = await notifyOrder(claimed, { buffer: buf, filename: `${claimed.code}.${type.ext}`, isImage: type.isImage });
      if (!delivered) {
        // Nobody got it: let the buyer try again instead of waiting forever.
        store.move(claimed.id, ['claimed'], o.status);
        return send(res, 503, { error: 'try_later' });
      }
      return send(res, 200, { ...publicOrder(claimed), ...info() });
    }

    return send(res, 405, { error: 'method' });
  }

  return createServer((req, res) => {
    handle(req, res).catch((e) => {
      console.error('api error', e);
      if (!res.headersSent) send(res, 500, { error: 'server' });
      else res.end();
    });
  });
}
