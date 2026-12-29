// Children who need a seat: the client types the ages ("4, 7" or "8 months"), we bring the right seat for each
// (Andrii, 2026-12-28). Sent with the booking as child_seats; the server checks and cleans it again
// (supabase/child_seats.sql in the CRM repo) and the chauffeur sees "Forward-facing seat · 4 years old".
export type ChildSeat = { age: string; seat: 'infant' | 'forward' | 'high_back' | 'backless' };

const NAMES: Record<ChildSeat['seat'], string> = {
  infant: 'rear-facing infant seat',
  forward: 'forward-facing seat',
  high_back: 'high-back booster',
  backless: 'backless booster',
};
export const MAX_CHILDREN = 6;

/** "4" → "4 y", "8 months" / "8m" → "8 mo"; anything else → null. */
export function normAge(text: string): string | null {
  const t = text.trim().toLowerCase();
  let m = t.match(/^(\d{1,2})\s*(?:mo|mos|m|months?)\.?\s*(?:old)?$/);
  if (m) return `${parseInt(m[1], 10)} mo`;
  m = t.match(/^(\d{1,2})\s*(?:y|yo|yr|yrs|years?)?\.?\s*(?:old)?$/);
  if (m && parseInt(m[1], 10) <= 17) return `${parseInt(m[1], 10)} y`;
  return null;
}

/** California: rear-facing under 2, a seat or a booster under 8. */
export function seatForAge(age: string): ChildSeat['seat'] {
  const n = parseInt(age, 10);
  if (/ mo$/.test(age)) return n < 24 ? 'infant' : 'forward';
  return n < 2 ? 'infant' : n <= 4 ? 'forward' : n <= 7 ? 'high_back' : 'backless';
}

/** "4, 7 and 8 months" → three children. Parts that are not an age are left out. */
export function parseAges(text: string): ChildSeat[] {
  const out: ChildSeat[] = [];
  for (const part of text.split(/,|;|\/|&|\band\b|\+/i)) {
    const age = normAge(part);
    if (age) out.push({ age, seat: seatForAge(age) });
  }
  return out.slice(0, MAX_CHILDREN);
}

/** "forward-facing seat (4 y), high-back booster (7 y)" */
export function seatsSentence(seats: ChildSeat[]) {
  return seats.map((s) => `${NAMES[s.seat]} (${s.age})`).join(', ');
}
