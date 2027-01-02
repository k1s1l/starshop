import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanUsername, isUsername } from './catalog.js';
import { costs, DEFAULT_COSTS } from './finance.js';
import { dayStart, isOpen } from './hours.js';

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

/**
 * Telegram Mini App sign-in: checks initData with the bot token and returns the user, or null.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function checkInitData(initData, botToken, maxAgeSec = 86400, nowSec = Math.floor(Date.now() / 1000)) {
  if (!initData || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(check).digest('hex');
  if (!sameToken(expected, hash)) return null;
  const authDate = Number(params.get('auth_date'));
  if (!authDate || nowSec - authDate > maxAgeSec) return null;
  try {
    return JSON.parse(params.get('user'));
  } catch {
    return null;
  }
}

const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const ENTRY_TYPES = ['expense', 'income'];
const LEAD_STATUSES = ['new', 'talking', 'deal', 'declined'];

const publicOrder = (o) => ({ code: o.code, status: o.status, kind: o.kind, amount: o.amount, recipient: o.recipient, price: o.price });

/**
 * HTTP API for the site:
 *   POST /api/orders                {kind, amount, recipient} -> {code, token, price, ...}
 *   POST /api/orders/:code/receipt  body = the file, header X-Order-Token
 *   GET  /api/orders/:code          header X-Order-Token -> status
 */
