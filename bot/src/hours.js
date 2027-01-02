/** Hour of the day (0–23) in the shop's time zone. */
export function hourIn(date, timeZone) {
  const h = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(date);
  return Number(h);
}

/** Working hours [from, to): 10–23 means 10:00 to 22:59. */
export function isOpen(date, { timeZone, from, to }) {
  const h = hourIn(date, timeZone);
  return from <= to ? h >= from && h < to : h >= from || h < to;
}

/** Midnight (ms) of the day `daysBack` days ago, in the shop's time zone. */
export function dayStart(date, timeZone, daysBack = 0) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date).map((p) => [p.type, p.value]),
  );
  const guess = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) - daysBack);
  // Offset of the zone at that moment, e.g. "GMT+2"
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(new Date(guess)).find((p) => p.type === 'timeZoneName').value;
  const m = /GMT([+-]\d+)?(?::(\d+))?/.exec(name);
  const offset = (Number(m?.[1] ?? 0) * 60 + Math.sign(Number(m?.[1] ?? 0)) * Number(m?.[2] ?? 0)) * 60_000;
  return guess - offset;
}
