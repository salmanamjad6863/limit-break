import { Redirect, router } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { endRestActivity, startRestActivity, updateRestActivity, useGymMode } from '@/features/depth';
import { haptics } from '@/lib/haptics';
import { canPerform, startingLoad } from '@lb/engine';
import {
  catalog,
  exerciseById,
  exerciseName,
  patternLabel,
  StaleSessionCard,
  usePersonalContext,
  useStaleSession,
  useTraining,
  useWorkoutSession,
} from '@/features/training';
import { confirmDiscard } from '@/features/training/confirmDiscard';
import { LogView } from '@/features/training/LogView';
import { suggestSet } from '@/features/training/session';
import { scheduleRestAlert } from '@/lib/notifications';
import { ExerciseMedia } from '@/features/visuals';
import { ROLE_LABEL } from '@/features/training/format';
import { SetRow } from '@/features/training/SetRow';
import { ElapsedPill, RestRing, useNow } from '@/features/training/SessionClocks';
import { useHistoryActions } from '@/features/training/history';
import { TextField } from '@/ui/form';
import { useTheme } from '@/theme';
import { Button, Card, Icon, Page, Pill, PressableScale, Text } from '@/ui';
import { usePainFlags } from '@/features/training/sync';

export default function WorkoutSession() {
  const { c, spacing, radius } = useTheme();
  const gymMode = useGymMode((s) => s.enabled);
  const active = useWorkoutSession((s) => s.active);
  const logSet = useWorkoutSession((s) => s.logSet);
  const editSet = useWorkoutSession((s) => s.editSet);
  const undoLast = useWorkoutSession((s) => s.undoLast);
  const go = useWorkoutSession((s) => s.go);
  const swap = useWorkoutSession((s) => s.swap);
  const startRest = useWorkoutSession((s) => s.startRest);
  const clearRest = useWorkoutSession((s) => s.clearRest);
  const end = useWorkoutSession((s) => s.end);
  const addSet = useWorkoutSession((s) => s.addSet);
  const addExercise = useWorkoutSession((s) => s.addExercise);
  const setView = useWorkoutSession((s) => s.setView);
  const stale = useStaleSession();
  const ctx = usePersonalContext();
  const lastSet = useTraining((s) => s.lastSet);
  const { flagPain } = usePainFlags();
  const [showHow, setShowHow] = useState(false);
  const [sheet, setSheet] = useState<'none' | 'swap' | 'pain' | 'exit' | 'note' | 'add'>('none');
  const [addQuery, setAddQuery] = useState('');
  const notes = useTraining((s) => s.notes);
  const { setNote } = useHistoryActions();
  const [noteDraft, setNoteDraft] = useState('');

  // end of rest: one timeout at restUntil (no per-tick re-render of this screen)
  const restUntil = active?.restUntil;
  useEffect(() => {
    if (!restUntil) return;
    const id = setTimeout(() => {
      haptics.success();
      clearRest();
    }, Math.max(0, restUntil - Date.now()));
    return () => clearTimeout(id);
  }, [restUntil, clearRest]);

  const hasActive = !!active;
  // Gym Mode: keep the screen awake for the whole session (SYSTEMS.md §6.3).
  useEffect(() => {
    if (!gymMode || !hasActive) return;
    const tag = 'lb-gym';
    let on = false;
    let gone = false;
    activateKeepAwakeAsync(tag)
      .then(() => {
        on = true;
        if (gone) deactivateKeepAwake(tag).catch(() => {});
      })
      .catch(() => {});
    return () => {
      gone = true;
      if (on) deactivateKeepAwake(tag).catch(() => {});
    };
  }, [gymMode, hasActive]);

  // a rest that had already run out when the screen mounted (restored session) never counts as resting
  const [mountedAt] = useState(() => Date.now());

  /** log a set (either view), then rest: shorter after warm-ups, capped between exercises.
   *  Reads the session at event time so the callback stays stable (memoized SetRows). */
  const logAndRest = useCallback((k: number, setIndex: number, e: LogEntry) => {
    const a = useWorkoutSession.getState().active;
    if (!a) return;
    const x = a.exercises[k]!;
    const planned = x.sets[setIndex]!;
    if (k !== a.current) go(k);
    logSet(k, { setIndex, isWarmup: planned.kind === 'warmup', ...e });
    const finishedExercise = setIndex === x.sets.length - 1;
    const lastExercise = k === a.exercises.length - 1;
    if (!finishedExercise) startRest(planned.kind === 'warmup' ? 60 : x.restSeconds);
    else if (!lastExercise) startRest(Math.min(x.restSeconds, 120));
  }, [go, logSet, startRest]);
  const curIndex = active?.current ?? 0;
  const curSetCount = active?.exercises[curIndex]?.sets.length ?? 0;
  const setLoggers = useMemo(
    () =>
      Array.from({ length: curSetCount }, (_, k) => (e: LogEntry) => {
        haptics.press();
        logAndRest(curIndex, k, e);
      }),
    [curIndex, curSetCount, logAndRest],
  );

  const setEditors = useMemo(
    () => Array.from({ length: curSetCount }, (_, k) => (e: LogEntry) => editSet(curIndex, k, e)),
    [curIndex, curSetCount, editSet],
  );
  const undoCurrent = useCallback(() => undoLast(curIndex), [curIndex, undoLast]);
  const openSwap = useCallback((k: number) => {
    if (k !== useWorkoutSession.getState().active?.current) go(k);
    setSheet('swap');
  }, [go]);

  const exercisesForAdd = active?.exercises;
  const addCandidates = useMemo(() => {
    if (sheet !== 'add' || !exercisesForAdd) return [];
    const usedIds = new Set(exercisesForAdd.map((x) => x.exerciseId));
    const q = addQuery.trim().toLowerCase();
    return catalog
      .filter((e) => !usedIds.has(e.id) && canPerform(e, ctx))
      .filter((e) => !q || e.name.toLowerCase().includes(q))
      .slice(0, 40);
  }, [sheet, exercisesForAdd, ctx, addQuery]);

  if (!active) return <Redirect href="/train" />;

  // an abandoned session asks "save or discard?" instead of showing a 1000-minute timer
  if (stale) {
    return (
      <Page header={<View style={{ paddingHorizontal: spacing[4], paddingTop: spacing[2] }}>
        <PressableScale haptic="tap" onPress={() => router.dismissTo('/train')} accessibilityRole="button" accessibilityLabel="Back to Train"
          style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surfaceRaised }}>
          <Icon name="close" size={20} color={c.text} />
        </PressableScale>
      </View>}>
        <StaleSessionCard a={stale.active} finishAt={stale.finishAt} canSave={stale.canSave} />
        <RestLiveActivity active={active} />
      </Page>
    );
  }

  const i = active.current;
  const pe = active.exercises[i]!;
  const ex = exerciseById.get(pe.exerciseId)!;
  const logs = active.logs[i] ?? [];
  const nextSetIndex = logs.length;
  const exerciseDone = nextSetIndex >= pe.sets.length;
  const isLast = i === active.exercises.length - 1;
  // expiry is handled by the timeout above (clearRest), so a set restUntil means "resting"
  const resting = active.restUntil != null && active.restUntil > mountedAt;
  const bodyweight = ex.loadType === 'bodyweight' || ex.loadType === 'none';
  const workingIdx = (k: number) =>
    pe.sets.slice(0, k + 1).filter((s) => s.kind === 'working').length;
  const doneCount = active.exercises.filter(
    (x, k) => (active.logs[k]?.length ?? 0) >= x.sets.length,
  ).length;

  const upNext = upNextLabel(active);
  const upNextId = exerciseDone ? (isLast ? null : active.exercises[i + 1]!.exerciseId) : ex.id;
  // an exercise already in this workout is not an alternative; a finished one has nothing left to swap
  const alternatives = exerciseDone ? [] : pe.alternatives.filter((id) => !active.exercises.some((x) => x.exerciseId === id));
  const view = active.view ?? 'guided';
  const totalSets = active.exercises.reduce((n, x) => n + x.sets.length, 0);
  const loggedSets = Object.values(active.logs).reduce((n, l) => n + l.length, 0);

  const swapTo = (id: string) => {
    const next = exerciseById.get(id);
    const firstWorking = pe.sets.find((x) => x.kind === 'working') ?? pe.sets[0];
    swap(i, id, next && firstWorking ? startingLoad(next, firstWorking, ctx) : null);
  };
  const addToSession = (id: string) => {
    const next = exerciseById.get(id);
    const load = next ? startingLoad(next, { reps: [8, 12], rir: 2 }, ctx) : null;
    addExercise(id, load);
    setSheet('none');
    setAddQuery('');
    go(active.exercises.length);
  };
  const finishButton = (
    <Button
      size="md"
      variant={doneCount === active.exercises.length ? 'primary' : 'secondary'}
      icon="flag"
      label={doneCount === active.exercises.length ? 'Finish' : 'Finish early'}
      onPress={() => router.replace('/workout/flow?kind=cooldown')}
    />
  );
  const restCard = (compact: boolean) => (
    <Card tint={c.accent}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[4] }}>
        <RestRing restUntil={active.restUntil ?? 0} restTotal={active.restTotal} compact={compact} gymMode={gymMode} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="label" color={c.accentGlow}>Rest</Text>
          <Text variant="caption" muted>Up next</Text>
          <Text variant="callout" numberOfLines={1}>{upNext}</Text>
        </View>
        {!compact && upNextId && upNextId !== ex.id ? <ExerciseMedia exerciseId={upNextId} variant="thumb" height={56} /> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: spacing[2] }}>
        <View style={{ flex: 1 }}>
          <Button variant="secondary" size="md" label="+30 s" onPress={() => {
            const t = Date.now();
            const left = active.restUntil != null && active.restUntil > t ? Math.ceil((active.restUntil - t) / 1000) : 0;
            startRest(left + 30);
          }} />
        </View>
        <View style={{ flex: 1 }}>
          <Button variant="secondary" size="md" label="Skip rest" onPress={clearRest} />
        </View>
      </View>
    </Card>
  );

  return (
    <View style={{ flex: 1 }}>
      <Page
        header={
          <View style={{ paddingHorizontal: spacing[4], paddingTop: spacing[2], gap: spacing[2] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
              <PressableScale
                haptic="tap"
                onPress={() => setSheet('exit')}
                accessibilityRole="button"
                accessibilityLabel="End workout"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: c.surfaceRaised,
                }}
              >
                <Icon name="close" size={20} color={c.text} />
              </PressableScale>
              <View style={{ flex: 1 }}>
                <Text variant="heading" numberOfLines={1}>
                  {active.name}
                </Text>
                <Text
                  variant="caption"
                  muted
                >{view === 'log' ? `${loggedSets} of ${totalSets} sets` : `Exercise ${i + 1} of ${active.exercises.length}`}</Text>
              </View>
              {gymMode ? <Pill icon="phone-landscape-outline" label="Gym" color={c.mana} /> : null}
              <ElapsedPill startedAt={active.startedAt} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
            <View style={{ flex: 1, flexDirection: 'row', gap: 4 }}>
              {active.exercises.map((x, k) => {
                const full = (active.logs[k]?.length ?? 0) >= x.sets.length;
                return (
                  <PressableScale
                    key={k}
                    haptic="tap"
                    onPress={() => go(k)}
                    accessibilityLabel={`Go to exercise ${k + 1}`}
                    style={{ flex: 1, paddingVertical: 4 }}
                  >
                    <View
                      style={{
                        height: 4,
                        borderRadius: 2,
                        backgroundColor: full ? c.success : k === i ? c.accent : c.track,
                      }}
                    />
                  </PressableScale>
                );
              })}
            </View>
            <ViewToggle view={view} onChange={setView} />
            </View>
          </View>
        }
        footer={
          view === 'log' ? (resting ? restCard(true) : finishButton) : (
          <View style={{ flexDirection: 'row', gap: spacing[2] }}>
            <View style={{ flex: 1 }}>
              <Button
                variant="secondary"
                size="md"
                icon="chevron-back"
                label="Prev"
                disabled={i === 0}
                onPress={() => go(i - 1)}
              />
            </View>
            <View style={{ flex: 2 }}>
              {isLast ? (
                finishButton
              ) : (
                <Button
                  size="md"
                  variant={exerciseDone ? 'primary' : 'secondary'}
                  label="Next exercise"
                  onPress={() => go(i + 1)}
                />
              )}
            </View>
          </View>
          )
        }
      >
        {view === 'log' && active.coachNote ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2], padding: spacing[3], borderRadius: radius.md, backgroundColor: `${c.mana}1A` }}>
            <Icon name="sparkles" size={16} color={c.mana} />
            <Text variant="callout" color={c.mana} style={{ flex: 1 }}>{active.coachNote}</Text>
          </View>
        ) : null}
        {view === 'log' ? (
          <LogView active={active} lastSet={lastSet} notes={notes} onLog={logAndRest} onEdit={editSet} onUndo={undoLast} onAddSet={addSet}
            onSwap={openSwap}
            onAddExercise={() => { setAddQuery(''); setSheet('add'); }} />
        ) : (
        <>
        <Card>
          <View style={{ flexDirection: 'row', gap: spacing[2], flexWrap: 'wrap' }}>
            <Pill
              label={ROLE_LABEL[pe.role] ?? pe.role}
              color={pe.role === 'main' ? c.accentGlow : c.textDim}
            />
            <Pill label={patternLabel(ex.pattern)} />
            {ex.unilateral ? <Pill label="Each side" color={c.mana} /> : null}
            {pe.supersetGroup ? (
              <Pill icon="git-compare-outline" color={c.warning}
                label={`Superset ${pe.supersetGroup}${active.exercises.filter((x, k) => x.supersetGroup === pe.supersetGroup && k <= i).length} · alternate sets`} />
            ) : null}
          </View>
          <Text variant="title" style={{ fontSize: 24, lineHeight: 30 }}>
            {ex.name}
          </Text>
          <ExerciseMedia exerciseId={ex.id} variant="card" height={190} />
          <PressableScale
            haptic="tap"
            onPress={() => setShowHow((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel="How to"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <Icon
              name={showHow ? 'chevron-down' : 'chevron-forward'}
              size={16}
              color={c.accentGlow}
            />
            <Text variant="callout" color={c.accentGlow}>
              How to do it
            </Text>
          </PressableScale>
          {showHow ? (
            <View style={{ gap: spacing[2] }}>
              {ex.cues.map((cue, k) => (
                <View key={k} style={{ flexDirection: 'row', gap: spacing[2] }}>
                  <Text variant="callout" color={c.accentGlow}>
                    {k + 1}
                  </Text>
                  <Text variant="callout" style={{ flex: 1 }}>
                    {cue}
                  </Text>
                </View>
              ))}
              {ex.mistakes.length ? (
                <Text
                  variant="caption"
                  color={c.warning}
                >{`Avoid: ${ex.mistakes.join(' · ')}`}</Text>
              ) : null}
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: spacing[2], flexWrap: 'wrap' }}>
            {exerciseDone ? null : <Chip icon="swap-horizontal" label="Swap" onPress={() => setSheet('swap')} />}
            <Chip icon="medkit-outline" label="This hurts" onPress={() => setSheet('pain')} />
            <Chip icon="create-outline" label="Note" onPress={() => { setNoteDraft(notes[ex.id] ?? ''); setSheet('note'); }} />
            <Chip
              icon="information-circle-outline"
              label="Details"
              onPress={() => router.push(`/exercise/${ex.id}`)}
            />
          </View>
          {notes[ex.id] ? (
            <View style={{ flexDirection: 'row', gap: spacing[2], alignItems: 'flex-start' }}>
              <Icon name="bookmark" size={14} color={c.warning} />
              <Text variant="callout" color={c.textDim} style={{ flex: 1 }}>{notes[ex.id]}</Text>
            </View>
          ) : null}
        </Card>

        {active.coachNote ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing[2],
              padding: spacing[3],
              borderRadius: radius.md,
              backgroundColor: `${c.mana}1A`,
            }}
          >
            <Icon name="sparkles" size={16} color={c.mana} />
            <Text variant="callout" color={c.mana} style={{ flex: 1 }}>
              {active.coachNote}
            </Text>
          </View>
        ) : null}

        <View style={{ gap: spacing[2] }}>
          {pe.sets.map((s, k) => (
            <SetRow
              key={`${i}-${pe.exerciseId}-${k}`}
              index={k}
              label={s.kind === 'warmup' ? `W${k + 1}` : String(workingIdx(k))}
              planned={s}
              logged={logs[k]}
              active={k === nextSetIndex && !resting}
              loadType={ex.loadType}
              bodyweight={bodyweight}
              unilateral={ex.unilateral}
              suggestReps={suggestSet(s, logs, lastSet[ex.id]).reps}
              defaultReps={lastSet[ex.id]?.reps ?? null}
              defaultLoad={lastSet[ex.id]?.loadKg ?? null}
              large={gymMode}
              onLog={setLoggers[k]!}
              onEdit={setEditors[k]!}
              onRemove={k === nextSetIndex - 1 ? undoCurrent : undefined}
            />
          ))}
        </View>

        {resting ? (
          restCard(false)
        ) : exerciseDone ? (
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
              <Icon name="checkmark-circle" size={20} color={c.success} />
              <Text variant="heading">{isLast ? 'Last exercise done' : 'Exercise complete'}</Text>
            </View>
            <Text variant="callout" dim>
              {isLast ? 'Finish to see your results and XP.' : `Up next: ${upNext}`}
            </Text>
          </Card>
        ) : null}
        </>
        )}
      </Page>
      <RestLiveActivity active={active} />
      {sheet !== 'none' ? (
        // the exercise picker sits at the top so the keyboard never covers its search box
        <View style={{ position: 'absolute', inset: 0, justifyContent: sheet === 'add' ? 'flex-start' : 'flex-end', paddingTop: sheet === 'add' ? 56 : 0 }}>
          <PressableScale
            haptic="none"
            scaleTo={1}
            onPress={() => setSheet('none')}
            accessibilityLabel="Close sheet"
            style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.6)' }}
          >
            <View />
          </PressableScale>
          <View
            style={{
              padding: spacing[3],
              paddingBottom: sheet === 'add' ? spacing[3] : spacing[8],
              width: '100%',
              maxWidth: 560,
              alignSelf: 'center',
            }}
          >
            <Card style={{ borderColor: c.borderStrong }}>
              {sheet === 'note' ? (
                <>
                  <Text variant="heading">{`Note for ${ex.name}`}</Text>
                  <Text variant="callout" dim>Shown every time you do this exercise: seat height, grip, cues that work for you.</Text>
                  <TextField label="Note" placeholder="e.g. Seat 4, grip just outside the rings" value={noteDraft} onChangeText={setNoteDraft} maxLength={300} />
                  <Button label="Save note" icon="checkmark" onPress={() => { setNote.mutate({ exerciseId: ex.id, note: noteDraft }); setSheet('none'); }} />
                  <Button variant="ghost" label="Cancel" onPress={() => setSheet('none')} />
                </>
              ) : sheet === 'exit' ? (
                <>
                  <Text variant="heading">End this workout?</Text>
                  <Text variant="callout" dim>
                    Your logged sets are saved. Finish to get XP for what you did, or discard it.
                  </Text>
                  <Button
                    label="Finish & save"
                    icon="flag"
                    onPress={() => router.replace('/workout/debrief')}
                  />
                  <Button
                    variant="secondary"
                    label="Discard workout"
                    onPress={() => confirmDiscard(active, () => {
                      end();
                      router.replace('/train');
                    })}
                  />
                  <Button variant="ghost" label="Keep going" onPress={() => setSheet('none')} />
                </>
              ) : sheet === 'add' ? (
                <>
                  <Text variant="heading">Add exercise</Text>
                  <Text variant="callout" dim>Fits your equipment. Three working sets to start — add more as you go.</Text>
                  <TextField label="Search" placeholder="e.g. curl, squat" value={addQuery} onChangeText={setAddQuery} autoFocus />
                  {addCandidates.length === 0 ? (
                    <Text variant="callout" muted>No matching exercises for your kit.</Text>
                  ) : null}
                  <ScrollView style={{ maxHeight: 300 }} contentContainerStyle={{ gap: spacing[2] }} keyboardShouldPersistTaps="handled">
                    {addCandidates.map((e) => (
                      <PressableScale
                        key={e.id}
                        haptic="press"
                        onPress={() => addToSession(e.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Add ${e.name}`}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: spacing[3],
                          padding: spacing[3],
                          borderRadius: radius.md,
                          backgroundColor: c.surfaceRaised,
                        }}
                      >
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text variant="callout">{e.name}</Text>
                          <Text variant="caption" muted>{patternLabel(e.pattern)}</Text>
                        </View>
                        <Icon name="add" size={16} />
                      </PressableScale>
                    ))}
                  </ScrollView>
                  <Button variant="ghost" label="Cancel" onPress={() => setSheet('none')} />
                </>
              ) : (
                <>
                  <Text variant="heading">
                    {sheet === 'pain' ? 'Let’s protect that' : 'Swap exercise'}
                  </Text>
                  <Text variant="callout" dim>
                    {sheet === 'pain'
                      ? `${ex.name} will be left out of future workouts. ${exerciseDone ? 'The sets you did still count.' : 'Pick an alternative that feels comfortable, or skip it today.'}`
                      : `Same movement pattern, fits your equipment.${logs.some((l) => !l.isWarmup) ? ' The sets you did stay logged.' : ''}`}
                  </Text>
                  {alternatives.length === 0 && !exerciseDone ? (
                    <Text variant="callout" muted>
                      No alternatives for your equipment.
                    </Text>
                  ) : null}
                  {alternatives.map((id) => (
                    <PressableScale
                      key={id}
                      haptic="press"
                      onPress={() => {
                        if (sheet === 'pain') flagPain(ex.id);
                        swapTo(id);
                        setSheet('none');
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Swap to ${exerciseName(id)}`}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: spacing[3],
                        padding: spacing[3],
                        borderRadius: radius.md,
                        backgroundColor: c.surfaceRaised,
                      }}
                    >
                      <Text variant="callout" style={{ flex: 1 }}>
                        {exerciseName(id)}
                      </Text>
                      <Icon name="swap-horizontal" size={16} />
                    </PressableScale>
                  ))}
                  {sheet === 'pain' ? (
                    <Button
                      variant="secondary"
                      label={exerciseDone ? 'Leave it out from now on' : 'Skip it today'}
                      onPress={() => {
                        flagPain(ex.id);
                        setSheet('none');
                        if (!isLast) go(i + 1);
                      }}
                    />
                  ) : null}
                  <Button variant="ghost" label="Cancel" onPress={() => setSheet('none')} />
                </>
              )}
            </Card>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type LogEntry = { reps: number | null; loadKg: number | null; rir: number | null; durationS: number | null; setType?: 'normal' | 'drop' | 'failure' };
