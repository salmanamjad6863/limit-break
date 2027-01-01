import { notifications as copy, renderTemplate } from '@lb/content';
import { TRIAL_REMINDER_DAYS } from '@lb/engine';
import * as Notifications from 'expo-notifications';
import { Alert, Linking, Platform } from 'react-native';

const supported = Platform.OS !== 'web';
const REST_ID = 'rest-over';

Notifications.setNotificationHandler?.({
  // the rest alert is for a locked phone; with the app open the timer and haptic already say it
  handleNotification: async (n) => ({
    shouldShowBanner: n.request.identifier !== REST_ID,
    shouldShowList: n.request.identifier !== REST_ID,
    shouldPlaySound: n.request.identifier !== REST_ID,
    shouldSetBadge: false,
  }),
});

/** Asks the OS for permission. Call only after the in-app primer (PLAN.md §7 step 13). */
export async function requestNotificationPermission(): Promise<boolean> {
  if (!supported) return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const res = await Notifications.requestPermissionsAsync();
  return res.granted;
}

/** For settings: asks, and says what to do when reminders are blocked on the phone (they would never arrive). */
export async function ensureRemindersAllowed(): Promise<void> {
  if (!supported || (await requestNotificationPermission().catch(() => true))) return;
  Alert.alert('Notifications are off', 'Your settings are saved, but reminders can’t arrive until you allow notifications for LIMITBREAK in your phone’s settings.', [
    { text: 'Not now', style: 'cancel' },
    { text: 'Open settings', onPress: () => void Linking.openSettings() },
  ]);
}

const QUEST_ID = 'daily-quest';

/** Daily Quest drop at the user's chosen time, in the System voice. Replaces any previous one. */
export async function scheduleDailyQuestReminder(hhmm: string, hunterName: string): Promise<void> {
  if (!supported) return;
  const [hour, minute] = hhmm.split(':').map(Number) as [number, number];
  await Notifications.cancelScheduledNotificationAsync(QUEST_ID).catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: QUEST_ID,
    content: { title: 'LIMITBREAK', body: renderTemplate(copy.dailyQuest ?? '', { name: hunterName }) },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute },
  });
}

export async function cancelDailyQuestReminder(): Promise<void> {
  if (!supported) return;
  await Notifications.cancelScheduledNotificationAsync(QUEST_ID).catch(() => {});
}

/**
 * Workout reminders 30 min before the user's training time on each picked weekday (SYSTEMS.md §3.10).
 * Rest days get none. Re-run whenever the schedule changes; `time = null` clears them.
 */
export async function scheduleWorkoutReminders(slots: readonly { weekday: number; hour: number; minute: number }[], workoutName: string): Promise<void> {
  if (!supported) return;
  await Promise.all([0, 1, 2, 3, 4, 5, 6].map((d) => Notifications.cancelScheduledNotificationAsync(`workout-${d}`).catch(() => {})));
  if (!slots.length || !(await Notifications.getPermissionsAsync()).granted) return;
  for (const s of slots) {
    await Notifications.scheduleNotificationAsync({
      identifier: `workout-${s.weekday}`,
      content: { title: 'Training in 30 minutes', body: `${workoutName} is waiting. Warm-up is guided. Just press start.` },
      // expo weekdays are 1 = Sunday … 7 = Saturday
      trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: s.weekday + 1, hour: s.hour, minute: s.minute },
    });
  }
}

const TRIAL_ID = 'trial-ending';
/** One reminder before a free trial turns into a charge. False when it can't arrive (not allowed, or too late). */
export async function scheduleTrialReminder(endsAt: string, price: string): Promise<boolean> {
  if (!supported || !(await requestNotificationPermission().catch(() => false))) return false;
  const date = new Date(new Date(endsAt).getTime() - TRIAL_REMINDER_DAYS * 86_400_000);
  if (date.getTime() <= Date.now()) return false;
  await Notifications.cancelScheduledNotificationAsync(TRIAL_ID).catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: TRIAL_ID,
    content: { title: `Your free trial ends in ${TRIAL_REMINDER_DAYS} days`, body: `Unless you cancel, Awakened continues at ${price}.` },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
  });
  return true;
}

let restTurn = 0;
/** "Rest is over" when the phone is locked or another app is open. Never asks for permission; null clears it. */
export async function scheduleRestAlert(rest: { until: number; next: string } | null): Promise<void> {
  if (!supported) return;
  const turn = ++restTurn;
  await Notifications.cancelScheduledNotificationAsync(REST_ID).catch(() => {});
  if (!rest || rest.until - Date.now() < 3000) return;
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  if (!perm?.granted || turn !== restTurn) return; // skipped or changed meanwhile
  await Notifications.scheduleNotificationAsync({
    identifier: REST_ID,
    content: { title: 'Rest is over', body: `Up next: ${rest.next}`, sound: true },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(rest.until) },
  }).catch(() => {});
}
