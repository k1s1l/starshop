import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createApi } from './api.js';
import { createBot } from './bot.js';
import { loadCatalog, makePricing } from './catalog.js';
import { Store } from './store.js';

function need(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`Set ${name} in .env`);
    process.exit(1);
  }
  return v;
}

const admins = need('ADMIN_IDS').split(',').map((s) => Number(s.trim())).filter(Number.isSafeInteger);
const catalogDir = resolve(process.env.CATALOG_DIR || new URL('../..', import.meta.url).pathname);
const { SHOP, PRODUCTS } = loadCatalog(catalogDir);
const dataDir = process.env.DATA_DIR || './data';
mkdirSync(dataDir, { recursive: true });
const store = new Store(join(dataDir, 'shop.db'));
const hours = { timeZone: process.env.TIMEZONE || 'Europe/Kyiv', from: Number(process.env.WORK_FROM || 10), to: Number(process.env.WORK_TO || 23) };

const token = need('BOT_TOKEN');
const appUrl = process.env.APP_URL || (process.env.DOMAIN ? `https://${process.env.DOMAIN}/api/app` : '');
let appHtml = '';
try {
  appHtml = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
} catch {
  console.error('admin panel page not found');
}

const { bot, notifyOrder, notifyLead, changeStatus, setupAdminMenu } = createBot({
  token,
  appUrl,
  admins,
  siteUrl: process.env.SITE_URL || 'https://k1s1l.github.io/starshop/',
  support: (process.env.SUPPORT || SHOP.telegram || 'starshop_help').replace(/^@/, ''),
  store,
  hours,
});

const api = createApi({
  store,
  pricing: makePricing(PRODUCTS),
  notifyOrder,
  notifyLead,
  changeStatus,
  botToken: token,
  admins,
  dataDir,
  appHtml,
  hours,
  trustProxy: true,
  allowedOrigins: (process.env.ALLOWED_ORIGINS || 'https://k1s1l.github.io').split(',').map((s) => s.trim()).filter(Boolean),
});
const port = Number(process.env.PORT || 8081);
api.listen(port, () => console.log(`starshop api on :${port}`));

await bot.telegram.setMyCommands([{ command: 'orders', description: 'Що ще не зроблено' }], { scope: { type: 'all_private_chats' } }).catch(() => {});
bot.launch();
await setupAdminMenu();
console.log(`starshop bot started, admins: ${admins.length}`);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    bot.stop(signal);
    api.close();
    store.close();
  });
}