type ActiveSession = NonNullable<ReturnType<typeof useWorkoutSession.getState>['active']>;

/** Live Activity / ongoing rest notification hook (no-op until native rebuild). Owns its own tick. */
function RestLiveActivity({ active }: { active: ActiveSession }) {
  const now = useNow(500);
  const restingNow = !!(active.restUntil && active.restUntil > now);
  const restLeftNow = restingNow ? Math.ceil((active.restUntil! - now) / 1000) : 0;
  useEffect(() => {
    if (!restingNow) {
      void endRestActivity();
      return;
    }
    const ex = exerciseById.get(active.exercises[active.current]!.exerciseId);
    const payload = { exerciseName: ex?.name ?? 'Rest', secondsLeft: restLeftNow, upNext: upNextLabel(active) };
    void startRestActivity(payload);
    void updateRestActivity(payload);
  }, [active, restingNow, restLeftNow]);

  // phone locked or another app open: a local notification says the rest is over
  const { restUntil } = active;
  const nextUp = upNextLabel(active);
  useEffect(() => {
    void scheduleRestAlert(restUntil ? { until: restUntil, next: nextUp } : null);
  }, [restUntil, nextUp]);
  useEffect(() => () => void scheduleRestAlert(null), []);
  return null;
}

function upNextLabel(a: ActiveSession): string {
  const pe = a.exercises[a.current]!;
  const n = a.logs[a.current]?.length ?? 0;
  if (n < pe.sets.length) return `${exerciseName(pe.exerciseId)} · ${setLabel(pe.sets, n)}`;
  const next = a.exercises[a.current + 1];
  return next ? exerciseName(next.exerciseId) : 'Finish workout';
}

