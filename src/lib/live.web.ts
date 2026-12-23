// Web stand-in for src/lib/live.ts: the Live Activity modules (expo-widgets, @expo/ui/swift-ui) are iPhone-only
// and crash at import time in a browser. Metro picks this file for the website, so nothing native loads.
import type { Ride } from './api';

export function syncLiveActivity(_rides: Ride[], _canStart = true) {
  // no lock screen on the web
}

export function endLiveActivity() {
  // nothing to end
}

export const rideIdFromLink = (url?: string | null) => {
  const m = (url || '').match(/ride\/(\d+)/);
  return m ? Number(m[1]) : null;
};
