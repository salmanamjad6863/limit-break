import { isQuestComplete, type BossResponse, type QuestDto, type QuestProgressResponse, type Reward, type TodayQuestsResponse } from '@lb/contracts';
import { refreshAchievements } from '@/features/achievements/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useCelebrations } from '@/features/celebrations';
import { useMe, useProgress } from '@/features/progression';
import { useSession } from '@/features/session';
import { useTraining } from '@/features/training/store';
import { useTrainingProfile } from '@/features/training/profile';
import { api, unwrap } from '@/lib/api';
import { syncQuestNotifications } from '@/lib/questNotifications';
import { localBoss } from './boss';
import { grantLocalXp, localChooseSides, localProgress, localSetSick, localToday } from './local';
import { useQuestLocal } from './localStore';
import { track } from '@/lib/analytics';

export const questKeys = { today: ['quests', 'today'] as const, boss: ['quests', 'boss'] as const };

/** Today's quests + streak. Server when signed in; on-device engine in demo mode. */
export function useQuests(): { data: TodayQuestsResponse | undefined; isLoading: boolean } {
  const status = useSession((s) => s.status);
  const { data: me } = useMe();
  const profile = useTrainingProfile();
  const streakState = useQuestLocal((s) => s.streak);
  const todayState = useQuestLocal((s) => s.today);
  const days = useQuestLocal((s) => s.days);
  const firstDay = useQuestLocal((s) => s.firstDay);
  const tests = useProgress((s) => s.tests);
  const [tick, setTick] = useState(0);

  const remote = useQuery({
    queryKey: questKeys.today,
    enabled: status === 'signedIn',
    queryFn: async () => unwrap<TodayQuestsResponse>(await api.quests.today.$get()),
  });

  // re-evaluate at the 03:00 rollover
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  const local = useMemo(() => {
    if (status !== 'demo' || !me?.onboarded) return undefined;
    void tick; // re-evaluate every minute so the 03:00 rollover is picked up
    return localToday(profile, me.heroClass, { streak: streakState, today: todayState, days, firstDay }, tests);
  }, [status, me, profile, streakState, todayState, days, firstDay, tests, tick]);

  // persist rollover / streak resolution outside of render
  useEffect(() => {
    if (local?.patch) useQuestLocal.getState().set(local.patch);
  }, [local?.patch]);

  const data = status === 'demo' ? local?.response : remote.data;
  useEffect(() => {
    if (!data) return;
    syncQuestNotifications({
      dailyDone: data.daily.status === 'COMPLETED', penaltyActive: !!data.penalty && data.penalty.status !== 'COMPLETED',
      streak: data.streak.current, name: me?.hunterName ?? 'Hunter',
    }).catch(() => {});
  }, [data?.daily.status, data?.penalty?.status, data?.streak.current]); // eslint-disable-line react-hooks/exhaustive-deps

  return { data, isLoading: status === 'demo' ? false : remote.isLoading };
}

