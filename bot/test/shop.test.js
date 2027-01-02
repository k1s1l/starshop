import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Telegram } from 'telegraf';
import { createApi, limiter, receiptType } from '../src/api.js';
import { createBot } from '../src/bot.js';
import { cleanUsername, loadCatalog, makePricing } from '../src/catalog.js';
import { isOpen } from '../src/hours.js';
import { Store } from '../src/store.js';

const ADMIN = 1089178805;
const ORIGIN = 'https://k1s1l.github.io';
const siteDir = fileURLToPath(new URL('../..', import.meta.url));
const pricing = makePricing(loadCatalog(siteDir).PRODUCTS);
const hours = { timeZone: 'Europe/Kyiv', from: 10, to: 23 };
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(200, 1)]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 32)]);

async function setup({ failTelegram = false } = {}) {
  const store = new Store(':memory:');
  const { bot, notifyOrder } = createBot({ token: '1:x', admins: [ADMIN], siteUrl: 'https://k1s1l.github.io/starshop/', support: 'starshop_help', store, hours });
  bot.botInfo = { id: 1, is_bot: true, first_name: 'Shop', username: 'shop_bot' };
  const sent = [];
  let msgId = 100;
  // Telegraf makes a new Telegram client per update, so the fake goes on the prototype.
  Telegram.prototype.callApi = async (method, payload) => {
    if (failTelegram && method !== 'answerCallbackQuery') throw new Error('403 blocked');
    sent.push({ method, ...payload });
    if (method.startsWith('send')) return { message_id: ++msgId, chat: { id: payload.chat_id }, date: 0 };
    return true;
  };
  const api = createApi({ store, pricing, notifyOrder, hours, allowedOrigins: [ORIGIN], now: () => new Date('2027-01-02T12:00:00Z') });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${api.address().port}`;
  const call = (path, { method = 'GET', body, token, type } = {}) =>
    fetch(base + path, {
      method,
      headers: { Origin: ORIGIN, ...(token ? { 'X-Order-Token': token } : {}), ...(type ? { 'Content-Type': type } : {}) },
      body,
    }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null), headers: r.headers }));
  const order = (data) => call('/api/orders', { method: 'POST', type: 'application/json', body: JSON.stringify(data) });
  let upd = 0;
  const press = (id, data) =>
    bot.handleUpdate({ update_id: ++upd, callback_query: { id: String(++upd), from: { id, is_bot: false, first_name: 'A' }, chat_instance: 'c', data, message: { message_id: 101, date: 0, chat: { id, type: 'private' }, caption: 'x' } } });
  const text = (id, t) =>
    bot.handleUpdate({ update_id: ++upd, message: { message_id: ++upd, date: 0, chat: { id, type: 'private' }, from: { id, is_bot: false, first_name: 'U' }, text: t, entities: [{ type: 'bot_command', offset: 0, length: t.length }] } });
  return { store, sent, call, order, press, text, close: () => new Promise((r) => api.close(r)) };
}

test('prices match the site formula', () => {
  assert.equal(pricing.starsPrice(1000), 765);
  assert.equal(pricing.starsPrice(1500), 1150);
  assert.equal(pricing.starsPrice(300), 235);
  assert.equal(pricing.starsPrice(49), null);
  assert.equal(pricing.premiumPrice(6), 799);
  assert.equal(pricing.premiumPrice(7), null);
  assert.equal(cleanUsername(' https://t.me/Ivan_K?x=1 '), 'Ivan_K');
});

test('working hours in Kyiv time', () => {
  assert.equal(isOpen(new Date('2027-01-02T08:00:00Z'), hours), true); // 10:00
  assert.equal(isOpen(new Date('2027-01-02T07:59:00Z'), hours), false);
  assert.equal(isOpen(new Date('2027-01-02T21:00:00Z'), hours), false); // 23:00
});

test('receipt type and rate limit', () => {
  assert.equal(receiptType(PNG).ext, 'png');
  assert.equal(receiptType(PDF).isImage, false);
  assert.equal(receiptType(Buffer.from('<html>hello world</html>')), null);
  const lim = limiter(2, 1000, () => 0);
  assert.deepEqual([lim('a'), lim('a'), lim('a'), lim('b')], [true, true, false, true]);
});

test('site order: create, upload receipt, admin gets it, confirms and delivers', async () => {
  const s = await setup();
  try {
    const c = await s.order({ kind: 'stars', amount: 1000, recipient: '@friend_one', price: 1 });
    assert.equal(c.status, 201);
    assert.equal(c.json.price, 765); // the browser's price is ignored
    assert.match(c.json.code, /^S\d{5}$/);
    assert.equal(c.json.open, true);
    assert.equal(c.headers.get('access-control-allow-origin'), ORIGIN);
    // nothing reaches the admin before the receipt
    assert.equal(s.sent.length, 0);

    const code = c.json.code, token = c.json.token;
    assert.equal((await s.call(`/api/orders/${code}`, { token: 'wrong' })).status, 404);
    assert.equal((await s.call(`/api/orders/${code}/receipt`, { method: 'POST', token, body: Buffer.from('not a picture'.repeat(20)) })).status, 400);

    const r = await s.call(`/api/orders/${code}/receipt`, { method: 'POST', token, body: PNG, type: 'image/png' });
    assert.equal(r.status, 200);
    assert.equal(r.json.status, 'claimed');
    const photo = s.sent.find((m) => m.method === 'sendPhoto');
    assert.equal(photo.chat_id, ADMIN);
    assert.match(photo.caption, new RegExp(`Нове замовлення ${code}`));
    assert.match(photo.caption, /1 000⭐/);
    assert.match(photo.caption, /@friend_one/);
    assert.match(photo.caption, /765 ₴/);
    assert.deepEqual(photo.reply_markup.inline_keyboard[0].map((b) => b.text), ['✅ Оплата є', '❌ Оплати немає']);
    // second receipt while it is being checked is refused
    assert.equal((await s.call(`/api/orders/${code}/receipt`, { method: 'POST', token, body: PNG })).status, 409);

    const id = s.store.byCode(code).id;
    await s.press(777, `a:paid:${id}`); // not an admin
    assert.equal(s.store.get(id).status, 'claimed');
    await s.press(ADMIN, `a:paid:${id}`);
    assert.equal((await s.call(`/api/orders/${code}`, { token })).json.status, 'paid');
    const edit = s.sent.filter((m) => m.method === 'editMessageCaption').at(-1);
    assert.match(edit.caption, /Надіслати/);
    assert.equal(edit.reply_markup.inline_keyboard[0][0].text, '🎁 Видано');

    await s.press(ADMIN, `a:done:${id}`);
    assert.equal((await s.call(`/api/orders/${code}`, { token })).json.status, 'done');
    assert.match(s.sent.filter((m) => m.method === 'editMessageCaption').at(-1).caption, /виконано/);
  } finally {
    await s.close();
  }
});

test('payment not found: buyer sees it and can upload again (PDF goes as a document)', async () => {
  const s = await setup();
  try {
    const { json } = await s.order({ kind: 'premium', amount: 12, recipient: 'gift_to' });
    assert.equal(json.price, 1449);
    await s.call(`/api/orders/${json.code}/receipt`, { method: 'POST', token: json.token, body: PNG });
    const id = s.store.byCode(json.code).id;
    await s.press(ADMIN, `a:nopay:${id}`);
    assert.equal((await s.call(`/api/orders/${json.code}`, { token: json.token })).json.status, 'rejected');
    const again = await s.call(`/api/orders/${json.code}/receipt`, { method: 'POST', token: json.token, body: PDF });
    assert.equal(again.status, 200);
    const doc = s.sent.find((m) => m.method === 'sendDocument');
    assert.match(doc.caption, /квитанція ще раз/);
    assert.match(doc.caption, /Premium на 12 місяців/);
  } finally {
    await s.close();
  }
});

test('bad orders are refused; if Telegram is down the buyer can retry', async () => {
  const s = await setup({ failTelegram: true });
  try {
    assert.equal((await s.order({ kind: 'stars', amount: 20, recipient: 'ivan_k' })).json.error, 'unavailable');
    assert.equal((await s.order({ kind: 'stars', amount: 100, recipient: 'a b' })).json.error, 'bad_username');
    assert.equal((await s.order({ kind: 'nft', amount: 1, recipient: 'ivan_k' })).status, 400);
    const { json } = await s.order({ kind: 'stars', amount: 100, recipient: 'ivan_k' });
    const r = await s.call(`/api/orders/${json.code}/receipt`, { method: 'POST', token: json.token, body: PNG });
    assert.equal(r.status, 503);
    assert.equal(s.store.byCode(json.code).status, 'new');
  } finally {
    await s.close();
  }
});

test('bot: buyers get the site link and hours, admin gets /orders', async () => {
  const s = await setup();
  try {
    await s.text(555, '/start');
    const hello = s.sent.find((m) => m.chat_id === 555);
    assert.match(hello.text, /з 10:00 до 23:00/);
    assert.match(hello.text, /від 5 хвилин до 1 години/);
    assert.equal(hello.reply_markup.inline_keyboard[0][0].url, 'https://k1s1l.github.io/starshop/');

    const { json } = await s.order({ kind: 'stars', amount: 500, recipient: 'ivan_k' });
    await s.call(`/api/orders/${json.code}/receipt`, { method: 'POST', token: json.token, body: PNG });
    await s.text(ADMIN, '/orders');
    assert.match(s.sent.filter((m) => m.chat_id === ADMIN && m.method === 'sendMessage').at(-1).text, new RegExp(json.code));
    await s.text(555, '/orders'); // a buyer sees nothing
    assert.equal(s.sent.filter((m) => m.chat_id === 555).length, 1);
  } finally {
    await s.close();
  }
});
