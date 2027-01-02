import { Telegraf } from 'telegraf';
import { costOf, costs } from './finance.js';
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
export function createBot({ token, admins, siteUrl, support, store, hours, appUrl = '' }) {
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

  const appKb = () => (appUrl ? kb([[{ text: T.appButton, web_app: { url: appUrl } }]]) : {});

  /** The "Panel" button next to the message field, for every admin. */
  async function setupAdminMenu() {
    if (!appUrl) return;
    for (const id of admins) {
      await bot.telegram.setChatMenuButton({ chatId: id, menuButton: { type: 'web_app', text: T.appMenu, web_app: { url: appUrl } } }).catch(() => {});
    }
  }

  async function notifyLead(lead) {
    let ok = false;
    for (const id of admins) {
      try {
        await bot.telegram.sendMessage(id, T.lead(lead), { parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...appKb() });
        ok = true;
      } catch (e) {
        console.error('lead notify failed', id, e.message);
      }
    }
    return ok;
  }

  /** Status change from the bot buttons or from the panel. Returns the order or null. */
  async function changeStatus(id, action) {
    let o = null;
    if (action === 'paid') o = store.move(id, ['claimed'], 'paid');
    else if (action === 'nopay') o = store.move(id, ['claimed'], 'rejected');
    else if (action === 'done') {
      const cur = store.get(id);
      if (cur) o = store.finish(id, costOf(cur, costs(store)));
    }
    if (o) await updateAdmins(o);
    return o;
  }

  bot.start(async (ctx) => {
    if (isAdmin(ctx.from.id)) return ctx.reply(T.adminHelp, appKb());
    return ctx.reply(T.start(hours, siteUrl, support), {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(siteUrl ? kb([[{ text: T.siteButton, url: siteUrl }]]) : {}),
    });
  });

  bot.command('app', async (ctx) => {
    if (isAdmin(ctx.from.id) && appUrl) return ctx.reply(T.adminHelp, appKb());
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
    const o = await changeStatus(id, action);
    if (!o) return ctx.answerCbQuery(T.gone);
    await ctx.answerCbQuery({ paid: '✅', nopay: '❌', done: '🎁' }[action]);
    // The pressed message may come from /orders (plain text, not among the stored ones).
    const msg = ctx.callbackQuery.message;
    if (msg && !JSON.parse(o.admin_msgs).some(([c, m]) => c === msg.chat.id && m === msg.message_id)) {
      const view = adminView(o);
      await ctx.editMessageText(view.text, { parse_mode: 'HTML', ...kb(view.keyboard ?? []) }).catch(() => {});
    }
  });

  bot.catch((err) => console.error('bot error', err));

  return { bot, notifyOrder, notifyLead, changeStatus, setupAdminMenu };
}