function Chip({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Icon>['name'];
  label: string;
  onPress: () => void;
}) {
  const { c, radius } = useTheme();
  return (
    <PressableScale
      haptic="tap"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: radius.pill,
        backgroundColor: c.surfaceRaised,
      }}
    >
      <Icon name={icon} size={15} color={c.textDim} />
      <Text variant="caption" dim>
        {label}
      </Text>
    </PressableScale>
  );
}

function ViewToggle({ view, onChange }: { view: 'guided' | 'log'; onChange: (v: 'guided' | 'log') => void }) {
  const { c, radius } = useTheme();
  return (
    <View style={{ flexDirection: 'row', padding: 2, borderRadius: radius.pill, backgroundColor: c.surfaceRaised }} accessibilityRole="radiogroup" accessibilityLabel="Workout view">
      {(['guided', 'log'] as const).map((v) => {
        const on = v === view;
        return (
          <PressableScale key={v} haptic="tap" onPress={() => onChange(v)} accessibilityRole="radio" accessibilityState={{ selected: on }}
            accessibilityLabel={v === 'guided' ? 'Guided: one exercise at a time' : 'Log: every set in a table'}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, height: 30, borderRadius: radius.pill, backgroundColor: on ? c.accent : 'transparent' }}>
            <Icon name={v === 'guided' ? 'play-circle-outline' : 'list'} size={14} color={on ? '#FFFFFF' : c.textDim} />
            <Text variant="caption" color={on ? '#FFFFFF' : c.textDim}>{v === 'guided' ? 'Guided' : 'Log'}</Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

/** "warm-up" or "set 2" (working sets numbered on their own, like the table) */
function setLabel(sets: { kind: 'warmup' | 'working' }[], index: number): string {
  const s = sets[index];
  if (!s) return 'next set';
  if (s.kind === 'warmup') return 'warm-up';
  return `set ${sets.slice(0, index + 1).filter((x) => x.kind === 'working').length}`;
}
