import { Platform } from 'react-native';

import { get } from './api';
import type { Reminder } from './types';

/**
 * Rings reminders on this phone, even with the app closed. The server also lists them under
 * Notifications, so nothing is lost when the phone's notifications are off.
 */
const CHANNEL = 'reminders';
/** iPhones keep at most 64 waiting notifications per app. */
const MAX_SCHEDULED = 50;

/** Loaded only when needed: it doesn't exist on web. */
async function load() {
  if (Platform.OS === 'web') return null;
  try {
    return await import('expo-notifications');
  } catch {
    return null;
  }
}

/** Asks to show notifications, the first time a reminder is saved. Returns whether they are allowed. */
export async function allowReminders(): Promise<boolean> {
  const N = await load();
  if (!N) return false;
  // Android only asks once the app has a channel.
  if (Platform.OS === 'android') await N.setNotificationChannelAsync(CHANNEL, { name: 'Reminders', importance: N.AndroidImportance.HIGH });
  const current = await N.getPermissionsAsync();
  return current.granted || (current.canAskAgain && (await N.requestPermissionsAsync()).granted);
}

let running: Promise<void> = Promise.resolve();
let signedIn = 0;

/** Makes the phone's waiting notifications match the server's reminders. */
export function syncReminders() {
  const session = signedIn;
  // One at a time, so two syncs can't schedule the same reminder twice.
  running = running
    .then(async () => {
      const N = await load();
      if (!N || !(await N.getPermissionsAsync()).granted) return;
      const { upcoming } = await get<{ upcoming: Reminder[] }>('/reminders');
      if (session !== signedIn) return;
      await N.cancelAllScheduledNotificationsAsync();
      const next = upcoming.filter((r) => r.remindAt > Date.now()).sort((a, b) => a.remindAt - b.remindAt).slice(0, MAX_SCHEDULED);
      for (const r of next) {
        const when = new Date(r.eventAt).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
        await N.scheduleNotificationAsync({
          content: { title: `⏰ ${r.title}`, body: [when, r.location].filter(Boolean).join(' · '), data: { reminderId: r.id } },
          trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: new Date(r.remindAt), channelId: CHANNEL },
        });
      }
    })
    .catch(() => {}); // offline: the next start of the app tries again
}

/** On sign-out: the next person on this phone must not get these reminders. */
export function clearReminders() {
  signedIn++;
  running = running
    .then(async () => (await load())?.cancelAllScheduledNotificationsAsync())
    .catch(() => {});
}

/** Shows reminders while the app is open, and calls `onTap` when one is tapped. Returns a clean-up function. */
export function listenForReminderTaps(onTap: () => void): () => void {
  let stop = () => {};
  let cancelled = false;
  load().then(async (N) => {
    if (!N || cancelled) return;
    N.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
    const sub = N.addNotificationResponseReceivedListener(() => {
      N.clearLastNotificationResponse();
      onTap();
    });
    stop = () => sub.remove();
    // The tap that opened the app came before the listener.
    if (N.getLastNotificationResponse()) {
      N.clearLastNotificationResponse();
      onTap();
    }
  }).catch(() => {});
  return () => {
    cancelled = true;
    stop();
  };
}
