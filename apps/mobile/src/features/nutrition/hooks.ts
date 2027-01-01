import { normalizeOffProduct, offProductUrl, OFF_USER_AGENT } from '@lb/content';
import type {
  CopyInput, DayFlagsInput, FoodDto, FoodLogInput, FoodLogPatch, FoodSearchResponse, NutritionDayResponse, NutritionProfile,
  NutritionSettings, NutritionSummaryResponse, NutritionWeekResponse, WeighInInput,
} from '@lb/contracts';
import { gameDate, nutrientsForGrams } from '@lb/engine';
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Alert } from 'react-native';
import { useLocalHunter, useMe } from '@/features/progression';
import { useSession } from '@/features/session';
import { useTrainingProfile } from '@/features/training/profile';
import { useTraining } from '@/features/training/store';
import { api, ApiError, unwrap } from '@/lib/api';
import { newId } from '@/lib/id';
import { withKeys } from '@/lib/mutation';
import { queryClient, retryUpTo } from '@/lib/query';
import { asDto, defaultNutrition, localDay, localSearch, localSummary, useNutritionLocal, type LocalData } from './local';
import { track } from '@/lib/analytics';

export const nutritionKeys = {
  all: ['nutrition'] as const,
  day: (date: string) => ['nutrition', 'day', date] as const,
  weeks: ['nutrition', 'week'] as const,
  /** `today` is part of the key: a new day means a new week answer */
  week: (from: string, today: string) => ['nutrition', 'week', from, today] as const,
  summary: ['nutrition', 'summary'] as const,
  search: (q: string) => ['nutrition', 'search', q] as const,
};

/* ---------------- writes that survive a restart ---------------- */

/** Diary writes run one after another: an edit or delete never overtakes the add it belongs to. */
const diaryScope = { id: 'nutrition-diary' };
const writeKey = (name: string) => ['nutrition', 'write', name] as const;
const send = {
  addLog: async (full: FoodLogInput): Promise<void> => void (await unwrap(await api.nutrition.logs.$post({ json: full }))),
  patchLog: async ({ id, patch }: { id: string; patch: FoodLogPatch }): Promise<void> => void (await unwrap(await api.nutrition.logs[':id'].$patch({ param: { id }, json: patch }))),
  deleteLog: async (id: string): Promise<void> => void (await unwrap(await api.nutrition.logs[':id'].$delete({ param: { id } }))),
  setDay: async (input: DayFlagsInput): Promise<void> => void (await unwrap(await api.nutrition.day.$post({ json: input }))),
  addWeighIn: async (full: WeighInInput): Promise<void> => void (await unwrap(await api.nutrition['weigh-ins'].$post({ json: full }))),
  deleteWeighIn: async (id: string): Promise<void> => void (await unwrap(await api.nutrition['weigh-ins'][':id'].$delete({ param: { id } }))),
  createFood: async (f: FoodDto): Promise<FoodDto> => unwrap<FoodDto>(await api.nutrition.foods.$post({ json: f })),
};
// keyed, so what you log offline is still sent if the app was closed in between (see the root layout)
for (const name of Object.keys(send) as (keyof typeof send)[]) {
  queryClient.setMutationDefaults(writeKey(name), { scope: diaryScope, mutationFn: send[name] as (v: never) => Promise<unknown> });
}

/** Reload everything nutrition on screen (pull to refresh, try again). */
export const refreshNutrition = () => queryClient.invalidateQueries({ queryKey: nutritionKeys.all });

/** Today's game date in the hunter's timezone (03:00 rollover). */
export function useGameDate(): string {
  const tz = useTrainingProfile().timezone || 'UTC';
  const [today, setToday] = useState(() => gameDate(new Date(), tz));
  useEffect(() => {
    const id = setInterval(() => setToday(gameDate(new Date(), tz)), 60_000);
    return () => clearInterval(id);
  }, [tz]);
  return today;
}

export function useNutritionProfile(): NutritionProfile {
  const { data } = useMe();
  const training = useTrainingProfile();
  return data?.nutrition ?? defaultNutrition(training);
}

function useLocalData(): LocalData {
  const logs = useNutritionLocal((s) => s.logs);
  const foods = useNutritionLocal((s) => s.foods);
  const weighIns = useNutritionLocal((s) => s.weighIns);
  const days = useNutritionLocal((s) => s.days);
  const targets = useNutritionLocal((s) => s.targets);
  return useMemo(() => ({ logs, foods, weighIns, days, targets }), [logs, foods, weighIns, days, targets]);
}

