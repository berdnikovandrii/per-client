// The last account and rides this phone has seen, kept on the phone so the app opens with them at once and
// refreshes behind (2026-12-20). Removed at sign-out. Not used in a browser: a computer may be shared.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { Me, Ride } from './api';

type Saved = { me: Me; rides: Ride[]; at: number };
const ON = Platform.OS !== 'web';
const key = (userId: string) => `per:last:${userId}`;

export async function readSaved(userId: string): Promise<Saved | null> {
  if (!ON) return null;
  try {
    const raw = await AsyncStorage.getItem(key(userId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Saved;
    return v && v.me && v.me.id && Array.isArray(v.rides) ? v : null;
  } catch {
    return null;
  }
}

export function writeSaved(userId: string, me: Me, rides: Ride[]) {
  if (!ON || !me.id) return;
  AsyncStorage.setItem(key(userId), JSON.stringify({ me, rides, at: Date.now() })).catch(() => {});
}

export function forgetSaved(userId: string) {
  if (!ON) return;
  AsyncStorage.removeItem(key(userId)).catch(() => {});
}
