// All texts of the bot (Ukrainian, like the site).
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = (n) => Number(n).toLocaleString('uk-UA').replace(/\u00a0/g, ' ');
const months = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'місяць' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'місяці' : 'місяців');

export const what = (o) => (o.kind === 'stars' ? `${fmt(o.amount)}⭐` : `Telegram Premium на ${o.amount} ${months(o.amount)}`);
export const uah = (n) => `${fmt(n)} ₴`;

export function hoursLine(h) {
  return `🕙 Працюємо щодня з ${h.from}:00 до ${h.to}:00. Зірки надходять від 5 хвилин до 1 години після оплати.`;
}
export const closedNote = (h) => `🌙 Зараз неробочий час. Замовлення виконаємо після ${h.from}:00.`;

export const T = {
  home: (h) =>
    '⭐ <b>StarShop</b>: зірки та Telegram Premium дешевше, ніж у Telegram.\n\n' +
    'Оплата карткою на банку Monobank. Пароль і код входу ніколи не потрібні.\n\n' +
    hoursLine(h),
  buttons: {
    stars: '⭐ Зірки',
    premium: '💎 Premium',
    orders: '📦 Мої замовлення',
    support: '🆘 Підтримка',
    site: '🌐 Сайт',
    back: '← Назад',
    custom: '✏️ Своя кількість',
    self: (u) => `Собі (@${u})`,
    confirm: '✅ Підтвердити',
    editNick: '✏️ Змінити нік',
    cancel: '✖️ Скасувати',
    jar: '💳 Відкрити банку',
    paid: '✅ Я оплатив',
    adminPaid: '✅ Оплата є',
    adminNoPay: '❌ Оплати немає',
    adminDone: '🎁 Видано',
  },
  pickStars: 'Скільки зірок потрібно?',
  pickPremium: 'На скільки місяців Premium?',
  askCustom: (min) => `Напиши кількість зірок числом, від ${min}.`,
  badCustom: (min) => `Не вийде. Напиши число від ${min}, наприклад 1500.`,
  askRecipient: 'Кому надіслати? Напиши @username отримувача.',
  badRecipient: 'Нік має бути 4–32 символи: латиниця, цифри та _. Напиши ще раз, наприклад @ivan_k.',
  noUsernameSelf: 'У тебе немає @username. Додай його в налаштуваннях Telegram або вкажи нік отримувача.',
  confirm: (d) =>
    `<b>Перевір замовлення</b>\n\n${what(d)}\nОтримувач: <b>@${esc(d.recipient)}</b>\nДо сплати: <b>${uah(d.price)}</b>\n\n` +
    '⚠️ Перевір нік уважно: зірки, надіслані не тому, повернути неможливо.',
  notAvailable: 'Цей товар зараз недоступний. Обери інший.',
  tooMany: 'У тебе вже є 3 неоплачені замовлення. Оплати або скасуй їх у «Мої замовлення».',
  pay: (o, jarUrl, h) =>
    `🧾 <b>Замовлення ${o.code}</b>\n${what(o)} для @${esc(o.recipient)}\nДо сплати: <b>${uah(o.price)}</b>\n\n` +
    `1. Відкрий банку Monobank${jarUrl ? '' : ' (посилання надішле підтримка)'}.\n` +
    `2. Переказ рівно <b>${uah(o.price)}</b>, у коментарі напиши <code>${o.code}</code>.\n` +
    '3. Натисни «Я оплатив».\n\n' +
    hoursLine(h),
  claimed: (o, h, open) =>
    `Дякуємо! Перевіряємо оплату замовлення ${o.code}.\n\n` + (open ? hoursLine(h) : `${closedNote(h)}\n${hoursLine(h)}`),
  paidNotice: (o) => `✅ Оплату замовлення ${o.code} отримано.\n${what(o)} для @${esc(o.recipient)} надійде протягом 5 хвилин – 1 години.`,
  noPayNotice: (o, support) =>
    `Оплату замовлення ${o.code} поки не знайшли.\n\nПеревір, що переказ рівно <b>${uah(o.price)}</b> і в коментарі стоїть <code>${o.code}</code>, а потім натисни «Я оплатив» ще раз. ` +
    `Якщо все правильно, напиши в підтримку @${esc(support)}.`,
  doneNotice: (o) => `🎉 Готово! ${what(o)} надіслано на @${esc(o.recipient)}.\n\nДякуємо за покупку! Будемо раді бачити знову ⭐`,
  cancelled: (o) => `Замовлення ${o.code} скасовано.`,
  cantCancel: 'Це замовлення вже не можна скасувати. Якщо щось не так, напиши в підтримку.',
  myOrders: 'Твої останні замовлення:',
  noOrders: 'Замовлень поки немає.',
  status: { new: 'чекає оплати', claimed: 'перевіряємо оплату', paid: 'оплачено, надсилаємо', done: 'виконано ✅', cancelled: 'скасовано' },
  orderLine: (o) => `${o.code} · ${what(o)} → @${esc(o.recipient)} · ${uah(o.price)} · ${T.status[o.status] ?? o.status}`,
  gone: 'Це замовлення вже оброблено.',
  // Admin side
  adminNew: (o, buyer) =>
    `💰 <b>Перевір оплату ${o.code}</b>\n${what(o)} → @${esc(o.recipient)}\nСума: <b>${uah(o.price)}</b>, коментар <code>${o.code}</code>\nПокупець: ${buyer}`,
  adminPaid: (o, buyer) => `🛒 <b>Надіслати ${o.code}</b>\n${what(o)} → <code>@${esc(o.recipient)}</code>\nОплачено ${uah(o.price)} · ${buyer}`,
  adminDone: (o) => `✅ ${o.code} виконано: ${what(o)} → @${esc(o.recipient)}, ${uah(o.price)}`,
  adminNoPay: (o) => `❌ ${o.code}: покупцю написано, що оплату не знайдено.`,
  adminTodo: 'Що треба зробити:',
  adminNothing: 'Усе виконано 👌',
};