/** Hours trained on a day (demo: from the on-device history) for the water target (+0.5 L/h, §2.5). */
function useTrainingHours(date: string): number {
  const minutes = useTraining((s) => s.history.reduce((m, h) => m + (h.date === date ? Math.min(360, h.minutes) : 0), 0));
  return Math.round((minutes / 60) * 4) / 4;
}

/** Persists a newly started week's target outside render (the planner itself is pure). */
function usePersistTarget(t: { effectiveFrom: string } | null | undefined) {
  useEffect(() => {
    if (!t) return;
    const s = useNutritionLocal.getState();
    if (!s.targets.some((x) => x.effectiveFrom === t.effectiveFrom)) s.set({ targets: [...s.targets, t as never] });
  }, [t?.effectiveFrom]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useNutritionDay(date: string): { data: NutritionDayResponse | undefined; isLoading: boolean; failed: boolean } {
  const status = useSession((s) => s.status);
  const n = useNutritionProfile();
  const t = useTrainingProfile();
  const d = useLocalData();
  const today = useGameDate();
  const qc = useQueryClient();
  const remote = useQuery({
    queryKey: nutritionKeys.day(date),
    enabled: status === 'signedIn',
    queryFn: async () => unwrap<NutritionDayResponse>(await api.nutrition.day.$get({ query: { date } })),
    // the week strip already holds this day: show it at once while the fresh copy loads
    placeholderData: () => qc.getQueriesData<NutritionWeekResponse>({ queryKey: nutritionKeys.weeks })
      .flatMap(([, w]) => w?.days ?? []).findLast((x) => x.date === date),
  });
  const hours = useTrainingHours(date);
  const local = useMemo(() => (status === 'demo' ? localDay(n, t, d, date, today, hours) : undefined), [status, n, t, d, date, today, hours]);
  usePersistTarget(local?.storeTarget);
  return status === 'demo'
    ? { data: local?.response, isLoading: false, failed: false }
    : { data: remote.data, isLoading: remote.isLoading, failed: status === 'signedIn' && !remote.data && !remote.isFetching };
}

/** Calories eaten vs target for the 7 days from `from` (week strip). Signed in: one request for the week. */
export function useNutritionWeek(from: string): Record<string, { kcal: number; target: number; logged: boolean } | undefined> {
  const status = useSession((s) => s.status);
  const n = useNutritionProfile();
  const t = useTrainingProfile();
  const d = useLocalData();
  const today = useGameDate();
  const remote = useQuery({
    queryKey: nutritionKeys.week(from, today),
    enabled: status === 'signedIn',
    queryFn: async () => unwrap<NutritionWeekResponse>(await api.nutrition.week.$get({ query: { from } })),
  });
  return useMemo(() => {
    const days = status === 'demo'
      ? Array.from({ length: 7 }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10))
        .filter((x) => x <= today).map((x) => localDay(n, t, d, x, today, 0).response)
      : remote.data?.days ?? [];
    return Object.fromEntries(days.map((day) => [day.date, { kcal: day.totals.kcal, target: day.plan.kcal, logged: day.logs.length > 0 }]));
  }, [from, today, status, n, t, d, remote.data]);
}

export function useNutritionSummary(): { data: NutritionSummaryResponse | undefined } {
  const status = useSession((s) => s.status);
  const n = useNutritionProfile();
  const t = useTrainingProfile();
  const d = useLocalData();
  const today = useGameDate();
  const remote = useQuery({
    queryKey: nutritionKeys.summary,
    enabled: status === 'signedIn',
    queryFn: async () => unwrap<NutritionSummaryResponse>(await api.nutrition.summary.$get()),
  });
  const hours = useTrainingHours(today);
  const local = useMemo(() => (status === 'demo' ? localSummary(n, t, d, today, hours) : undefined), [status, n, t, d, today, hours]);
  usePersistTarget(local?.storeTarget);
  return { data: status === 'demo' ? local?.response : remote.data };
}

export function useFoodSearch(q: string): { foods: FoodDto[]; isLoading: boolean; /** server unreachable: these are the built-in foods only */ offline: boolean } {
  const status = useSession((s) => s.status);
  const d = useLocalData();
  const today = useGameDate();
  const [debounced, setDebounced] = useState(q);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(q), 180);
    return () => clearTimeout(id);
  }, [q]);
  const remote = useQuery({
    queryKey: nutritionKeys.search(debounced),
    enabled: status === 'signedIn',
    queryFn: async () => (await unwrap<FoodSearchResponse>(await api.nutrition.foods.$get({ query: { q: debounced } }))).foods,
    staleTime: 60_000,
    // keep the last results on screen while the next query loads (no flicker to "Searching…")
    placeholderData: keepPreviousData,
  });
  const offline = status === 'signedIn' && (remote.isError || (remote.fetchStatus === 'paused' && !remote.isSuccess));
  const local = useMemo(() => (status === 'demo' || offline ? localSearch(q, d, today) : []), [status, offline, q, d, today]);
  return status === 'demo' || offline ? { foods: local, isLoading: false, offline } : { foods: remote.data ?? [], isLoading: remote.isLoading, offline };
}

