import { Telegraf } from 'telegraf';
import { T } from './texts.js';

const btn = (text, data) => ({ text, callback_data: data });
const kb = (rows) => ({ reply_markup: { inline_keyboard: rows } });

/** Buttons under an order, by its status. */
export function adminView(o) {
  if (o.status === 'claimed') return { text: T.check(o), keyboard: [[btn(T.buttons.paid, `a:paid:${o.id}`), btn(T.buttons.noPay, `a:nopay:${o.id}`)]] };
  if (o.status === 'paid') return { text: T.send(o), keyboard: [[btn(T.buttons.done, `a:done:${o.id}`)]] };
  if (o.status === 'done') return { text: T.done(o), keyboard: null };
  return { text: T.rejected(o), keyboard: null };
}

/**
 * The bot is only the admin's inbox: orders are placed on the site, and when the buyer
 * uploads a receipt it comes here with buttons "Paid / Not found", then "Sent".
 */
export function createBot({ token, admins, siteUrl, support, store, hours }) {
  const bot = new Telegraf(token);
  const isAdmin = (id) => admins.includes(id);

  /** Sends a new (or re-sent) order with its receipt to every admin. */
  async function notifyOrder(o, receipt) {
    const view = adminView(o);
    const extra = { caption: view.text, parse_mode: 'HTML', ...kb(view.keyboard) };
    const file = { source: receipt.buffer, filename: receipt.filename };
    const sent = [];
    for (const id of admins) {
      try {
        const m = receipt.isImage ? await bot.telegram.sendPhoto(id, file, extra) : await bot.telegram.sendDocument(id, file, extra);
        sent.push([id, m.message_id]);
      } catch (e) {
        console.error('admin notify failed', id, e.message);
      }
    }
    store.setAdminMessages(o.id, sent);
    return sent.length > 0;
  }

  async function updateAdmins(o) {
    const view = adminView(o);
    for (const [chatId, messageId] of JSON.parse(o.admin_msgs)) {
      await bot.telegram.editMessageCaption(chatId, messageId, undefined, view.text, { parse_mode: 'HTML', ...kb(view.keyboard ?? []) }).catch(() => {});
    }
  }

  bot.start(async (ctx) => {
    if (isAdmin(ctx.from.id)) return ctx.reply(T.adminHelp);
    return ctx.reply(T.start(hours, siteUrl, support), {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(siteUrl ? kb([[{ text: T.siteButton, url: siteUrl }]]) : {}),
    });
  });

  bot.command('orders', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return;
    const list = store.todo();
    if (list.length === 0) return ctx.reply(T.todoNone);
    for (const o of list) {
      const view = adminView(o);
      await ctx.reply(view.text, { parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...kb(view.keyboard ?? []) });
    }
  });

  bot.action(/^a:(paid|nopay|done):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery();
    const [, action, raw] = ctx.match;
    const id = Number(raw);
    const step = { paid: [['claimed'], 'paid', '✅'], nopay: [['claimed'], 'rejected', '❌'], done: [['paid'], 'done', '🎁'] }[action];
    const o = store.move(id, step[0], step[1]);
    if (!o) return ctx.answerCbQuery(T.gone);
    await ctx.answerCbQuery(step[2]);
    await updateAdmins(o);
    // The pressed message may come from /orders (plain text, not among the stored ones).
    const msg = ctx.callbackQuery.message;
    if (msg && !JSON.parse(o.admin_msgs).some(([c, m]) => c === msg.chat.id && m === msg.message_id)) {
      const view = adminView(o);
      await ctx.editMessageText(view.text, { parse_mode: 'HTML', ...kb(view.keyboard ?? []) }).catch(() => {});
    }
  });

  bot.catch((err) => console.error('bot error', err));

  return { bot, notifyOrder };
}
