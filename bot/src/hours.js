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
