// Everything the client app reads or changes goes through the client_* database functions and the
// client-login edge function (supabase/client_app.sql and supabase/functions/client-login in the CRM repo).
// A rider has no direct table access.
import { supabase } from './supabase';
import { toWall, wallNow } from './time';
import type { FlightStatus } from './flight';

export const PHONE = '(619) 394-5340';
export const PHONE_TEL = '+16193945340';
export const SITE = 'https://pacificeliterides.com';

const FUNCTIONS_URL = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1`;
const ANON = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

export const REVIEW_URL = 'https://search.google.com/local/writereview?placeid=ChIJE0qtZLk4QSARFMPubxQjFBs';
export const CARD_FEE = 0.035;

export type Place = { label: string; address: string };
export type Me = {
  id: number;
  email: string;
  name: string | null;
  phone: string | null;
  places: Place[];
  /** the rider's own invite code, and how many friends used it */
  ref_code: string | null;
  referrals: number;
  /** the sentence under "Invite a friend"; null = the block is hidden (set in the CRM database) */
  referral_offer: string | null;
  demo: boolean;
};

export type RideStatus = 'requested' | 'confirmed' | 'on_the_way' | 'on_board' | 'completed' | 'cancelled';

/** One car of a booking that has several. */
export type RideVehicle = { chauffeur: string | null; chauffeur_phone: string | null; car: string | null; plate: string | null; stage: string | null };

export type Ride = {
  id: number;
  status: RideStatus;
  ride_datetime: string | null;
  return_datetime: string | null;
  trip_type: string | null;
  hours: number | null;
  pickup: string | null;
  dropoff: string | null;
  stops: string[];
  vehicle: string | null;
  passengers: string | null;
  /** who rides, when the booking is for someone else */
  passenger: string | null;
  flight_number: string | null;
  flight: FlightStatus | null;
  flight_line: string | null;
  price: number | null;
  /** false while the ride is only requested: the number is an estimate until dispatch confirms */
  price_final: boolean;
  paid: boolean;
  paid_at: string | null;
  payment_method: string | null;
  tip: number | null;
  deposit_paid: number | null;
  pay_url: string | null;
  pay_kind: 'deposit' | 'invoice' | null;
  /** no invoice yet, but the rider may open one himself (ride confirmed, price set) */
  can_pay: boolean;
  /** "Secure your ride": a card on file for the no-show / late-cancellation policy. Null when the ride does not
   *  take one (not confirmed yet, a partner's ride, the demo account). Nothing is charged when the card is added. */
  card?: { saved: boolean; brand: string | null; last4: string | null; needed: boolean; url: string; free_hours: number } | null;
  rating: number | null;
  chauffeur: string | null;
  chauffeur_phone: string | null;
  car: string | null;
  plate: string | null;
  /** how many cars are on this booking, and (only when more than one) each car with its chauffeur */
  vehicle_count?: number | null;
  vehicles?: RideVehicle[] | null;
  stage: string | null;
  stage_at: string | null;
  /** the chauffeur has reached the pickup and the rider is not on board yet (2026-11-29) */
  arrived_at?: string | null;
  /** where the car is — only while the chauffeur is on the way or the rider is on board */
  location: { lat: number; lng: number; heading: number | null; at: string } | null;
  /** when the car gets there, with live traffic: to the pickup while on the way, to the drop-off once on board */
  eta?: { at: string; to: 'pickup' | 'dropoff' } | null;
  /** What the rider ticked when booking: child seat, meet & greet… */
  extras?: string[] | null;
  booked_in_app: boolean;
  created_at: string;
};

export type Booking = {
  name: string;
  phone: string;
  pickup: string;
  dropoff: string;
  stops: string[];
  when: string;
  return_when: string | null;
  trip_type: 'One way' | 'Round trip' | 'Hourly';
  hours: number | null;
  vehicle: string;
  passengers: number;
  flight_number: string;
  note: string;
  estimate: number | null;
  passenger_name?: string;
  passenger_phone?: string;
  extras?: string[];
  /** one entry per child who needs a seat: the age ("4 y", "8 mo") and the seat we bring */
  child_seats?: { age: string; seat: string }[];
  /** a friend's invite code (first booking only) */
  ref?: string;
};

async function login(body: Record<string, unknown>, token?: string) {
  const res = await fetch(`${FUNCTIONS_URL}/client-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${token || ANON}` },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; access_token?: string; refresh_token?: string; ok?: boolean };
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

/** Step 1: email the 6-digit code. */
export async function sendCode(email: string) {
  await login({ action: 'start', email });
}

/** Step 2: the code → a session (the auth listener in App.tsx takes over). */
export async function verifyCode(email: string, code: string) {
  const data = await login({ action: 'verify', email, code });
  if (!data.access_token || !data.refresh_token) throw new Error('Could not sign in. Please try again.');
  const { error } = await supabase.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
  if (error) throw new Error(error.message);
}

export async function deleteAccount() {
  const { data } = await supabase.auth.getSession();
  await login({ action: 'delete' }, data.session?.access_token);
  await supabase.auth.signOut();
}

export async function me(): Promise<Me | null> {
  const { data, error } = await supabase.rpc('client_profile');
  if (error) throw new Error(error.message);
  if (!data) return null;
  const m = data as Me;
  return { ...m, places: Array.isArray(m.places) ? m.places : [], referrals: Number(m.referrals) || 0 };
}

export async function savePlaces(places: Place[]) {
  const { error } = await supabase.rpc('client_save_places', { p: places });
  if (error) throw new Error(error.message);
}

/** The card payment page for this ride: the open Square invoice, or a new one made on the spot. */
export async function payUrl(rideId: number): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`${FUNCTIONS_URL}/client-pay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${data.session?.access_token || ANON}` },
    body: JSON.stringify({ rideId }),
  });
  const out = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !out.url) throw new Error(out.error || 'Could not open the card payment. Please try again.');
  return out.url;
}

/** Our receipt by email, with a PDF copy: goes to the address of the account. Returns that address. */
export async function emailReceipt(rideId: number): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`${FUNCTIONS_URL}/receipt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${data.session?.access_token || ANON}` },
    body: JSON.stringify({ rideId }),
  });
  const out = (await res.json().catch(() => ({}))) as { ok?: boolean; to?: string; error?: string };
  if (!res.ok || !out.ok) throw new Error(out.error || 'Could not send the receipt. Please try again.');
  return out.to || '';
}

export async function rate(rideId: number, stars: number, comment: string) {
  const { error } = await supabase.rpc('client_rate', { p_lead_id: rideId, p_stars: stars, p_comment: comment || null });
  if (error) throw new Error(error.message);
}

export async function saveProfile(name: string, phone: string) {
  const { error } = await supabase.rpc('client_save_profile', { p_name: name, p_phone: phone });
  if (error) throw new Error(error.message);
}

export async function rides(): Promise<Ride[]> {
  const { data, error } = await supabase.rpc('client_rides_v2');
  if (error) throw new Error(error.message);
  return ((Array.isArray(data) ? data : []) as Ride[]).map((r) => ({
    ...r,
    price: r.price == null ? null : Number(r.price),
    hours: r.hours == null ? null : Number(r.hours),
    tip: r.tip == null ? null : Number(r.tip),
    deposit_paid: r.deposit_paid == null ? null : Number(r.deposit_paid),
    stops: Array.isArray(r.stops) ? r.stops.filter((s) => typeof s === 'string' && s.trim()) : [],
  }));
}

export async function book(b: Booking): Promise<number> {
  const { data, error } = await supabase.rpc('client_book', { p: b });
  if (error) throw new Error(error.message);
  return Number(data);
}

export async function cancelRequest(rideId: number) {
  const { error } = await supabase.rpc('client_cancel', { p_lead_id: rideId });
  if (error) throw new Error(error.message);
}

export async function registerPush(token: string) {
  const { error } = await supabase.rpc('client_register_push', { p_token: token });
  if (error) throw new Error(error.message);
}

// ─── formatting ─────────────────────────────────────────────────────────────────────────
/** "updated just now" / "updated 40 s ago" / "updated 6 min ago" for the car's position */
export function agoLabel(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return '';
  const sec = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (Number.isNaN(sec)) return '';
  if (sec < 20) return 'updated just now';
  if (sec < 90) return `updated ${Math.round(sec / 10) * 10} s ago`;
  return `updated ${Math.round(sec / 60)} min ago`;
}

export const money = (n: number | null | undefined) => (n == null ? '' : `$${Math.round(n).toLocaleString('en-US')}`);

/** "(SAN) San Diego International Airport, 3225 N Harbor Dr…" → "SAN Airport"; otherwise the first two parts. */
export function shortAddress(address?: string | null) {
  if (!address) return '';
  const text = address.trim();
  const code = text.match(/\(([A-Z]{3})\)/);
  if (code) return `${code[1]} Airport`;
  if (/\blax\b|los angeles international/i.test(text)) return 'LAX Airport';
  if (/san diego international|san diego airport/i.test(text)) return 'SAN Airport';
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  return parts.slice(0, 2).join(', ');
}

/** "Today" / "Tomorrow" / "Fri, Dec 25" for a wall Date (a Date that reads the San Diego clock, src/lib/time.ts). */
export function wallDayLabel(d: Date, now = wallNow()) {
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** The day of a ride, in San Diego time whatever zone the phone is in. */
export function dayLabel(iso: string | null, now: Date | number = Date.now()) {
  if (!iso) return 'No date yet';
  return wallDayLabel(toWall(iso), toWall(now));
}

/** "9:15 PM", San Diego time. */
export const timeLabel = (iso: string | null) =>
  iso ? toWall(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';

export const whenLabel = (iso: string | null) => (iso ? `${dayLabel(iso)} · ${timeLabel(iso)}` : 'No date yet');

export const STATUS: Record<RideStatus, { label: string; color: string; soft: string; note: string }> = {
  requested: { label: 'Requested', color: '#E2C98A', soft: 'rgba(200,168,95,0.16)', note: 'We are checking the schedule and will confirm shortly.' },
  confirmed: { label: 'Confirmed', color: '#8FE0B0', soft: 'rgba(111,207,151,0.14)', note: 'Your ride is booked. We will remind you the day before.' },
  on_the_way: { label: 'Chauffeur on the way', color: '#9CC3FF', soft: 'rgba(120,170,255,0.16)', note: 'Your chauffeur is heading to the pickup.' },
  on_board: { label: 'On board', color: '#9CC3FF', soft: 'rgba(120,170,255,0.16)', note: 'Enjoy the ride.' },
  completed: { label: 'Completed', color: '#D8D4CB', soft: 'rgba(255,255,255,0.08)', note: 'Thank you for riding with us.' },
  cancelled: { label: 'Cancelled', color: '#FF9A8F', soft: 'rgba(255,120,105,0.13)', note: 'This ride is not booked.' },
};

/** The chauffeur is at the pickup, waiting. */
export const hasArrived = (r: Ride) => r.status === 'on_the_way' && !!r.arrived_at;

/** What the rider reads about the ride right now: the status, or "arrived" once the car is at the pickup. */
export function statusOf(r: Ride) {
  if (!hasArrived(r)) return STATUS[r.status];
  return {
    label: 'Chauffeur has arrived',
    color: '#8FE0B0',
    soft: 'rgba(111,207,151,0.14)',
    note: isAirportText(r.pickup) ? 'Your chauffeur is at the airport and will meet you at the pickup area.' : 'Your chauffeur is waiting at the pickup.',
  };
}

export const isUpcoming = (r: Ride, now = Date.now()) =>
  r.status !== 'cancelled' && r.status !== 'completed' && (!r.ride_datetime || new Date(r.ride_datetime).getTime() > now - 3 * 3_600_000);

/** Google's encoded polyline → points for the map. */
export function decodeLine(line: string): { latitude: number; longitude: number }[] {
  const out: { latitude: number; longitude: number }[] = [];
  let i = 0, lat = 0, lng = 0;
  const next = () => {
    let shift = 0, value = 0, b = 0;
    do {
      b = line.charCodeAt(i++) - 63;
      value |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && i < line.length + 1);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (i < line.length) {
    lat += next();
    lng += next();
    out.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
  }
  return out;
}

/** The line of the ride's route for the map (the route-line function in the CRM repo). [] when there is none:
 *  no drop-off, a guest, no connection. */
export async function routeLine(rideId: number): Promise<{ latitude: number; longitude: number }[]> {
  const { data, error } = await supabase.functions.invoke('route-line', { body: { rideId } });
  if (error || !data || typeof data.line !== 'string' || !data.line) return [];
  return decodeLine(data.line);
}

export const isAirportText = (t?: string | null) => /airport|\(san\)|\(lax\)|\bcbx\b/i.test(t || '');

/** Ride details as plain text — for the share sheet and the calendar note. */
export function rideText(r: Ride) {
  return [
    `Pacific Elite Rides · ${whenLabel(r.ride_datetime)}`,
    `Pickup: ${r.pickup || ''}`,
    ...r.stops.map((s, i) => `Stop ${i + 1}: ${s}`),
    r.dropoff ? `Drop-off: ${r.dropoff}` : null,
    r.flight_number ? `Flight: ${r.flight_number}` : null,
    r.chauffeur ? `Chauffeur: ${r.chauffeur}${[r.car, r.plate].filter(Boolean).length ? ` · ${[r.car, r.plate].filter(Boolean).join(' · ')}` : ''}` : null,
    `Questions: ${PHONE}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** When a ride card may say that money is due (Andrii, 2026-11-22): a deposit that holds the booking — at once;
 *  the ride itself — only once it is finished. A ride that is still ahead never says "Payment due", even when an
 *  invoice is already open (the rider may simply have looked at the payment page). */
