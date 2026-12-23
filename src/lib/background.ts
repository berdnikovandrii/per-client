// A push about a ride refreshes the lock screen even when the app is not open (2026-12-23). iOS wakes the app for a
// few seconds when a push carries "content-available"; this task then reads the rides and updates the Live Activity
// (src/lib/live.ts). It can change an activity that is already there, never start one: iOS allows that only while
// the app is on the screen. Imported once from index.ts, because the task must exist before the app's first screen.
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { rides as loadRides } from './api';
import { syncLiveActivity } from './live';
import { supabase } from './supabase';

const TASK = 'per-ride-push';

if (Platform.OS === 'ios') {
  try {
    TaskManager.defineTask(TASK, async () => {
      try {
        // on the screen the app refreshes itself (App.tsx); this is for the background only
        if (AppState.currentState === 'active') return Notifications.BackgroundNotificationTaskResult.NoData;
        const { data } = await supabase.auth.getSession();
        if (!data.session) return Notifications.BackgroundNotificationTaskResult.NoData;
        syncLiveActivity(await loadRides(), false);
        return Notifications.BackgroundNotificationTaskResult.NewData;
      } catch (e) {
        console.log('BACKGROUND PUSH:', e instanceof Error ? e.message : String(e));
        return Notifications.BackgroundNotificationTaskResult.Failed;
      }
    });
    Notifications.registerTaskAsync(TASK).catch((e) => console.log('BACKGROUND PUSH:', e instanceof Error ? e.message : String(e)));
  } catch (e) {
    // a build without the task manager (1.0.x): the lock screen simply updates when the app is opened
    console.log('BACKGROUND PUSH:', e instanceof Error ? e.message : String(e));
  }
}
