/**
 * Log mode (docs/plans/TRAIN_REDESIGN.md §3.3): every exercise as a card with a set table
 * SET · PREVIOUS · KG · REPS · RIR · ✓ (Hevy/Strong style). Suggested values sit in grey as placeholders;
 * ✓ logs the set (typed value, else the suggestion) and starts the rest timer; ✓ on a logged set opens it to fix.
 * Same session store as Guided.
 */
import { LOAD_STEP, type PlannedExercise, type PlannedSet } from '@lb/engine';
import { router } from 'expo-router';
import { memo, useState } from 'react';
import { TextInput, View } from 'react-native';
import { ExerciseMedia } from '@/features/visuals';
import { haptics } from '@/lib/haptics';
import { useTheme } from '@/theme';
import { Card, Icon, PressableScale, Text } from '@/ui';
import { exerciseById } from './catalog';
import { mmss, range, ROLE_LABEL } from './format';
import { suggestSet, type ActiveSession, type LoggedEntry } from './session';

const NO_LOGS: LoggedEntry[] = [];
type LogInput = { reps: number | null; loadKg: number | null; rir: number | null; durationS: number | null };

export function LogView({
  active, lastSet, notes, onLog, onEdit, onUndo, onAddSet, onSwap, onAddExercise,
}: {
  active: ActiveSession;
  lastSet: Record<string, { reps: number | null; loadKg: number | null }>;
  notes: Record<string, string>;
  onLog: (exIndex: number, setIndex: number, e: LogInput) => void;
  onEdit: (exIndex: number, setIndex: number, e: LogInput) => void;
  onUndo: (exIndex: number) => void;
  onAddSet: (exIndex: number) => void;
  onSwap: (exIndex: number) => void;
  onAddExercise: () => void;
}) {
  const { c, spacing } = useTheme();
  return (
    <View style={{ gap: spacing[4] }}>
      {active.exercises.map((pe, k) => (
        <ExerciseTable key={`${pe.slotIndex}-${pe.exerciseId}`} k={k} pe={pe} logs={active.logs[k] ?? NO_LOGS} prev={lastSet[pe.exerciseId]} note={notes[pe.exerciseId]}
          onLog={onLog} onEdit={onEdit} onUndo={onUndo} onAddSet={onAddSet} onSwap={onSwap} />
      ))}
      <PressableScale haptic="tap" onPress={onAddExercise} accessibilityRole="button" accessibilityLabel="Add exercise"
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: c.border, borderStyle: 'dashed' }}>
        <Icon name="add" size={18} color={c.textDim} />
        <Text variant="callout" dim>Add exercise</Text>
      </PressableScale>
    </View>
  );
}

