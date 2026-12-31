// What the rider sees as the price before sending the request. Same rate card as the website and the CRM
// (src/lib/pricing.ts is a copy of the CRM file — keep them in sync). The app knows no drive time, so a ride
// that is not SAN / LAX / hourly gets no number here: dispatch sends a custom quote.
import { OLD_PRICE_UNTIL, suggestTripPrice, SWITCH_2027 } from './pricing';

export type VehicleKey = 'SUV' | 'Sprinter';
export const VEHICLES: { key: VehicleKey; name: string; seats: number; line: string; crm: string }[] = [
  { key: 'SUV', name: 'Luxury SUV', seats: 6, line: 'Escalade or Suburban · up to 6', crm: 'SUV' },
  { key: 'Sprinter', name: 'Sprinter Party Bus', seats: 14, line: 'Hourly · up to 14 · 4 h minimum', crm: 'Sprinter Party Bus' },
];

export type Estimate = { amount: number | null; title: string; basis: string };

/** Which zone prices this rider sees: the 2027 ones from January 1 — except a rider who already has a price from us
 *  (a ride requested before 2027 with a price on it), who keeps the 2026 ones until March 1 (Andrii, 2026-12-08).
 *  The quote email and the voice assistant decide the same way. */
export function card2027(rides: { price: number | null; created_at: string }[], now = Date.now()): boolean {
  if (now < SWITCH_2027) return false;
  if (now >= OLD_PRICE_UNTIL) return true;
  return !rides.some((r) => r.price != null && new Date(r.created_at).getTime() < SWITCH_2027);
}

/** An airport (or the CBX bridge to the Tijuana airport) anywhere in the address. */
export const isAirportPlace = (t: string) => /airport|\(san\)|\(lax\)|\bcbx\b/i.test(t || '');

const SPRINTER = { first: 180, after: 160, firstHours: 5, min: 4 };

/** Groups (Andrii, 2026-12-08): up to 6 ride in one SUV; exactly 7 in one large SUV with 7 seats at the same price;
 *  8 and more in several SUVs, 6 in each. The website form, the CRM auto-quote and the voice assistant count the same way. */
export const suvsFor = (passengers: number) => (passengers <= 7 ? 1 : Math.ceil(passengers / 6));
/** From this many passengers dispatch puts the vehicles together by hand: no price is shown. */
export const BY_HAND_FROM = 15;

export function estimate(o: {
  pickup: string;
  dropoff: string;
  stops: string[];
  tripType: 'One way' | 'Round trip' | 'Hourly';
  hours: number | null;
  vehicle: VehicleKey;
  passengers: number;
  /** the 2027 zone prices (card2027) */
  y27?: boolean;
}): Estimate | null {
  const custom = (basis: string): Estimate => ({ amount: null, title: 'Custom quote', basis });

  if (o.passengers >= BY_HAND_FROM) return custom('For 15 or more passengers we put together the right vehicles and confirm the price.');
  if (o.vehicle === 'Sprinter') {
    if (o.tripType !== 'Hourly') return custom('The Sprinter is booked by the hour. We will send you the price for this trip.');
    const h = Math.max(SPRINTER.min, o.hours || SPRINTER.min);
    const amount = Math.min(h, SPRINTER.firstHours) * SPRINTER.first + Math.max(0, h - SPRINTER.firstHours) * SPRINTER.after;
    return {
      amount,
      title: 'Estimated price',
      basis: h > SPRINTER.firstHours ? `${SPRINTER.firstHours} h × $${SPRINTER.first} + ${h - SPRINTER.firstHours} h × $${SPRINTER.after}` : `${h} h × $${SPRINTER.first}/h`,
    };
  }
  // the Sprinter Party Bus does not do airport rides (Andrii, 2026-11-22): a group to an airport rides in several SUVs
  const cars = suvsFor(o.passengers);
  if (!o.pickup.trim() || (o.tripType !== 'Hourly' && !o.dropoff.trim())) return null;

  const s = suggestTripPrice({
    pickup: o.pickup,
    dropoff: o.tripType === 'Hourly' ? o.dropoff || o.pickup : o.dropoff,
    vehicle: 'Suburban',
    routeMinutes: null,
    stops: o.stops.filter((x) => x.trim()),
    tripType: o.tripType,
    hours: o.hours,
    y27: o.y27,
  });
  if (!s) return custom('This route is priced individually. We reply with the exact price, usually within 15 minutes.');
  return {
    amount: s.amount * cars,
    title: s.roundTrip && o.tripType !== 'Round trip' ? 'Event package (round trip)' : 'Estimated flat rate',
    basis: cars > 1 ? `${cars} SUVs × $${s.amount} · ${s.basis}` : o.passengers === 7 ? `${s.basis} · one large SUV with 7 seats` : s.basis,
  };
}

// Never "gratuity not included" (Andrii's rule): only "optional", or nothing.
export const INCLUDED = 'Fuel and tolls included · gratuity optional · card payments +3.5%';
