// Prices come from the site's own files (config.js, products.js), so they are edited in one place.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

export function loadCatalog(dir) {
  const code = ['config.js', 'products.js'].map((f) => readFileSync(join(dir, f), 'utf8')).join('\n') + '\n;({ SHOP, PRODUCTS })';
  return vm.runInNewContext(code, {}, { timeout: 1000 });
}

const MAX_STARS = 1_000_000;

export function makePricing(PRODUCTS) {
  const S = PRODUCTS.stars;
  const shown = (list) => list.filter((x) => !x.hidden);
  const packs = shown(S.packages);
  const premium = shown(PRODUCTS.premium);

  /** Same formula as the site: a package price, or the tier rate rounded up to roundTo. */
  function starsPrice(stars) {
    if (!Number.isSafeInteger(stars) || stars <= 0) return null;
    const pack = packs.find((p) => p.stars === stars);
    if (pack) return pack.inStock && pack.price ? pack.price : null;
    if (!S.customInStock || stars < S.minStars || stars > MAX_STARS) return null;
    const tier = S.customRates.filter((t) => stars >= t.from).pop();
    if (!tier) return null;
    return Math.ceil((stars * Math.round(tier.rate * 1000)) / (S.roundTo * 1000)) * S.roundTo;
  }

  function premiumPrice(months) {
    const p = premium.find((x) => x.months === months);
    return p && p.inStock && p.price ? p.price : null;
  }

  return {
    starsPrice,
    premiumPrice,
    price: (kind, amount) => (kind === 'stars' ? starsPrice(amount) : premiumPrice(amount)),
    packages: () => packs.filter((p) => p.inStock && p.price),
    premiumPlans: () => premium.filter((p) => p.inStock && p.price),
    customAllowed: () => Boolean(S.customInStock),
    minStars: S.minStars,
  };
}

export function cleanUsername(raw) {
  return String(raw || '')
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?(t|telegram)\.me\//i, '')
    .replace(/^@+/, '')
    .replace(/[/?#\s].*$/, '');
}
export const isUsername = (name) => /^[A-Za-z0-9_]{4,32}$/.test(name);

/** Site link payload: st-1000-ivan_k (stars) or pr-6-ivan_k (Premium); the username is optional. */
export function parsePayload(payload) {
  const m = /^(st|pr)-(\d{1,7})(?:-([A-Za-z0-9_]{4,32}))?$/.exec(String(payload || ''));
  if (!m) return null;
  return { kind: m[1] === 'st' ? 'stars' : 'premium', amount: Number(m[2]), recipient: m[3] ?? null };
}
