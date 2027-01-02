import { Telegraf } from 'telegraf';
import { cleanUsername, isUsername, parsePayload } from './catalog.js';
import { isOpen } from './hours.js';
import { esc, T } from './texts.js';

const MAX_OPEN = 3;
const btn = (text, data) => ({ text, callback_data: data });
const url = (text, href) => ({ text, url: href });
const kb = (rows) => ({ reply_markup: { inline_keyboard: rows } });

/**
 * The shop bot. Payment is checked by hand: the buyer presses "I paid", the admin
 * looks at the Monobank jar and presses "Paid", then sends the stars and presses "Done".
 */
export function createBot({ token, admins, jarUrl, siteUrl, support, pricing, store, hours, now = () => new Date() }) {
  const bot = new Telegraf(token);
  const isAdmin = (id) => admins.includes(id);
  // What the buyer is typing right now (amount or nickname) and the order being put together.
  const drafts = new Map();

  const homeKb = () =>
    kb([
      [btn(T.buttons.stars, 'm:stars'), btn(T.buttons.premium, 'm:prem')],
      [btn(T.buttons.orders, 'm:orders')],
      [url(T.buttons.support, `https://t.me/${support}`), ...(siteUrl ? [url(T.buttons.site, siteUrl)] : [])],
    ]);

  const buyerLink = (o) => `<a href="tg://user?id=${o.user_id}">${o.buyer ? '@' + esc(o.buyer) : 'ID ' + o.user_id}</a>`;

  async function home(ctx) {
    drafts.delete(ctx.from.id);
    await ctx.reply(T.home(hours), { parse_mode: 'HTML', ...homeKb() });
  }

  // Step 2: who gets it. Step 3: confirm.
  async function askRecipient(ctx, draft) {
    draft.step = 'recipient';
    drafts.set(ctx.from.id, draft);
    const self = ctx.from.username;
    await ctx.reply(T.askRecipient, kb([...(self ? [[btn(T.buttons.self(self), 'rc:self')]] : []), [btn(T.buttons.cancel, 'd:no')]]));
  }

  async function showConfirm(ctx, draft) {
    const price = pricing.price(draft.kind, draft.amount);
    if (!price) {
      drafts.delete(ctx.from.id);
      await ctx.reply(T.notAvailable, homeKb());
      return;
    }
    draft.price = price;
    draft.step = 'confirm';
    drafts.set(ctx.from.id, draft);
    await ctx.reply(T.confirm(draft), {
      parse_mode: 'HTML',
      ...kb([[btn(T.buttons.confirm, 'd:ok')], [btn(T.buttons.editNick, 'rc:edit'), btn(T.buttons.cancel, 'd:no')]]),
    });
  }

  async function startOrder(ctx, kind, amount, recipient) {
    if (!pricing.price(kind, amount)) return ctx.reply(T.notAvailable, homeKb());
    const draft = { kind, amount, recipient: null };
    if (recipient && isUsername(recipient)) {
      draft.recipient = recipient;
      return showConfirm(ctx, draft);
    }
    return askRecipient(ctx, draft);
  }

  async function payMessage(ctx, o) {
    await ctx.reply(T.pay(o, jarUrl, hours), {
      parse_mode: 'HTML',
      ...kb([...(jarUrl ? [[url(T.buttons.jar, jarUrl)]] : []), [btn(T.buttons.paid, `o:claim:${o.id}`)], [btn(T.buttons.cancel, `o:cancel:${o.id}`)]]),
    });
  }

  async function notifyAdmins(o, text, keyboard) {
    const sent = [];
    for (const id of admins) {
      try {
        const m = await bot.telegram.sendMessage(id, text, { parse_mode: 'HTML', ...(keyboard ? kb(keyboard) : {}) });
        sent.push([id, m.message_id]);
      } catch {
        // An admin who never opened the bot: skip.
      }
    }
    store.setAdminMessages(o.id, sent);
  }

  /** Updates the same admin messages (every admin sees the current state of the order). */
  async function updateAdmins(o, text, keyboard) {
    for (const [chatId, messageId] of JSON.parse(o.admin_msgs)) {
      try {
        await bot.telegram.editMessageText(chatId, messageId, undefined, text, { parse_mode: 'HTML', ...(keyboard ? kb(keyboard) : {}) });
      } catch {
        // Too old to edit or deleted: ignore.
      }
    }
  }

  const tellBuyer = (o, text, extra = {}) => bot.telegram.sendMessage(o.user_id, text, { parse_mode: 'HTML', ...extra }).catch(() => {});

  // ---------------- Buyer ----------------

  bot.start(async (ctx) => {
    const p = parsePayload(ctx.payload);
    if (p) return startOrder(ctx, p.kind, p.amount, p.recipient);
    return home(ctx);
  });

  bot.command('orders', async (ctx) => {
    if (isAdmin(ctx.from.id)) return adminTodo(ctx);
    return myOrders(ctx);
  });

  bot.action('m:home', async (ctx) => {
    await ctx.answerCbQuery();
    return home(ctx);
  });

  bot.action('m:stars', async (ctx) => {
    await ctx.answerCbQuery();
    const packs = pricing.packages().map((p) => btn(`${p.stars.toLocaleString('uk-UA').replace(/\u00a0/g, ' ')}⭐ — ${p.price} ₴`, `pk:${p.stars}`));
    const rows = [];
    for (let i = 0; i < packs.length; i += 2) rows.push(packs.slice(i, i + 2));
    if (pricing.customAllowed()) rows.push([btn(T.buttons.custom, 'pk:custom')]);
    rows.push([btn(T.buttons.back, 'm:home')]);
    await ctx.reply(T.pickStars, kb(rows));
  });

  bot.action('m:prem', async (ctx) => {
    await ctx.answerCbQuery();
    const rows = pricing.premiumPlans().map((p) => [btn(`${p.months} міс. — ${p.price} ₴`, `pm:${p.months}`)]);
    rows.push([btn(T.buttons.back, 'm:home')]);
    await ctx.reply(T.pickPremium, kb(rows));
  });

  bot.action(/^pk:(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    return startOrder(ctx, 'stars', Number(ctx.match[1]));
  });

  bot.action('pk:custom', async (ctx) => {
    await ctx.answerCbQuery();
    drafts.set(ctx.from.id, { kind: 'stars', step: 'amount' });
    await ctx.reply(T.askCustom(pricing.minStars), kb([[btn(T.buttons.cancel, 'd:no')]]));
  });

  bot.action(/^pm:(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    return startOrder(ctx, 'premium', Number(ctx.match[1]));
  });

  bot.action('rc:self', async (ctx) => {
    await ctx.answerCbQuery();
    const draft = drafts.get(ctx.from.id);
    if (!draft) return home(ctx);
    if (!ctx.from.username) return ctx.reply(T.noUsernameSelf);
    draft.recipient = ctx.from.username;
    return showConfirm(ctx, draft);
  });

  bot.action('rc:edit', async (ctx) => {
    await ctx.answerCbQuery();
    const draft = drafts.get(ctx.from.id);
    if (!draft) return home(ctx);
    return askRecipient(ctx, draft);
  });

  bot.action('d:no', async (ctx) => {
    await ctx.answerCbQuery();
    return home(ctx);
  });

  bot.action('d:ok', async (ctx) => {
    await ctx.answerCbQuery();
    const draft = drafts.get(ctx.from.id);
    if (!draft || draft.step !== 'confirm') return home(ctx);
    if (store.openCount(ctx.from.id) >= MAX_OPEN) return ctx.reply(T.tooMany, homeKb());
    // The price is taken again at this moment, in case it changed while the buyer was thinking.
    const price = pricing.price(draft.kind, draft.amount);
    if (!price) {
      drafts.delete(ctx.from.id);
      return ctx.reply(T.notAvailable, homeKb());
    }
    drafts.delete(ctx.from.id);
    const o = store.create({ userId: ctx.from.id, buyer: ctx.from.username, kind: draft.kind, amount: draft.amount, recipient: draft.recipient, price });
    return payMessage(ctx, o);
  });

  bot.action(/^o:claim:(\d+)$/, async (ctx) => {
    const o = store.move(Number(ctx.match[1]), ['new'], 'claimed');
    if (!o || o.user_id !== ctx.from.id) return ctx.answerCbQuery(T.gone);
    await ctx.answerCbQuery();
    await ctx.reply(T.claimed(o, hours, isOpen(now(), hours)));
    await notifyAdmins(o, T.adminNew(o, buyerLink(o)), [[btn(T.buttons.adminPaid, `a:paid:${o.id}`), btn(T.buttons.adminNoPay, `a:nopay:${o.id}`)]]);
  });

  bot.action(/^o:cancel:(\d+)$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const mine = store.get(id);
    if (!mine || mine.user_id !== ctx.from.id) return ctx.answerCbQuery(T.gone);
    const o = store.move(id, ['new'], 'cancelled');
    if (!o) return ctx.answerCbQuery(T.cantCancel, { show_alert: true });
    await ctx.answerCbQuery();
    await ctx.reply(T.cancelled(o), homeKb());
  });

  bot.action('m:orders', async (ctx) => {
    await ctx.answerCbQuery();
    return myOrders(ctx);
  });

  async function myOrders(ctx) {
    const list = store.byUser(ctx.from.id);
    if (list.length === 0) return ctx.reply(T.noOrders, homeKb());
    const rows = list.filter((o) => o.status === 'new').map((o) => [btn(`${T.buttons.paid} · ${o.code}`, `o:claim:${o.id}`), btn(T.buttons.cancel, `o:cancel:${o.id}`)]);
    rows.push([btn(T.buttons.back, 'm:home')]);
    await ctx.reply(`${T.myOrders}\n\n${list.map(T.orderLine).join('\n')}`, { parse_mode: 'HTML', ...kb(rows) });
  }

  // ---------------- Admin ----------------

  async function adminTodo(ctx) {
    const list = store.todo();
    if (list.length === 0) return ctx.reply(T.adminNothing);
    for (const o of list) {
      if (o.status === 'claimed') {
        await ctx.reply(T.adminNew(o, buyerLink(o)), { parse_mode: 'HTML', ...kb([[btn(T.buttons.adminPaid, `a:paid:${o.id}`), btn(T.buttons.adminNoPay, `a:nopay:${o.id}`)]]) });
      } else {
        await ctx.reply(T.adminPaid(o, buyerLink(o)), { parse_mode: 'HTML', ...kb([[btn(T.buttons.adminDone, `a:done:${o.id}`)]]) });
      }
    }
  }

  bot.action(/^a:(paid|nopay|done):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery();
    const [, action, raw] = ctx.match;
    const id = Number(raw);
    if (action === 'paid') {
      const o = store.move(id, ['claimed'], 'paid');
      if (!o) return ctx.answerCbQuery(T.gone);
      await ctx.answerCbQuery('✅');
      await updateAdmins(o, T.adminPaid(o, buyerLink(o)), [[btn(T.buttons.adminDone, `a:done:${o.id}`)]]);
      await tellBuyer(o, T.paidNotice(o));
    } else if (action === 'nopay') {
      const o = store.move(id, ['claimed'], 'new');
      if (!o) return ctx.answerCbQuery(T.gone);
      await ctx.answerCbQuery('❌');
      await updateAdmins(o, T.adminNoPay(o));
      await tellBuyer(o, T.noPayNotice(o, support), kb([[btn(T.buttons.paid, `o:claim:${o.id}`)]]));
    } else {
      const o = store.move(id, ['paid'], 'done');
      if (!o) return ctx.answerCbQuery(T.gone);
      await ctx.answerCbQuery('🎁');
      await updateAdmins(o, T.adminDone(o));
      await tellBuyer(o, T.doneNotice(o), homeKb());
    }
    // The button pressed may be in a /orders list that is not among the stored messages.
    if (ctx.callbackQuery?.message) {
      const o = store.get(id);
      const text = o.status === 'paid' ? T.adminPaid(o, buyerLink(o)) : o.status === 'done' ? T.adminDone(o) : T.adminNoPay(o);
      const keyboard = o.status === 'paid' ? kb([[btn(T.buttons.adminDone, `a:done:${o.id}`)]]) : {};
      await ctx.editMessageText(text, { parse_mode: 'HTML', ...keyboard }).catch(() => {});
    }
  });

  // ---------------- Typed text ----------------

  bot.on('text', async (ctx) => {
    const draft = drafts.get(ctx.from.id);
    if (!draft) return home(ctx);
    const text = ctx.message.text.trim();
    if (draft.step === 'amount') {
      const n = Number(text.replace(/[\s_.,]/g, ''));
      if (!Number.isSafeInteger(n) || !pricing.starsPrice(n)) return ctx.reply(T.badCustom(pricing.minStars));
      draft.amount = n;
      return askRecipient(ctx, draft);
    }
    if (draft.step === 'recipient') {
      const name = cleanUsername(text);
      if (!isUsername(name)) return ctx.reply(T.badRecipient);
      draft.recipient = name;
      return showConfirm(ctx, draft);
    }
    return home(ctx);
  });

  bot.catch((err) => {
    console.error('bot error', err);
  });

  return bot;
}