export function paymentDue(r: Ride): 'deposit' | 'ride' | null {
  if (r.paid || r.status === 'cancelled') return null;
  if (r.pay_url && r.pay_kind === 'deposit') return 'deposit';
  if (r.status === 'completed' && (r.pay_url || r.can_pay)) return 'ride';
  return null;
}

/** A paid ride as a receipt: lines and the total (card fee only when it was paid by card). */
export function receipt(r: Ride) {
  const fare = r.price ?? 0;
  const byCard = /square|card/i.test(r.payment_method || '');
  const fee = byCard ? Math.round(fare * CARD_FEE * 100) / 100 : 0;
  const tip = r.tip ?? 0;
  const lines: { label: string; amount: number }[] = [{ label: r.trip_type === 'Hourly' && r.hours ? `Chauffeur service · ${r.hours} h` : 'Ride', amount: fare }];
  if (fee) lines.push({ label: 'Card processing fee (3.5%)', amount: fee });
  if (tip) lines.push({ label: 'Gratuity', amount: tip });
  return { lines, total: Math.round((fare + fee + tip) * 100) / 100, byCard };
}

export const money2 = (n: number) => `$${Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function receiptText(r: Ride) {
  const rc = receipt(r);
  return [
    'Pacific Elite Rides LLC · TCP 35857B',
    `Receipt for ride #${r.id}`,
    whenLabel(r.ride_datetime),
    `${shortAddress(r.pickup)}${r.dropoff ? ` → ${shortAddress(r.dropoff)}` : ''}`,
    '',
    ...rc.lines.map((l) => `${l.label}: ${money2(l.amount)}`),
    `Total paid: ${money2(rc.total)}`,
    r.paid_at ? `Paid ${new Date(r.paid_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}${r.payment_method ? ` · ${r.payment_method}` : ''}` : null,
    '',
    `${PHONE} · pacificeliterides.com`,
  ]
    .filter((x) => x != null)
    .join('\n');
}
