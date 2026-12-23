// The ride on the lock screen and in the Dynamic Island (src/widgets/ride-activity.tsx). Called every time the
// rides arrive from the server: the activity shows the ride that is under way, or the confirmed ride that starts
// within three hours; it goes away when that ride is done or cancelled. iPhone only, and only in a build that has
// the widget extension (1.1.0 and later) — anywhere else it quietly does nothing.
//
// The app refreshes it while it is open and when a push about the ride wakes it (src/lib/background.ts). Between
// those moments the phone keeps the countdown running by itself; past `stale` it shows "tap to update" instead
// of a time that may no longer be true.
import { Platform } from 'react-native';
import { createLiveActivity } from 'expo-widgets';
import { RideActivity, type RideLiveProps } from '../widgets/ride-activity';
import { hasArrived, shortAddress, timeLabel, type Ride } from './api';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** The activity appears this long before the pickup of a confirmed ride. */
const AHEAD = 3 * HOUR;
/** …and stays this long after the pickup time when nothing has changed. */
const GRACE = 45 * MIN;

const at = (iso?: string | null) => (iso ? new Date(iso).getTime() : NaN);
const moving = (r: Ride) => r.status === 'on_the_way' || r.status === 'on_board';

/** The ride the lock screen should show now: the one under way, else the next confirmed one that starts soon. */
export function rideToShow(rides: Ride[], now = Date.now()): Ride | null {
  const live = rides
    // a ride left "on the way" since yesterday is not under way any more
    .filter((r) => moving(r) && !(at(r.ride_datetime) < now - 12 * HOUR))
    .sort((a, b) => (a.status === 'on_board' ? -1 : 1) - (b.status === 'on_board' ? -1 : 1) || at(a.ride_datetime) - at(b.ride_datetime));
  if (live[0]) return live[0];
  const soon = rides
    .filter((r) => r.status === 'confirmed' && at(r.ride_datetime) - now <= AHEAD && at(r.ride_datetime) + GRACE >= now)
    .sort((a, b) => at(a.ride_datetime) - at(b.ride_datetime));
  return soon[0] || null;
}

/** "Sergio · Black Suburban · 9ABC123"; "3 cars" for a booking with several; '' while nobody is assigned. */
function carLine(r: Ride) {
  const cars = (r.vehicles || []).filter((v) => v && (v.chauffeur || v.car));
  if (cars.length > 1) return `${cars.length} cars`;
  return [(r.chauffeur || '').trim(), r.car, r.plate].filter(Boolean).join(' · ');
}

/** What the lock screen says about this ride, and the moment after which it must not be trusted any more. */
export function rideLive(r: Ride, now = Date.now()): { props: RideLiveProps; stale: Date } {
  const car = carLine(r);
  const pickup = at(r.ride_datetime);
  const ahead = (iso?: string | null) => (iso && at(iso) > now - MIN ? new Date(iso).toISOString() : '');
  if (r.status === 'on_board') {
    const eta = r.eta && r.eta.to === 'dropoff' ? ahead(r.eta.at) : '';
    return {
      props: { step: 'ON BOARD', title: 'Enjoy the ride', place: r.dropoff ? `To ${shortAddress(r.dropoff)}` : '', car, timerAt: eta, note: eta ? 'to drop-off' : 'on board' },
      stale: new Date(eta ? at(eta) + 5 * MIN : now + 3 * HOUR),
    };
  }
  if (hasArrived(r)) {
    return {
      props: { step: 'ARRIVED', title: 'Your chauffeur has arrived', place: shortAddress(r.pickup), car, timerAt: '', note: 'at the pickup' },
      stale: new Date(now + 45 * MIN),
    };
  }
  if (r.status === 'on_the_way') {
    const eta = r.eta && r.eta.to === 'pickup' ? ahead(r.eta.at) : '';
    const first = (r.chauffeur || '').trim().split(/\s+/)[0];
    const several = car.endsWith(' cars');
    const timerAt = eta || ahead(r.ride_datetime);
    return {
      props: {
        step: 'ON THE WAY',
        title: several ? 'Your chauffeurs are on the way' : first ? `${first} is on the way` : 'Your chauffeur is on the way',
        place: shortAddress(r.pickup),
        car,
        timerAt,
        note: eta ? 'arrives' : timerAt ? 'to pickup' : 'on the way',
      },
      stale: new Date(eta ? at(eta) + 3 * MIN : Number.isFinite(pickup) && pickup > now ? pickup + 10 * MIN : now + 20 * MIN),
    };
  }
  const timerAt = ahead(r.ride_datetime);
  return {
    props: { step: 'CONFIRMED', title: `Pickup at ${timeLabel(r.ride_datetime)}`, place: shortAddress(r.pickup), car, timerAt, note: timerAt ? 'to pickup' : 'any minute' },
    stale: new Date(Number.isFinite(pickup) ? Math.max(pickup + 5 * MIN, now + MIN) : now + HOUR),
  };
}

const activity = createLiveActivity<RideLiveProps>('PerRide', RideActivity);

/** `canStart` is false when the app runs in the background: iOS lets it change an activity there, not begin one. */
export function syncLiveActivity(rides: Ride[], canStart = true) {
  if (Platform.OS !== 'ios') return;
  try {
    const ride = rideToShow(rides);
    const running = activity.getInstances();
    if (!ride) {
      for (const a of running) a.end('immediate').catch(() => {});
      return;
    }
    const { props, stale } = rideLive(ride);
    if (running.length === 0) {
      if (canStart) activity.start(props, `pacificeliterides://ride/${ride.id}`, stale);
      return;
    }
    running[0].update(props, stale).catch(() => {});
    for (const extra of running.slice(1)) extra.end('immediate').catch(() => {});
  } catch (e) {
    // an older build without the extension, or Live Activities switched off in Settings
    console.log('LIVE ACTIVITY:', e instanceof Error ? e.message : String(e));
  }
}

export function endLiveActivity() {
  if (Platform.OS !== 'ios') return;
  try {
    for (const a of activity.getInstances()) a.end('immediate').catch(() => {});
  } catch {
    // nothing running
  }
}

/** "pacificeliterides://ride/465" → 465 */
export const rideIdFromLink = (url?: string | null) => {
  const m = (url || '').match(/ride\/(\d+)/);
  return m ? Number(m[1]) : null;
};
