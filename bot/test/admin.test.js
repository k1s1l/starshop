import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Telegram } from 'telegraf';
import { checkInitData, createApi } from '../src/api.js';
import { createBot } from '../src/bot.js';
import { loadCatalog, makePricing } from '../src/catalog.js';
import { Store } from '../src/store.js';

const TOKEN = '123:secret';
const ADMIN = 1089178805;
const ORIGIN = 'https://k1s1l.github.io';
const pricing = makePricing(loadCatalog(fileURLToPath(new URL('../..', import.meta.url))).PRODUCTS);
const hours = { timeZone: 'Europe/Kyiv', from: 10, to: 23 };
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(200, 1)]);

/** Signs initData the way Telegram does. */
function initData(userId, token = TOKEN, authDate = Math.floor(Date.now() / 1000)) {
  const p = new URLSearchParams({ auth_date: String(authDate), query_id: 'q1', user: JSON.stringify({ id: userId, first_name: 'A' }) });
  const check = [...p.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  p.set('hash', createHmac('sha256', secret).update(check).digest('hex'));
  return p.toString();
}

async function setup() {
  const store = new Store(':memory:');
  const sent = [];
  Telegram.prototype.callApi = async (method, payload) => {
    sent.push({ method, ...payload });
    return method.startsWith('send') ? { message_id: sent.length, chat: { id: payload.chat_id } } : true;
  };
  const { bot, notifyOrder, notifyLead, changeStatus } = createBot({ token: TOKEN, admins: [ADMIN], siteUrl: '', support: 'starshop_help', store, hours, appUrl: 'https://shop.example/api/app' });
  bot.botInfo = { id: 1, is_bot: true, first_name: 'S', username: 's' };
  const api = createApi({
    store, pricing, notifyOrder, notifyLead, changeStatus, hours, allowedOrigins: [ORIGIN],
    botToken: TOKEN, admins: [ADMIN], dataDir: mkdtempSync(join(tmpdir(), 'shop-')), appHtml: '<html>panel</html>',
  });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${api.address().port}`;
  const req = (path, { body, auth = initData(ADMIN), raw, headers = {} } = {}) =>
    fetch(base + path, {
      method: body !== undefined || raw ? 'POST' : 'GET',
      headers: { Origin: ORIGIN, ...(auth ? { 'X-Init-Data': auth } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    }).then(async (r) => ({ status: r.status, json: await r.clone().json().catch(() => null), buf: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') }));
  async function paidOrder(amount, recipient = 'buyer_one') {
    const c = await req('/api/orders', { body: { kind: 'stars', amount, recipient }, auth: '' });
    await req(`/api/orders/${c.json.code}/receipt`, { raw: PNG, auth: '', headers: { 'X-Order-Token': c.json.token } });
    return store.byCode(c.json.code);
  }
  return { store, sent, req, paidOrder, close: () => new Promise((r) => api.close(r)) };
}

test('initData: valid, wrong token, too old, tampered', () => {
  assert.equal(checkInitData(initData(ADMIN), TOKEN).id, ADMIN);
  assert.equal(checkInitData(initData(ADMIN, '999:other'), TOKEN), null);
  assert.equal(checkInitData(initData(ADMIN, TOKEN, 1000), TOKEN), null);
  assert.equal(checkInitData(initData(ADMIN).replace('first_name', 'first_nam3'), TOKEN), null);
  assert.equal(checkInitData('', TOKEN), null);
});

test('panel: only the admin gets data; the page itself is served', async () => {
  const s = await setup();
  try {
    assert.equal((await s.req('/api/admin/summary', { auth: '' })).status, 401);
    assert.equal((await s.req('/api/admin/summary', { auth: initData(555) })).status, 401);
    assert.equal((await s.req('/api/admin/summary')).status, 200);
    const page = await s.req('/api/app', { auth: '' });
    assert.equal(page.status, 200);
    assert.match(page.buf.toString(), /panel/);
  } finally {
    await s.close();
  }
});

test('panel: orders, actions, receipt, profit and net with expenses', async () => {
  const s = await setup();
  try {
    const o = await s.paidOrder(1000);
    const list = await s.req('/api/admin/orders?status=open');
    assert.equal(list.json.orders.length, 1);
    assert.equal(list.json.orders[0].token, undefined); // the buyer's secret never leaves
    const rc = await s.req(`/api/admin/orders/${o.id}/receipt`);
    assert.equal(rc.type, 'image/png');
    assert.deepEqual(rc.buf, PNG);
    assert.equal((await s.req(`/api/admin/orders/${o.id}/receipt`, { auth: '' })).status, 401);

    assert.equal((await s.req(`/api/admin/orders/${o.id}/done`, { body: {} })).status, 409); // not paid yet
    assert.equal((await s.req(`/api/admin/orders/${o.id}/paid`, { body: {} })).json.order.status, 'paid');
    const done = await s.req(`/api/admin/orders/${o.id}/done`, { body: {} });
    assert.equal(done.json.order.status, 'done');
    assert.equal(done.json.order.cost, 74000); // 1000 × 0.74 ₴
    // the bot message was updated too
    assert.ok(s.sent.some((m) => m.method === 'editMessageCaption' && /виконано/.test(m.caption)));

    await s.req('/api/admin/entries', { body: { type: 'expense', amount: '50', category: 'Реклама' } });
    await s.req('/api/admin/entries', { body: { type: 'income', amount: '100,5', category: 'Батли' } });
    assert.equal((await s.req('/api/admin/entries', { body: { type: 'expense', amount: '-3', category: 'x' } })).status, 400);
    const sum = (await s.req('/api/admin/summary?period=today')).json;
    assert.equal(sum.revenue, 76500);
    assert.equal(sum.cost, 74000);
    assert.equal(sum.profit, 2500);
    assert.equal(sum.income, 10050);
    assert.equal(sum.expenses, 5000);
    assert.equal(sum.net, 2500 + 10050 - 5000);
    assert.equal(sum.stars, 1000);

    // cost setting changes future orders only
    assert.equal((await s.req('/api/admin/settings', { body: { starCost: '0,70', premiumCost: { 6: 700 } } })).json.costs.starCost, 0.7);
    const o2 = await s.paidOrder(100);
    await s.req(`/api/admin/orders/${o2.id}/paid`, { body: {} });
    assert.equal((await s.req(`/api/admin/orders/${o2.id}/done`, { body: {} })).json.order.cost, 7000);
    assert.equal((await s.req(`/api/admin/orders/${o.id}/cost`, { body: { cost: '720' } })).json.order.cost, 72000);

    // deleting an entry
    const { entries } = (await s.req('/api/admin/entries')).json;
    await s.req(`/api/admin/entries/${entries[0].id}/delete`, { body: {} });
    assert.equal((await s.req('/api/admin/entries')).json.entries.length, 1);
  } finally {
    await s.close();
  }
});

test('leads from the site go to the bot and the panel', async () => {
  const s = await setup();
  try {
    assert.equal((await s.req('/api/leads', { auth: '', body: { channel: 'x' } })).status, 400);
    const r = await s.req('/api/leads', { auth: '', body: { channel: '@clash_test', contact: '@admin_one', subscribers: '1200', stars: '500', note: 'батл щосуботи' } });
    assert.equal(r.status, 201);
    const msg = s.sent.find((m) => m.method === 'sendMessage' && m.chat_id === ADMIN);
    assert.match(msg.text, /Нова заявка/);
    assert.match(msg.text, /@clash_test/);
    const { leads } = (await s.req('/api/admin/leads')).json;
    assert.equal(leads[0].status, 'new');
    assert.equal((await s.req('/api/admin/summary')).json.newLeads, 1);
    await s.req(`/api/admin/leads/${leads[0].id}/status`, { body: { status: 'deal' } });
    assert.equal((await s.req('/api/admin/leads')).json.leads[0].status, 'deal');
    assert.equal((await s.req(`/api/admin/leads/${leads[0].id}/status`, { body: { status: 'hack' } })).status, 400);
    // spam limit: 3 per hour
    for (let i = 0; i < 3; i++) await s.req('/api/leads', { auth: '', body: { channel: 'ch' + i, contact: 'cc' } });
    assert.equal((await s.req('/api/leads', { auth: '', body: { channel: 'more', contact: 'cc' } })).status, 429);
  } finally {
    await s.close();
  }
});
