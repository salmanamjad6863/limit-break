import type { IdentityInput, MeResponse, NotificationSettingsInput } from '@lb/contracts';
import { reminderSlots } from '@lb/engine';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { progressionKeys, useLocalHunter } from '@/features/progression';
import { useSession } from '@/features/session';
import { track } from '@/lib/analytics';
import { api, unwrap } from '@/lib/api';
import { ONLINE_ONLY } from '@/lib/query';
import { cancelDailyQuestReminder, ensureRemindersAllowed, scheduleDailyQuestReminder, scheduleWorkoutReminders } from '@/lib/notifications';
import { setWorkoutRemindersOn } from './reminders';

export { setWorkoutRemindersOn, workoutRemindersOn } from './reminders';

function applyMe(qc: ReturnType<typeof useQueryClient>, me: MeResponse) {
  qc.setQueryData(progressionKeys.me(), me);
  const local = useLocalHunter.getState().me;
  if (local) useLocalHunter.getState().setMe({ ...local, ...me, state: me.state ?? local.state, profile: me.profile ?? local.profile });
}

export function useUpdateIdentity() {
  const status = useSession((s) => s.status);
  const qc = useQueryClient();
  return useMutation({
    ...ONLINE_ONLY,
    mutationFn: async (input: IdentityInput) => {
      if (status === 'signedIn') {
        const me = await unwrap<MeResponse>(await api.me.identity.$put({ json: input }));
        applyMe(qc, me);
        return me;
      }
      const me = useLocalHunter.getState().me;
      if (!me) throw new Error('No hunter yet.');
      const next = { ...me, hunterName: input.hunterName, heroId: input.heroId };
      useLocalHunter.getState().setMe(next);
      return next;
    },
    onSuccess: async (me) => {
      track({ event: 'settings_changed', area: 'identity' });
      if (me.notificationsOptIn && me.questTime && me.hunterName) {
        await scheduleDailyQuestReminder(me.questTime, me.hunterName).catch(() => {});
      }
    },
  });
}

type NotificationsVars = NotificationSettingsInput & { workoutReminders: boolean; weekdays: number[]; workoutTime: string | null; workoutName: string };

/** Device reminders follow the new settings; never fails the save (best effort, like before). */
async function rescheduleReminders(input: NotificationsVars, name: string) {
  const slots = input.workoutReminders && input.workoutTime ? reminderSlots(input.weekdays, input.workoutTime) : [];
  // the phone refuses to schedule anything before permission is given
  if (input.notificationsOptIn || slots.length) await ensureRemindersAllowed();
  if (input.notificationsOptIn) await scheduleDailyQuestReminder(input.questTime, name).catch(() => {});
  else await cancelDailyQuestReminder().catch(() => {});
  await scheduleWorkoutReminders(slots, input.workoutName).catch(() => {});
}

export function useUpdateNotifications() {
  const status = useSession((s) => s.status);
  const qc = useQueryClient();
  return useMutation({
    ...ONLINE_ONLY,
    mutationFn: async (input: NotificationsVars) => {
      if (status === 'signedIn') {
        const me = await unwrap<MeResponse>(await api.me.notifications.$put({ json: { notificationsOptIn: input.notificationsOptIn, questTime: input.questTime } }));
        applyMe(qc, me);
      } else {
        const me = useLocalHunter.getState().me;
        if (me) useLocalHunter.getState().setMe({ ...me, notificationsOptIn: input.notificationsOptIn, questTime: input.questTime });
      }
      setWorkoutRemindersOn(input.workoutReminders);
      const name = (status === 'signedIn' ? (qc.getQueryData<MeResponse>(progressionKeys.me())?.hunterName) : useLocalHunter.getState().me?.hunterName) ?? 'Hunter';
      // scheduling is device-local and already swallows its errors: don't hold the save (or the UI) on it
      void rescheduleReminders(input, name);
      track({ event: 'settings_changed', area: 'notifications' });
    },
    // the toggles / time show the new values on tap; a failed save puts the cached `me` back
    onMutate: async (input: NotificationsVars) => {
      if (status !== 'signedIn') return undefined;
      await qc.cancelQueries({ queryKey: progressionKeys.me() });
      const prev = qc.getQueryData<MeResponse>(progressionKeys.me());
      if (prev) qc.setQueryData<MeResponse>(progressionKeys.me(), { ...prev, notificationsOptIn: input.notificationsOptIn, questTime: input.questTime });
      return () => qc.setQueryData(progressionKeys.me(), prev);
    },
    onError: (_e, _v, undo) => undo?.(),
    onSettled: () => {
      if (status === 'signedIn') void qc.invalidateQueries({ queryKey: progressionKeys.me() });
    },
  });
}
