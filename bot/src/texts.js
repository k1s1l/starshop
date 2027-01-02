export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = (n) => Number(n).toLocaleString('uk-UA').replace(/\u00a0/g, ' ');
const months = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'місяць' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'місяці' : 'місяців');

export const what = (o) => (o.kind === 'stars' ? `${fmt(o.amount)}⭐` : `Telegram Premium на ${o.amount} ${months(o.amount)}`);
export const uah = (n) => `${fmt(n)} ₴`;
const who = (o) => `<a href="https://t.me/${esc(o.recipient)}">@${esc(o.recipient)}</a>`;

export const T = {
  start: (h, site, support) =>
    '⭐ <b>StarShop</b>\n\nЗамовлення оформлюються на сайті: обираєш зірки або Premium, оплачуєш і прикріплюєш квитанцію.\n\n' +
    `🕙 Працюємо щодня з ${h.from}:00 до ${h.to}:00. Зірки надходять від 5 хвилин до 1 години після оплати.\n\n` +
    `Питання: @${esc(support)}` + (site ? '' : ''),
  siteButton: '🌐 Відкрити магазин',
  adminHelp: 'Ти адмін. Нові замовлення з квитанціями приходять сюди.\n\n📊 Панель: усі замовлення, гроші, витрати й заявки.\n/orders — що ще не зроблено.',
  appButton: '📊 Відкрити панель',
  appMenu: 'Панель',
  lead: (l) =>
    `🤝 <b>Нова заявка на співпрацю</b>\nКанал: ${esc(l.channel)}\nКонтакт: ${esc(l.contact)}` +
    (l.subscribers ? `\nПідписників: ${esc(l.subscribers)}` : '') +
    (l.stars ? `\nЗірок на приз: ${esc(l.stars)}` : '') +
    (l.note ? `\n\n${esc(l.note)}` : ''),
  buttons: { paid: '✅ Оплата є', noPay: '❌ Оплати немає', done: '🎁 Видано' },
  check: (o) =>
    `💰 <b>Нове замовлення ${o.code}</b>${o.receipts > 1 ? ' (квитанція ще раз)' : ''}\n` +
    `${what(o)} → ${who(o)}\n` +
    `Сума: <b>${uah(o.price)}</b>\n\nПеревір оплату в банці й натисни кнопку.`,
  send: (o) => `🛒 <b>Надіслати ${o.code}</b>\n${what(o)} → <code>@${esc(o.recipient)}</code>\nОплачено ${uah(o.price)}. Після відправки натисни «Видано».`,
  done: (o) => `✅ <b>${o.code} виконано</b>: ${what(o)} → @${esc(o.recipient)}, ${uah(o.price)}`,
  rejected: (o) => `❌ ${o.code}: оплату не знайдено. На сайті покупець побачить, що треба перевірити переказ.`,
  todoNone: 'Усе виконано 👌',
  gone: 'Це замовлення вже оброблено.',
};