/* ---------------- optimistic day cache (signed in) ---------------- */

type DayData = NutritionDayResponse;
const dayTotals = (logs: DayData['logs']): DayData['totals'] => {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
  for (const l of logs) {
    const n = nutrientsForGrams(l.food.per100, l.grams);
    t.kcal += n.kcal; t.protein += n.protein; t.carbs += n.carbs; t.fat += n.fat; t.fiber += n.fiber ?? 0;
  }
  return { kcal: Math.round(t.kcal), protein: t.protein, carbs: t.carbs, fat: t.fat, fiber: t.fiber };
};

/**
 * Apply a change to cached days right away (the screen updates on tap) and return an undo. The server
 * write and refetch follow; on error the snapshot comes back.
 */
async function optimistic(qc: QueryClient, change: (d: DayData) => DayData | null) {
  await Promise.all([qc.cancelQueries({ queryKey: ['nutrition', 'day'] }), qc.cancelQueries({ queryKey: nutritionKeys.weeks })]);
  const days = qc.getQueriesData<DayData>({ queryKey: ['nutrition', 'day'] });
  const weeks = qc.getQueriesData<NutritionWeekResponse>({ queryKey: nutritionKeys.weeks });
  const apply = (d: DayData) => {
    const next = change(d);
    return !next ? d : next.logs === d.logs ? next : { ...next, totals: dayTotals(next.logs) };
  };
  for (const [key, d] of days) if (d) qc.setQueryData(key, apply(d));
  for (const [key, w] of weeks) if (w) qc.setQueryData(key, { ...w, days: w.days.map(apply) });
  return () => { for (const [key, d] of [...days, ...weeks]) qc.setQueryData(key, d); };
}

/** Same as `optimistic`, for the cached summary (weigh-ins). */
async function optimisticSummary(qc: QueryClient, change: (s: NutritionSummaryResponse) => NutritionSummaryResponse) {
  await qc.cancelQueries({ queryKey: nutritionKeys.summary });
  const prev = qc.getQueryData<NutritionSummaryResponse>(nutritionKeys.summary);
  if (prev) qc.setQueryData(nutritionKeys.summary, change(prev));
  return () => qc.setQueryData(nutritionKeys.summary, prev);
}