export function useQuestActions() {
  const status = useSession((s) => s.status);
  const profile = useTrainingProfile();
  const enqueue = useCelebrations((s) => s.enqueue);
  const qc = useQueryClient();
  const after = (rewards: unknown[]) => {
    enqueue(rewards as Reward[]);
    if (status === 'signedIn') {
      qc.invalidateQueries({ queryKey: questKeys.today });
      qc.invalidateQueries({ queryKey: ['progression'] });
    }
  };

  const progress = useMutation({
    mutationFn: async ({ quest, progress }: { quest: QuestDto; progress: Record<string, number> }): Promise<QuestProgressResponse> =>
      status === 'signedIn'
        ? unwrap<QuestProgressResponse>(await api.quests[':id'].progress.$post({ param: { id: quest.id }, json: { progress } }))
        : localProgress(quest.id, progress, profile.timezone),
    // progress values are absolute ("8 of 10"): send them in order so quick taps never land stale
    scope: { id: 'quest-progress' },
    retry: 2,
    // the ring moves on tap; the server confirms in the background, and a failure puts it back
    onMutate: async ({ quest, progress }) => {
      if (status !== 'signedIn') return undefined;
      await qc.cancelQueries({ queryKey: questKeys.today });
      const prev = qc.getQueryData<TodayQuestsResponse>(questKeys.today);
      if (prev) {
        const patch = (q: QuestDto): QuestDto => {
          if (q.id !== quest.id) return q;
          const next = { ...q, progress: { ...q.progress, ...progress } };
          return isQuestComplete(next) && q.status === 'ACTIVE' ? { ...next, status: 'COMPLETED', completedAt: new Date().toISOString() } : next;
        };
        qc.setQueryData<TodayQuestsResponse>(questKeys.today, {
          ...prev, daily: patch(prev.daily), penalty: prev.penalty ? patch(prev.penalty) : null, sides: prev.sides.map(patch),
        });
      }
      return () => qc.setQueryData(questKeys.today, prev);
    },
    onError: (_e, _v, undo) => undo?.(),
    onSuccess: (r) => {
      enqueue(r.rewards as Reward[]);
      if (r.quest.status === 'COMPLETED') refreshAchievements();
      if (r.quest.status === 'COMPLETED') track({ event: 'quest_completed', kind: r.quest.kind });
    },
    onSettled: () => {
      if (status !== 'signedIn') return;
      // refetch once the last queued write lands, not after every tap
      if (qc.isMutating({ mutationKey: undefined, predicate: (m) => m.options.scope?.id === 'quest-progress' }) > 1) return;
      qc.invalidateQueries({ queryKey: questKeys.today });
      qc.invalidateQueries({ queryKey: ['progression'] });
    },
  });
  const chooseSides = useMutation({
    mutationFn: async (ids: string[]) =>
      status === 'signedIn' ? unwrap<QuestDto[]>(await api.quests.sides.$post({ json: { ids } })) : localChooseSides(ids),
    // the picked cards appear on tap (placeholder rows); the server's rows replace them as soon as they land
    onMutate: async (ids: string[]) => {
      if (status !== 'signedIn') return undefined;
      await qc.cancelQueries({ queryKey: questKeys.today });
      const prev = qc.getQueryData<TodayQuestsResponse>(questKeys.today);
      if (prev) {
        const sides = ids.slice(0, 3).map((id): QuestDto => prev.sides.find((x) => x.templateId === id) ?? {
          id: `pending:${id}`, templateId: id, kind: 'SIDE', slots: [], options: [], progress: {}, status: 'ACTIVE', completedAt: null,
        });
        qc.setQueryData<TodayQuestsResponse>(questKeys.today, { ...prev, sides });
      }
      return () => qc.setQueryData(questKeys.today, prev);
    },
    onError: (_e, _v, undo) => undo?.(),
    onSuccess: (sides) => {
      if (status !== 'signedIn') return;
      const cur = qc.getQueryData<TodayQuestsResponse>(questKeys.today);
      if (cur && sides.length) qc.setQueryData<TodayQuestsResponse>(questKeys.today, { ...cur, sides });
    },
    onSettled: () => after([]),
  });
  const setSick = useMutation({
    mutationFn: async (on: boolean) => {
      if (status === 'signedIn') await unwrap(await api.quests.sick.$post({ json: { on } }));
      else localSetSick(on);
    },
    onMutate: async (on: boolean) => {
      if (status !== 'signedIn') return undefined;
      await qc.cancelQueries({ queryKey: questKeys.today });
      const prev = qc.getQueryData<TodayQuestsResponse>(questKeys.today);
      if (prev) qc.setQueryData<TodayQuestsResponse>(questKeys.today, { ...prev, streak: { ...prev.streak, sickToday: on } });
      return () => qc.setQueryData(questKeys.today, prev);
    },
    onError: (_e, _v, undo) => undo?.(),
    onSettled: () => after([]),
  });
  const claimBoss = useMutation({
    mutationFn: async (boss: BossResponse): Promise<unknown[]> => {
      if (status === 'signedIn') return (await unwrap<QuestProgressResponse>(await api.quests.boss.claim.$post())).rewards;
      const s = useQuestLocal.getState();
      s.set({ bossClaims: [...s.bossClaims, boss.weekStart] });
      return [{ type: 'title', titleId: 'Shadow Slayer' }, ...grantLocalXp(150, 'boss', profile.timezone)];
    },
    // the card flips to "claimed" on tap; the rewards themselves come from the server (celebrated on success)
    onMutate: async () => {
      if (status !== 'signedIn') return undefined;
      await qc.cancelQueries({ queryKey: questKeys.boss });
      const prev = qc.getQueryData<BossResponse>(questKeys.boss);
      if (prev) qc.setQueryData<BossResponse>(questKeys.boss, { ...prev, claimed: true });
      return () => qc.setQueryData(questKeys.boss, prev);
    },
    onError: (_e, _v, undo) => undo?.(),
    onSuccess: (rewards) => {
      after(rewards);
      refreshAchievements();
    },
    onSettled: () => {
      if (status === 'signedIn') qc.invalidateQueries({ queryKey: questKeys.boss });
    },
  });
  return { progress, chooseSides, setSick, claimBoss };
}

export function useBoss(): { data: BossResponse | undefined } {
  const status = useSession((s) => s.status);
  const { data: me } = useMe();
  const profile = useTrainingProfile();
  const history = useTraining((s) => s.history);
  const days = useQuestLocal((s) => s.days);
  const claims = useQuestLocal((s) => s.bossClaims);
  const remote = useQuery({
    queryKey: questKeys.boss,
    enabled: status === 'signedIn',
    queryFn: async () => unwrap<BossResponse>(await api.quests.boss.$get()),
  });
  const local = useMemo(
    () => (status === 'demo' && me?.onboarded ? localBoss(profile, me.heroClass, history, days, claims) : undefined),
    [status, me, profile, history, days, claims],
  );
  return { data: status === 'demo' ? local : remote.data };
}