/** Memoized: logging a set re-renders only its own exercise card. */
const ExerciseTable = memo(function ExerciseTable({ k, pe, logs, prev, note, onLog, onEdit, onUndo, onAddSet, onSwap }: {
  k: number; pe: PlannedExercise; logs: LoggedEntry[]; prev?: { reps: number | null; loadKg: number | null }; note?: string;
  onLog: (exIndex: number, setIndex: number, e: LogInput) => void; onEdit: (exIndex: number, setIndex: number, e: LogInput) => void;
  onUndo: (exIndex: number) => void; onAddSet: (exIndex: number) => void; onSwap: (exIndex: number) => void;
}) {
  const { c, spacing } = useTheme();
  const ex = exerciseById.get(pe.exerciseId);
  const next = logs.length;
  const done = next >= pe.sets.length;
  const weighted = !!ex && LOAD_STEP[ex.loadType] != null;
  const timed = pe.sets.some((s) => !!s.seconds);
  const prevText = prev?.reps != null ? `${prev.loadKg ? `${prev.loadKg}×` : ''}${prev.reps}` : '–';
  const goal = pe.sets.find((s) => s.kind === 'working');
  const goalText = goal?.reps ? `${range(goal.reps)} reps` : goal?.seconds ? `${range(goal.seconds)} s` : ROLE_LABEL[pe.role] ?? pe.role;
  let working = 0;

  return (
    <Card padded={false} style={done ? { borderColor: `${c.success}55` } : undefined}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3], padding: spacing[3], paddingBottom: spacing[2] }}>
        <PressableScale haptic="tap" onPress={() => router.push(`/exercise/${pe.exerciseId}`)} accessibilityRole="button" accessibilityLabel={`${ex?.name ?? pe.exerciseId} details`}>
          <ExerciseMedia exerciseId={pe.exerciseId} variant="thumb" height={44} />
        </PressableScale>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="callout" numberOfLines={1} style={{ fontFamily: 'Inter_600SemiBold' }}>{ex?.name ?? pe.exerciseId}</Text>
          <Text variant="caption" muted numberOfLines={1}>
            {`${goalText} · rest ${mmss(pe.restSeconds)}${pe.supersetGroup ? ` · superset ${pe.supersetGroup}` : ''}${ex?.unilateral ? ' · each side' : ''}`}
          </Text>
        </View>
        {done ? <Icon name="checkmark-circle" size={20} color={c.success} /> : null}
        {done ? null : <PressableScale haptic="tap" onPress={() => onSwap(k)} accessibilityRole="button" accessibilityLabel={`Swap ${ex?.name ?? 'exercise'}`}
          style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surfaceRaised }}>
          <Icon name="swap-horizontal" size={16} color={c.textDim} />
        </PressableScale>}
      </View>
      {note ? (
        <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: spacing[3], paddingBottom: spacing[2] }}>
          <Icon name="bookmark" size={12} color={c.warning} />
          <Text variant="caption" dim style={{ flex: 1 }}>{note}</Text>
        </View>
      ) : null}

      {/* header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing[3], paddingVertical: 6, gap: 6 }}>
        <Col w={34}><Text variant="micro" muted>SET</Text></Col>
        <Col flex><Text variant="micro" muted>PREVIOUS</Text></Col>
        {timed ? (
          <Col w={64}><Text variant="micro" muted>SEC</Text></Col>
        ) : (
          <>
            {weighted ? <Col w={58}><Text variant="micro" muted>KG</Text></Col> : null}
            <Col w={50}><Text variant="micro" muted>REPS</Text></Col>
            <Col w={40}><Text variant="micro" muted>RIR</Text></Col>
          </>
        )}
        <Col w={38}><Icon name="checkmark" size={14} color={c.textMuted} /></Col>
      </View>

      {pe.sets.map((s, i) => {
        if (s.kind === 'working') working++;
        return (
          <LogRow key={i} label={s.kind === 'warmup' ? 'W' : String(working)} planned={s} logged={logs[i]} enabled={i === next}
            prev={s.kind === 'working' ? prevText : '–'} weighted={weighted} timed={!!s.seconds}
            suggest={suggestSet(s, logs, prev)} onLog={(e) => onLog(k, i, e)} onEdit={(e) => onEdit(k, i, e)} onUndo={i === next - 1 ? () => onUndo(k) : undefined} />
        );
      })}

      <PressableScale haptic="tap" onPress={() => onAddSet(k)} accessibilityRole="button" accessibilityLabel={`Add a set to ${ex?.name ?? 'exercise'}`}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, margin: spacing[3], marginTop: spacing[2], minHeight: 36, borderRadius: 10, backgroundColor: c.surfaceRaised }}>
        <Icon name="add" size={16} color={c.textDim} />
        <Text variant="caption" dim>Add set</Text>
      </PressableScale>
    </Card>
  );
});

function Col({ w, flex, children }: { w?: number; flex?: boolean; children: React.ReactNode }) {
  return <View style={{ width: w, flex: flex ? 1 : undefined, alignItems: 'center' }}>{children}</View>;
}

function LogRow({ label, planned, logged, enabled, prev, weighted, timed, suggest, onLog, onEdit, onUndo }: {
  label: string; planned: PlannedSet; logged?: LoggedEntry; enabled: boolean; prev: string; weighted: boolean; timed: boolean;
  /** what ✓ records when nothing is typed: shown in grey, so a tap never logs a number you can't see */
  suggest: { reps: number | null; loadKg: number | null };
  onLog: (e: LogInput) => void; onEdit: (e: LogInput) => void; onUndo?: () => void;
}) {
  const { c, spacing } = useTheme();
  const [kg, setKg] = useState('');
  const [reps, setReps] = useState('');
  const [rir, setRir] = useState('');
  const [sec, setSec] = useState('');
  const [editing, setEditing] = useState(false);
  const done = !!logged && !editing;
  const live = enabled || editing;
  const warm = planned.kind === 'warmup';
  const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

  const startEdit = () => {
    if (!logged) return;
    haptics.tap();
    const str = (v: number | null) => (v == null ? '' : String(v));
    setKg(str(logged.loadKg));
    setReps(str(logged.reps));
    setRir(str(logged.rir));
    setSec(str(logged.durationS));
    setEditing(true);
  };
  const close = () => {
    setEditing(false);
    for (const clear of [setKg, setReps, setRir, setSec]) clear('');
  };
  const save = (e: LogInput) => {
    if (!logged) return onLog(e);
    onEdit(e);
    close();
  };
  // correcting a set: an emptied field falls back to what was logged
  const base = logged ?? { ...suggest, rir: planned.rir, durationS: planned.seconds?.[1] ?? 30 };

  const log = () => {
    haptics.press();
    if (timed) {
      save({ reps: null, loadKg: null, rir: null, durationS: Math.max(1, Math.round(num(sec) ?? base.durationS ?? 30)) });
      return;
    }
    const r = num(reps) ?? base.reps;
    const l = weighted ? (num(kg) ?? base.loadKg) : null;
    save({ reps: r, loadKg: l && l > 0 ? l : null, rir: warm ? null : (num(rir) ?? base.rir), durationS: null });
  };

  const show = (v: number | null | undefined) => (v == null ? '–' : String(v));
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing[3], paddingVertical: 5,
      backgroundColor: done ? `${c.success}14` : live ? `${c.accent}10` : 'transparent', opacity: !done && !live ? 0.55 : 1,
    }}>
      <Col w={34}>
        {editing ? (
          <PressableScale haptic="tap" onPress={() => { close(); onUndo?.(); }} accessibilityRole="button" accessibilityLabel={onUndo ? `Remove set ${label}` : 'Cancel'} hitSlop={8}
            style={{ width: 26, height: 24, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={onUndo ? 'trash-outline' : 'close'} size={16} color={onUndo ? c.danger : c.textDim} />
          </PressableScale>
        ) : <View style={{ minWidth: 26, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: warm ? `${c.warning}22` : c.surfaceRaised }}>
          <Text variant="caption" color={warm ? c.warning : c.text} style={{ fontFamily: 'Inter_600SemiBold' }}>{label}</Text>
        </View>}
      </Col>
      <Col flex><Text variant="caption" muted numberOfLines={1}>{prev}</Text></Col>
      {timed ? (
        <Col w={64}>
          {done ? <Cell text={show(logged?.durationS)} /> : (
            <Field value={sec} onChange={setSec} placeholder={String(base.durationS ?? 30)} editable={live} label="Seconds" />
          )}
        </Col>
      ) : (
        <>
          {weighted ? (
            <Col w={58}>{done ? <Cell text={show(logged?.loadKg)} /> : <Field value={kg} onChange={setKg} placeholder={show(base.loadKg)} editable={live} decimal label="Weight in kg" />}</Col>
          ) : null}
          <Col w={50}>{done ? <Cell text={show(logged?.reps)} /> : <Field value={reps} onChange={setReps} placeholder={show(base.reps)} editable={live} label="Reps" />}</Col>
          <Col w={40}>{done ? <Cell text={warm ? '–' : show(logged?.rir)} /> : warm ? <Cell text="–" /> : <Field value={rir} onChange={setRir} placeholder={show(base.rir)} editable={live} label="Reps in reserve" />}</Col>
        </>
      )}
      <Col w={38}>
        <PressableScale haptic="none" onPress={done ? startEdit : log} disabled={!live && !done} accessibilityRole="button"
          accessibilityLabel={done ? `Set ${label} logged, edit` : editing ? `Save set ${label}` : `Log set ${label}`} accessibilityState={{ disabled: !live && !done, checked: done }}
          style={{ width: 34, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? c.success : live ? c.accent : c.surfaceRaised }}>
          <Icon name="checkmark" size={18} color={done ? '#07070B' : live ? '#FFFFFF' : c.textMuted} />
        </PressableScale>
      </Col>
    </View>
  );
}

function Cell({ text }: { text: string }) {
  return <Text variant="callout" style={{ fontFamily: 'Inter_600SemiBold' }}>{text}</Text>;
}

function Field({ value, onChange, placeholder, editable, decimal, label }: {
  value: string; onChange: (v: string) => void; placeholder: string; editable: boolean; decimal?: boolean; label: string;
}) {
  const { c } = useTheme();
  return (
    <TextInput
      value={value}
      onChangeText={(t) => onChange(t.replace(decimal ? /[^0-9.,]/g : /[^0-9]/g, '').slice(0, 6))}
      placeholder={placeholder}
      placeholderTextColor={c.textMuted}
      editable={editable}
      keyboardType={decimal ? 'decimal-pad' : 'number-pad'}
      returnKeyType="done"
      selectTextOnFocus
      accessibilityLabel={label}
      style={{
        width: '100%', height: 32, borderRadius: 8, textAlign: 'center', paddingVertical: 0,
        color: c.text, fontFamily: 'Inter_600SemiBold', fontSize: 15, backgroundColor: c.surfaceRaised,
      }}
    />
  );
}