/** Every nutrition write. Demo mode mutates the on-device store; signed in, the server (then refetch). */
export function useNutritionActions() {
  const status = useSession((s) => s.status);
  const qc = useQueryClient();
  const local = () => useNutritionLocal.getState();
  const demo = status === 'demo';
  const refresh = () => {
    if (demo) return;
    // refetch once the last queued write lands, not after every tap
    if (qc.isMutating({ predicate: (m) => m.options.scope?.id === diaryScope.id }) > 1) return;
    qc.invalidateQueries({ queryKey: nutritionKeys.all });
  };
  /** Put the screen back and say so: these saves finish after their screen has closed. */
  const failed = (what: string) => (_e: unknown, _v: unknown, undo: (() => void) | undefined) => {
    undo?.();
    Alert.alert(`${what} not saved`, 'Something went wrong on the way to the server. Please try again.');
  };
  const remember = (f: FoodDto) => {
    if (f.source !== 'usda' && f.source !== 'recipe') local().set({ foods: { ...local().foods, [f.id]: f } });
  };

  const addLog = useMutation({
    mutationKey: writeKey('addLog'),
    scope: diaryScope,
    mutationFn: async (full: FoodLogInput) => {
      const input = full;
      if (demo) {
        remember(input.food);
        if (!local().logs.some((l) => l.id === full.id)) local().set({ logs: [...local().logs, full] });
      } else await send.addLog(full);
      track({ event: 'food_logged', source: input.food.source, meal: input.meal });
    },
    retry: retryUpTo(2),
    onMutate: (full: FoodLogInput) => (demo ? () => undefined : optimistic(qc, (d) => (d.date === full.localDate && !d.logs.some((l) => l.id === full.id) ? { ...d, logs: [...d.logs, full] } : null))),
    onError: failed('Food'),
    onSettled: refresh,
  });
  const patchLog = useMutation({
    mutationKey: writeKey('patchLog'),
    scope: diaryScope,
    mutationFn: async ({ id, patch }: { id: string; patch: FoodLogPatch }) => {
      if (demo) local().set({ logs: local().logs.map((l) => (l.id === id ? { ...l, ...patch, servingLabel: patch.servingLabel !== undefined ? patch.servingLabel : l.servingLabel } : l)) });
      else await send.patchLog({ id, patch });
    },
    retry: retryUpTo(2),
    onMutate: ({ id, patch }) => (demo ? () => undefined : optimistic(qc, (d) => (d.logs.some((l) => l.id === id)
      ? { ...d, logs: d.logs.map((l) => (l.id === id ? { ...l, ...patch, servingLabel: patch.servingLabel !== undefined ? patch.servingLabel : l.servingLabel } : l)) }
      : null))),
    onError: failed('Change'),
    onSettled: refresh,
  });
  const deleteLog = useMutation({
    mutationKey: writeKey('deleteLog'),
    scope: diaryScope,
    mutationFn: async (id: string) => {
      if (demo) local().set({ logs: local().logs.filter((l) => l.id !== id) });
      else await send.deleteLog(id);
    },
    retry: retryUpTo(2),
    onMutate: (id: string) => (demo ? () => undefined : optimistic(qc, (d) => (d.logs.some((l) => l.id === id) ? { ...d, logs: d.logs.filter((l) => l.id !== id) } : null))),
    onError: failed('Change'),
    onSettled: refresh,
  });
  const copy = useMutation({
    mutationFn: async (input: CopyInput & { copyId: string }): Promise<number> => {
      if (demo) {
        const src = local().logs.filter((l) => l.localDate === input.fromDate && (!input.meal || l.meal === input.meal));
        const now = new Date().toISOString();
        // same idempotency rule as the server: row ids derive from (copyId, source id)
        const ids = new Set(local().logs.map((l) => l.id));
        const fresh = src
          .filter((l) => !l.id.startsWith(`${input.copyId}:`))
          .map((l) => ({ ...l, id: `${input.copyId}:${l.id}`, localDate: input.toDate, loggedAt: now }))
          .filter((l) => !ids.has(l.id));
        local().set({ logs: [...local().logs, ...fresh] });
        return fresh.length;
      }
      return (await unwrap<{ copied: number }>(await api.nutrition.copy.$post({ json: input }))).copied;
    },
    onSuccess: refresh,
  });
  const setDay = useMutation({
    mutationKey: writeKey('setDay'),
    mutationFn: async (input: DayFlagsInput) => {
      if (demo) {
        const cur = local().days[input.localDate] ?? { waterMl: 0, markedComplete: false, lowDayConfirm: false };
        local().set({
          days: {
            ...local().days,
            [input.localDate]: {
              waterMl: input.waterMl ?? cur.waterMl, markedComplete: input.markedComplete ?? cur.markedComplete, lowDayConfirm: input.lowDayConfirm ?? cur.lowDayConfirm ?? false,
            },
          },
        });
      } else await send.setDay(input);
    },
    // day flags are absolute values (water 500 ml): run writes in order so a quick double tap can't land stale
    scope: diaryScope,
    onMutate: (input: DayFlagsInput) => (demo ? () => undefined : optimistic(qc, (d) => (d.date === input.localDate ? {
      ...d,
      waterMl: input.waterMl ?? d.waterMl,
      markedComplete: input.markedComplete ?? d.markedComplete,
      lowDayConfirm: input.lowDayConfirm ?? d.lowDayConfirm,
    } : null))),
    onError: failed('Change'),
    onSettled: refresh,
  });
  const addWeighIn = useMutation({
    mutationKey: writeKey('addWeighIn'),
    scope: diaryScope,
    mutationFn: async (full: WeighInInput) => {
      const input = full;
      if (demo) {
        // one weigh-in per day: the newest replaces the old one
        const rest = local().weighIns.filter((w) => w.date !== input.localDate);
        local().set({ weighIns: [...rest, { id: full.id, date: input.localDate, kg: input.weightKg }].sort((a, b) => a.date.localeCompare(b.date)) });
      } else await send.addWeighIn(full);
      track({ event: 'weigh_in_logged' });
    },
    // one per day, newest wins (same rule as the server); the trend is the server's, so keep the last one until the refetch
    onMutate: (full: WeighInInput) => (demo ? () => undefined : optimisticSummary(qc, (s) => {
      const rest = s.weighIns.filter((w) => w.date !== full.localDate);
      const before = rest.filter((w) => w.date < full.localDate).at(-1);
      const row = { id: full.id, date: full.localDate, kg: full.weightKg, trend: before?.trend ?? full.weightKg };
      return { ...s, weighIns: [...rest, row].sort((a, b) => a.date.localeCompare(b.date)) };
    })),
    onError: failed('Weigh-in'),
    onSettled: refresh,
  });
  const deleteWeighIn = useMutation({
    mutationKey: writeKey('deleteWeighIn'),
    scope: diaryScope,
    mutationFn: async (id: string) => {
      if (demo) local().set({ weighIns: local().weighIns.filter((w) => w.id !== id) });
      else await send.deleteWeighIn(id);
    },
    onMutate: (id: string) => (demo ? () => undefined : optimisticSummary(qc, (s) => ({ ...s, weighIns: s.weighIns.filter((w) => w.id !== id) }))),
    onError: failed('Change'),
    onSettled: refresh,
  });
  const updateSettings = useMutation({
    mutationFn: async (s: NutritionSettings) => {
      if (demo) {
        const me = useLocalHunter.getState().me;
        if (me) useLocalHunter.getState().setMe({ ...me, nutrition: { ...(me.nutrition ?? { birthDate: `${new Date().getUTCFullYear() - 25}-01-01` }), ...s } as NutritionProfile });
      } else await unwrap(await api.nutrition.settings.$put({ json: s }));
      track({ event: 'settings_changed', area: 'nutrition' });
    },
    onSuccess: () => {
      refresh();
      if (!demo) qc.invalidateQueries({ queryKey: ['progression'] });
    },
  });
  const createFood = useMutation({
    mutationKey: writeKey('createFood'),
    scope: diaryScope,
    mutationFn: async (f: FoodDto): Promise<FoodDto> => {
      if (demo) {
        remember(f);
        return f;
      }
      return send.createFood(f);
    },
    onError: failed('Food'),
    onSettled: refresh,
  });
  /** Barcode → food. Demo mode asks Open Food Facts directly (only the barcode is sent). */
  const lookupBarcode = useMutation({
    mutationFn: async (code: string): Promise<FoodDto> => {
      if (!/^\d{6,14}$/.test(code)) throw new ApiError(400, 'That doesn’t look like a barcode.');
      if (demo) {
        const cached = Object.values(local().foods).find((f) => f.barcode === code);
        if (cached) return cached;
        const res = await fetch(offProductUrl(code), { headers: { 'User-Agent': OFF_USER_AGENT } });
        const food = normalizeOffProduct(res.ok ? await res.json() : null);
        if (!food) throw new ApiError(404, 'Product not found, or its label is incomplete. Add it as a custom food.');
        const dto = asDto(food);
        remember(dto);
        return dto;
      }
      return unwrap<FoodDto>(await api.nutrition.foods.barcode[':code'].$get({ param: { code } }));
    },
  });
  // ids (and their timestamps) are stamped when the user taps, so a retried request reuses them: no duplicate rows
  return {
    addLog: withKeys(addLog, () => ({ id: newId(), loggedAt: new Date().toISOString() })),
    patchLog, deleteLog,
    copy: withKeys(copy, () => ({ copyId: newId() })),
    setDay,
    addWeighIn: withKeys(addWeighIn, () => ({ id: newId(), measuredAt: new Date().toISOString() })),
    deleteWeighIn, updateSettings, createFood, lookupBarcode,
  };
}
