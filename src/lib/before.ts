// "Before your ride" (2026-12-23): what is ready for this ride and what the rider can still do himself.
// Only what the ride itself says — nothing is promised here that the booking does not already hold.
import { isAirportText, type Ride } from './api';

export type BeforeItem = {
  key: 'confirmed' | 'flight' | 'card' | 'chauffeur';
  done: boolean;
  title: string;
  sub?: string;
  /** what a tap does, when the rider can do something about it */
  action?: 'flight' | 'card';
};

const brand = (b?: string | null) => {
  const s = (b || '').replace(/_/g, ' ').toLowerCase();
  return s ? s.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Card';
};

/** The list for a ride that is requested or confirmed; empty once the chauffeur is on the way, and after. */
export function beforeRide(r: Ride): BeforeItem[] {
  if (r.status !== 'requested' && r.status !== 'confirmed') return [];
  const items: BeforeItem[] = [];
  items.push(
    r.status === 'confirmed'
      ? { key: 'confirmed', done: true, title: 'Ride confirmed' }
      : { key: 'confirmed', done: false, title: 'Waiting for confirmation', sub: 'We confirm your ride and the final price shortly.' }
  );
  if (isAirportText(r.pickup)) {
    items.push(
      r.flight_number
        ? { key: 'flight', done: true, title: `Flight ${r.flight_number}`, sub: 'We track it, so your chauffeur is there when you land.' }
        : { key: 'flight', done: false, title: 'Send us your flight number', sub: 'We track the flight, so your chauffeur is there when you land.', action: 'flight' }
    );
  }
  if (r.card?.needed) {
    items.push({ key: 'card', done: false, title: 'Add a card to hold the booking', sub: 'Nothing is charged now.', action: 'card' });
  } else if (r.card?.saved) {
    items.push({ key: 'card', done: true, title: 'Card on file', sub: r.card.last4 ? `${brand(r.card.brand)} •••• ${r.card.last4}` : undefined });
  }
  const cars = (r.vehicles || []).filter((v) => v && v.chauffeur);
  const car = [r.car, r.plate].filter(Boolean).join(' · ');
  items.push(
    cars.length > 1
      ? { key: 'chauffeur', done: true, title: `${cars.length} chauffeurs assigned`, sub: cars.map((v) => v.chauffeur).join(', ') }
      : r.chauffeur
        ? { key: 'chauffeur', done: true, title: `Your chauffeur: ${r.chauffeur}`, sub: car || undefined }
        : { key: 'chauffeur', done: false, title: 'Chauffeur to be assigned', sub: 'The name, the car and the phone number appear on this screen.' }
  );
  return items;
}

/** The text message to dispatch with the flight number left to type. */
export const flightTextBody = (when: string) => `Flight number for my ride on ${when}: `;
