// Cost of an order in kopiykas, from the settings the admin keeps in the panel.
export const DEFAULT_COSTS = {
  starCost: 0.74, // ₴ per star via Walt (USDT 47.5)
  premiumCost: { 3: 570, 6: 760, 12: 1380 }, // ₴ per plan
};

export function costs(store) {
  return { ...DEFAULT_COSTS, ...store.getSetting('costs', {}) };
}

export function costOf(o, c) {
  if (o.kind === 'stars') return Math.round(o.amount * c.starCost * 100);
  const p = c.premiumCost?.[o.amount];
  return p ? Math.round(p * 100) : null;
}