export function createApi({
  store, pricing, notifyOrder, allowedOrigins, hours, trustProxy = false, now = () => new Date(),
  botToken = '', admins = [], dataDir = '', notifyLead = async () => false, changeStatus = async () => null, appHtml = '',
}) {
  const leadLimit = limiter(3, 60 * 60_000);
  const adminLimit = limiter(600, 15 * 60_000);
  const receiptsDir = dataDir ? join(dataDir, 'receipts') : '';
  if (receiptsDir) mkdirSync(receiptsDir, { recursive: true });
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

    // The admin panel page (Telegram Mini App). Data needs a valid Telegram sign-in.
    if (req.method === 'GET' && path === '/api/app') {
      res.writeHead(appHtml ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Frame-Options': 'SAMEORIGIN' });
      return res.end(appHtml || 'not found');
    }
    if (path.startsWith('/api/admin/')) return admin(req, res, path, url, ip);

    if (req.method === 'POST' && path === '/api/leads') {
      if (!leadLimit(ip)) return send(res, 429, { error: 'too_many' });
      let body;
      try {
        body = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8'));
      } catch {
        return send(res, 400, { error: 'bad_request' });
      }
      const lead = { channel: clip(body?.channel, 100), contact: clip(body?.contact, 100), subscribers: clip(body?.subscribers, 30), stars: clip(body?.stars, 30), note: clip(body?.note, 500) };
      if (lead.channel.length < 2 || lead.contact.length < 2) return send(res, 400, { error: 'bad_request' });
      const saved = store.addLead(lead);
      await notifyLead(saved);
      return send(res, 201, { ok: true });
    }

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
      if (receiptsDir) {
        const name = `${claimed.code}-${claimed.receipts}.${type.ext}`;
        try {
          writeFileSync(join(receiptsDir, name), buf);
          store.setReceipt(claimed.id, name);
        } catch (e) {
          console.error('receipt save failed', e.message);
        }
      }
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

  const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf', heic: 'image/heic' };
  const periodStart = (p) => {
    const t = now();
    if (p === 'today') return dayStart(t, hours.timeZone, 0);
    if (p === 'week') return dayStart(t, hours.timeZone, 6);
    if (p === 'month') return dayStart(t, hours.timeZone, 29);
    return 0;
  };
  const kop = (v) => {
    const n = Math.round(Number(String(v).replace(',', '.')) * 100);
    return Number.isSafeInteger(n) && n > 0 && n < 1e11 ? n : null;
  };

  async function jsonBody(req) {
    try {
      return JSON.parse((await readBody(req, MAX_JSON)).toString('utf8')) ?? {};
    } catch {
      return null;
    }
  }

  async function admin(req, res, path, url, ip) {
    if (!adminLimit(ip)) return send(res, 429, { error: 'too_many' });
    const user = checkInitData(req.headers['x-init-data'] || url.searchParams.get('auth'), botToken);
    if (!user || !admins.includes(Number(user.id))) return send(res, 401, { error: 'not_admin' });
    const route = path.slice('/api/admin/'.length);
    let m;

    if (req.method === 'GET' && route === 'summary') {
      const p = url.searchParams.get('period') || 'month';
      return send(res, 200, { period: p, ...store.summary(periodStart(p)) });
    }
    if (req.method === 'GET' && route === 'orders') {
      const status = url.searchParams.get('status') || '';
      const list = store.orders({ status: ['open', 'claimed', 'paid', 'done', 'rejected', 'new'].includes(status) ? status : '' });
      return send(res, 200, { orders: list.map(({ token, admin_msgs, ...o }) => o) });
    }
    if (req.method === 'POST' && (m = /^orders\/(\d+)\/(paid|nopay|done)$/.exec(route))) {
      const o = await changeStatus(Number(m[1]), m[2]);
      if (!o) return send(res, 409, { error: 'gone' });
      const { token, admin_msgs, ...rest } = o;
      return send(res, 200, { order: rest });
    }
    if (req.method === 'POST' && (m = /^orders\/(\d+)\/cost$/.exec(route))) {
      const body = await jsonBody(req);
      const cost = kop(body?.cost);
      if (cost === null || !store.get(Number(m[1]))) return send(res, 400, { error: 'bad_request' });
      const { token, admin_msgs, ...rest } = store.setCost(Number(m[1]), cost);
      return send(res, 200, { order: rest });
    }
    if (req.method === 'GET' && (m = /^orders\/(\d+)\/receipt$/.exec(route))) {
      const o = store.get(Number(m[1]));
      if (!o?.receipt || !receiptsDir || !/^S\d{5}-\d+\.(jpg|png|webp|pdf|heic)$/.test(o.receipt)) return send(res, 404, { error: 'not_found' });
      try {
        const file = readFileSync(join(receiptsDir, o.receipt));
        res.writeHead(200, { 'Content-Type': MIME[o.receipt.split('.').pop()], 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
        return res.end(file);
      } catch {
        return send(res, 404, { error: 'not_found' });
      }
    }
    if (req.method === 'GET' && route === 'entries') return send(res, 200, { entries: store.entries() });
    if (req.method === 'POST' && route === 'entries') {
      const body = await jsonBody(req);
      const amount = kop(body?.amount);
      const type = ENTRY_TYPES.includes(body?.type) ? body.type : null;
      const category = clip(body?.category, 40);
      if (!amount || !type || !category) return send(res, 400, { error: 'bad_request' });
      const at = Number(body?.at) > 0 ? Number(body.at) : Date.now();
      return send(res, 201, { entry: store.addEntry({ type, amount, category, note: clip(body?.note, 200), at }) });
    }
    if (req.method === 'POST' && (m = /^entries\/(\d+)\/delete$/.exec(route))) {
      return send(res, store.deleteEntry(Number(m[1])) ? 200 : 404, { ok: true });
    }
    if (req.method === 'GET' && route === 'leads') return send(res, 200, { leads: store.leads() });
    if (req.method === 'POST' && (m = /^leads\/(\d+)\/status$/.exec(route))) {
      const body = await jsonBody(req);
      if (!LEAD_STATUSES.includes(body?.status)) return send(res, 400, { error: 'bad_request' });
      const lead = store.setLeadStatus(Number(m[1]), body.status);
      return send(res, lead ? 200 : 404, { lead });
    }
    if (req.method === 'GET' && route === 'settings') return send(res, 200, { costs: costs(store) });
    if (req.method === 'POST' && route === 'settings') {
      const body = await jsonBody(req);
      const star = Number(String(body?.starCost ?? '').replace(',', '.'));
      if (!(star > 0 && star < 10)) return send(res, 400, { error: 'bad_request' });
      const premiumCost = {};
      for (const months of Object.keys(DEFAULT_COSTS.premiumCost)) {
        const v = Number(String(body?.premiumCost?.[months] ?? '').replace(',', '.'));
        if (v > 0 && v < 100000) premiumCost[months] = v;
      }
      store.setSetting('costs', { starCost: star, premiumCost: { ...DEFAULT_COSTS.premiumCost, ...premiumCost } });
      return send(res, 200, { costs: costs(store) });
    }
    return send(res, 404, { error: 'not_found' });
  }

  return createServer((req, res) => {
    handle(req, res).catch((e) => {
      console.error('api error', e);
      if (!res.headersSent) send(res, 500, { error: 'server' });
      else res.end();
    });
  });
}
