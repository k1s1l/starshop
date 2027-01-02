import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Telegram } from 'telegraf';
import { createBot } from '../src/bot.js';
import { cleanUsername, loadCatalog, makePricing, parsePayload } from '../src/catalog.js';
import { isOpen } from '../src/hours.js';
import { Store } from '../src/store.js';

const ADMIN = 1089178805;
const siteDir = fileURLToPath(new URL('../..', import.meta.url));
const { PRODUCTS } = loadCatalog(siteDir);
const pricing = makePricing(PRODUCTS);
const hours = { timeZone: 'Europe/Kyiv', from: 10, to: 23 };

function setup(clock = new Date('2027-01-02T12:00:00Z')) {
  const store = new Store(':memory:');
  const bot = createBot({ token: '1:x', admins: [ADMIN], jarUrl: 'https://send.monobank.ua/jar/TEST', siteUrl: '', support: 'starshop_help', pricing, store, hours, now: () => clock });
  bot.botInfo = { id: 1, is_bot: true, first_name: 'Shop', username: 'shop_bot' };
  const sent = [];
  let msgId = 100;
  // Telegraf makes a new Telegram client per update, so the fake goes on the prototype.
  Telegram.prototype.callApi = async (method, payload) => {
    sent.push({ method, ...payload });
    if (method === 'sendMessage') return { message_id: ++msgId, chat: { id: payload.chat_id }, date: 0, text: payload.text };
    return true;
  };
  let upd = 0;
  const from = (id, username) => ({ id, is_bot: false, first_name: 'U', username });
  const text = (id, t, username = 'buyer1') =>
    bot.handleUpdate({ update_id: ++upd, message: { message_id: ++upd, date: 0, chat: { id, type: 'private' }, from: from(id, username), text: t, ...(t.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: t.split(' ')[0].length }] } : {}) } });
  const press = (id, data, username = 'buyer1') =>
    bot.handleUpdate({ update_id: ++upd, callback_query: { id: String(++upd), from: from(id, username), chat_instance: 'c', data, message: { message_id: 5, date: 0, chat: { id, type: 'private' }, text: 'x' } } });
  const last = (chat) => [...sent].reverse().find((m) => m.method === 'sendMessage' && m.chat_id === chat);
  const buttons = (m) => (m?.reply_markup?.inline_keyboard ?? []).flat();
  const answers = () => sent.filter((m) => m.method === 'answerCallbackQuery').map((m) => m.text).filter(Boolean);
  return { store, bot, sent, text, press, last, buttons, answers };
}

test('prices match the site formula', () => {
  assert.equal(pricing.starsPrice(1000), 765);
  assert.equal(pricing.starsPrice(50), 40);
  assert.equal(pricing.starsPrice(1500), Math.ceil((1500 * 765) / 5000) * 5); // 1150
  assert.equal(pricing.starsPrice(300), 235); // 300 * 0.78 = 234 -> 235
  assert.equal(pricing.starsPrice(49), null);
  assert.equal(pricing.starsPrice(0), null);
  assert.equal(pricing.premiumPrice(6), 799);
  assert.equal(pricing.premiumPrice(7), null);
});

test('payload and usernames', () => {
  assert.deepEqual(parsePayload('st-1000-ivan_k'), { kind: 'stars', amount: 1000, recipient: 'ivan_k' });
  assert.deepEqual(parsePayload('pr-6'), { kind: 'premium', amount: 6, recipient: null });
  assert.equal(parsePayload('st-abc'), null);
  assert.equal(cleanUsername(' https://t.me/Ivan_K?x=1 '), 'Ivan_K');
  assert.equal(cleanUsername('@@ivan'), 'ivan');
});

test('working hours in Kyiv time', () => {
  assert.equal(isOpen(new Date('2027-01-02T08:00:00Z'), hours), true); // 10:00 Kyiv (winter UTC+2)
  assert.equal(isOpen(new Date('2027-01-02T07:59:00Z'), hours), false);
  assert.equal(isOpen(new Date('2027-01-02T20:59:00Z'), hours), true); // 22:59
  assert.equal(isOpen(new Date('2027-01-02T21:00:00Z'), hours), false); // 23:00
});

test('start screen shows hours and delivery time', async () => {
  const s = setup();
  await s.text(555, '/start');
  const m = s.last(555);
  assert.match(m.text, /з 10:00 до 23:00/);
  assert.match(m.text, /від 5 хвилин до 1 години/);
});

