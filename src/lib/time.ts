// Every time in the app is San Diego time (Pacific), whatever zone the phone is in (2026-12-20).
// Why: a rider in Australia booked an LAX pickup for 9:15 PM; the wheel worked in her phone's zone, so the request
// reached dispatch as 4:16 AM with a night surcharge. Rides happen in California, so the clock the rider picks on
// and reads from is California's.
// How: the pickers and the labels work with a "wall" Date, whose own clock (getHours, getDate…) reads what a clock in
// San Diego reads. toWall() makes one from a real moment, fromWall() turns the picked one back into the real moment.
export const ZONE = 'America/Los_Angeles';

let fmt: Intl.DateTimeFormat | null = null;
try {
  fmt = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
} catch {
  fmt = null; // no time-zone data on this device: the app falls back to the phone's own clock
}

/** The San Diego clock at this moment as [year, month (1–12), day, hour, minute, second]; null without zone data. */
function clockAt(t: number): number[] | null {
  if (!fmt || !Number.isFinite(t)) return null;
  try {
    const n = (fmt.format(new Date(t)).match(/\d+/g) || []).map(Number); // "12/20/2026, 21:15:00"
    if (n.length < 6) return null;
    const [mo, d, y, h, mi, s] = n;
    return [y, mo, d, h === 24 ? 0 : h, mi, s];
  } catch {
    return null;
  }
}

/** Milliseconds San Diego is ahead of UTC at this moment (negative: it is behind). */
function offsetAt(t: number): number {
  const c = clockAt(t);
  if (!c) return -new Date(t).getTimezoneOffset() * 60_000;
  return Date.UTC(c[0], c[1] - 1, c[2], c[3], c[4], c[5]) - Math.floor(t / 1000) * 1000;
}

/** A Date whose own clock reads what the clock in San Diego reads at this moment. */
export function toWall(moment: Date | string | number): Date {
  const t = new Date(moment).getTime();
  const c = clockAt(t);
  return c ? new Date(c[0], c[1] - 1, c[2], c[3], c[4], c[5]) : new Date(t);
}

/** The real moment at which the clock in San Diego reads what this Date's own clock reads. */
export function fromWall(wall: Date): Date {
  const asUtc = Date.UTC(wall.getFullYear(), wall.getMonth(), wall.getDate(), wall.getHours(), wall.getMinutes(), wall.getSeconds());
  let t = asUtc - offsetAt(asUtc);
  t = asUtc - offsetAt(t); // the hour around a daylight-saving change
  return new Date(t);
}

/** The San Diego clock right now, as a wall Date. */
export const wallNow = () => toWall(Date.now());

/** The phone is in another time zone than San Diego right now. */
export function phoneIsElsewhere(now = Date.now()): boolean {
  if (!clockAt(now)) return false;
  return -new Date(now).getTimezoneOffset() * 60_000 !== offsetAt(now);
}