test('full order: pick pack, nickname, pay, admin confirms and delivers', async () => {
  const s = setup();
  await s.press(555, 'm:stars');
  assert.ok(s.buttons(s.last(555)).some((b) => b.callback_data === 'pk:1000' && b.text.includes('765')));
  await s.press(555, 'pk:1000');
  assert.match(s.last(555).text, /@username/);
  await s.text(555, 'bad name!');
  assert.match(s.last(555).text, /4–32/);
  await s.text(555, 'https://t.me/friend_one');
  const confirm = s.last(555);
  assert.match(confirm.text, /1 000⭐/);
  assert.match(confirm.text, /@friend_one/);
  assert.match(confirm.text, /765 ₴/);

  await s.press(555, 'd:ok');
  const pay = s.last(555);
  const [order] = s.store.byUser(555);
  assert.equal(order.status, 'new');
  assert.match(pay.text, new RegExp(order.code));
  assert.ok(s.buttons(pay).some((b) => b.url === 'https://send.monobank.ua/jar/TEST'));
  // Admin hears nothing until the buyer says they paid
  assert.equal(s.last(ADMIN), undefined);

  await s.press(555, `o:claim:${order.id}`);
  assert.match(s.last(555).text, /Перевіряємо оплату/);
  const adminMsg = s.last(ADMIN);
  assert.match(adminMsg.text, /Перевір оплату/);
  assert.match(adminMsg.text, /765 ₴/);
  assert.match(adminMsg.text, /@friend_one/);
  // Pressing "I paid" twice does not notify twice
  const before = s.sent.length;
  await s.press(555, `o:claim:${order.id}`);
  assert.equal(s.sent.filter((m) => m.method === 'sendMessage').length, s.sent.slice(0, before).filter((m) => m.method === 'sendMessage').length);

  // A stranger cannot confirm payment
  await s.press(777, `a:paid:${order.id}`, 'hacker');
  assert.equal(s.store.get(order.id).status, 'claimed');

  await s.press(ADMIN, `a:paid:${order.id}`, 'owner');
  assert.equal(s.store.get(order.id).status, 'paid');
  assert.match(s.last(555).text, /Оплату замовлення .* отримано/);
  assert.match(s.last(555).text, /5 хвилин – 1 години/);

  await s.press(ADMIN, `a:done:${order.id}`, 'owner');
  assert.equal(s.store.get(order.id).status, 'done');
  assert.match(s.last(555).text, /Готово!.*@friend_one/s);
  // Done twice is ignored
  await s.press(ADMIN, `a:done:${order.id}`, 'owner');
  assert.ok(s.answers().includes('Це замовлення вже оброблено.'));
});

test('site link opens the order right away; "no payment" lets buyer retry', async () => {
  const s = setup();
  await s.text(555, '/start st-250-winner_x');
  assert.match(s.last(555).text, /250⭐/);
  assert.match(s.last(555).text, /195 ₴/);
  await s.press(555, 'd:ok');
  const [o] = s.store.byUser(555);
  await s.press(555, `o:claim:${o.id}`);
  await s.press(ADMIN, `a:nopay:${o.id}`, 'owner');
  assert.equal(s.store.get(o.id).status, 'new');
  const msg = s.last(555);
  assert.match(msg.text, /не знайшли/);
  assert.ok(s.buttons(msg).some((b) => b.callback_data === `o:claim:${o.id}`));
});

test('custom amount, self nickname, premium, cancel and limit', async () => {
  const s = setup();
  await s.press(555, 'pk:custom');
  await s.text(555, '20');
  assert.match(s.last(555).text, /від 50/);
  await s.text(555, '1 500');
  await s.press(555, 'rc:self');
  assert.match(s.last(555).text, /1 500⭐.*@buyer1.*1 150 ₴/s);
  await s.press(555, 'd:ok');

  await s.press(555, 'pm:12');
  await s.text(555, '@gift_to');
  assert.match(s.last(555).text, /Premium на 12 місяців/);
  await s.press(555, 'd:ok');

  await s.press(555, 'pk:50');
  await s.text(555, 'someone');
  await s.press(555, 'd:ok');
  // fourth unpaid order is refused
  await s.press(555, 'pk:50');
  await s.text(555, 'someone');
  await s.press(555, 'd:ok');
  assert.match(s.last(555).text, /вже є 3 неоплачені/);
  assert.equal(s.store.byUser(555, 10).length, 3);

  const first = s.store.byUser(555, 10).at(-1);
  await s.press(555, `o:cancel:${first.id}`);
  assert.equal(s.store.get(first.id).status, 'cancelled');
  // another user's order cannot be cancelled
  const second = s.store.byUser(555, 10)[0];
  await s.press(999, `o:cancel:${second.id}`, 'other');
  assert.equal(s.store.get(second.id).status, 'new');
});

test('night order gets the closed-hours note; admin /orders lists the queue', async () => {
  const s = setup(new Date('2027-01-02T22:30:00Z')); // 00:30 Kyiv
  await s.text(555, '/start st-100-night_owl');
  await s.press(555, 'd:ok');
  const [o] = s.store.byUser(555);
  await s.press(555, `o:claim:${o.id}`);
  assert.match(s.last(555).text, /неробочий час.*після 10:00/s);
  await s.text(ADMIN, '/orders', 'owner');
  assert.match(s.last(ADMIN).text, new RegExp(`Перевір оплату ${o.code}`));
});
