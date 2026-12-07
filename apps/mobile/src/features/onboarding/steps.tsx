import { heroes } from '@lb/content';
import { useState, type ComponentType } from 'react';
import { Linking, View } from 'react-native';
import { CONSENT_VERSION } from '@lb/contracts';
import { router } from 'expo-router';
import { useSession } from '@/features/session/store';
import { env } from '@/lib/env';
import { useTheme } from '@/theme';
import { Appear, Button, GlitchText, Icon, PressableScale, SystemWindow, Text, TypewriterText } from '@/ui';
import { Chips, OptionCard, Segmented, Stepper, TextField } from '@/ui/form';
import { HeroEmblem } from '@/ui/fx';
import {
  CLASSES, EQUIPMENT, EXPERIENCE, FULL_GYM, GOALS, HEALTH_QUESTIONS, INJURIES, LOCATIONS,
} from './options';
import { useOnboarding, type Draft } from './store';

export interface StepDef {
  id: string;
  kicker: string;
  title: string;
  /** Can the user continue? */
  valid: (d: Draft) => boolean;
  /** Full-bleed steps hide the header/progress and render their own CTA. */
  fullBleed?: boolean;
  /** Optional steps show a Skip button. */
  skippable?: boolean;
  onSkip?: () => void;
  Component: ComponentType<{ next: () => void }>;
}

const useDraft = () => useOnboarding((s) => s.draft);
const useSet = () => useOnboarding((s) => s.set);

/* ---------- 1. Cold open ---------- */
function ColdOpen({ next }: { next: () => void }) {
  const { c, spacing } = useTheme();
  const isGuest = useSession((s) => s.isGuest);
  return (
    <View style={{ flex: 1, justifyContent: 'center', gap: spacing[6] }}>
      <Appear index={0}>
        <TypewriterText variant="label" color={c.accentGlow} text="System message" />
      </Appear>
      <Appear index={2}>
        <GlitchText variant="display" repeatEveryMs={3200}>You have been chosen.</GlitchText>
      </Appear>
      <Appear index={4}>
        <TypewriterText
          variant="body"
          dim
          delayMs={900}
          text="The System has detected untapped potential. Training will be required. Growth is guaranteed only to those who endure."
        />
      </Appear>
      <Appear index={7}>
        <TypewriterText variant="heading" color={c.accentGlow} delayMs={3400} text="Do you accept?" />
      </Appear>
      <Appear index={9} style={{ gap: spacing[3] }}>
        <Button label="Accept" onPress={next} />
        <Text variant="caption" muted style={{ textAlign: 'center' }}>
          There is no decline button.
        </Text>
        {isGuest ? (
          <Button variant="ghost" label="I already have an account" onPress={() => router.push('/sign-in?mode=signin')} />
        ) : null}
      </Appear>
    </View>
  );
}

/* ---------- 2. Identity ---------- */
function Identity() {
  const { spacing } = useTheme();
  const d = useDraft();
  const set = useSet();
  return (
    <View style={{ gap: spacing[5] }}>
      <TextField
        label="Hunter name"
        value={d.hunterName ?? ''}
        onChangeText={(t) => set({ hunterName: t })}
        placeholder="Your name"
        maxLength={20}
        autoCapitalize="words"
        autoCorrect={false}
      />
      <Text variant="label" dim>Choose your hero</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3], justifyContent: 'space-between' }}>
        {heroes.map((h) => {
          const on = d.heroId === h.id;
          return (
            <PressableScale
              key={h.id}
              haptic="tap"
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${h.name}, ${h.epithet}`}
              onPress={() => set({ heroId: h.id, heroClass: h.heroClass })}
              style={{
                width: '47%', alignItems: 'center', paddingVertical: spacing[3], borderRadius: 16,
                borderWidth: 1.5, borderColor: on ? h.accent : 'rgba(255,255,255,0.07)', backgroundColor: on ? `${h.accent}14` : '#121219',
              }}>
              <HeroEmblem size={96} color={h.accent} initial={h.name.charAt(0)} />
              <Text variant="heading" style={{ marginTop: spacing[1] }}>{h.name}</Text>
              <Text variant="caption" color={h.accent}>{h.epithet}</Text>
            </PressableScale>
          );
        })}
      </View>
      {d.heroId ? (
        <Appear style={{ gap: spacing[2] }}>
          <Text variant="label" dim>Your path</Text>
          <Chips options={CLASSES.map((x) => ({ value: x.value, label: x.title }))} value={d.heroClass ? [d.heroClass] : []}
            onToggle={(v) => set({ heroClass: v })} />
          <Text variant="caption" muted>{CLASSES.find((x) => x.value === d.heroClass)?.subtitle ?? 'Pick the training style that fits you.'}</Text>
        </Appear>
      ) : null}
    </View>
  );
}

/* ---------- 3–4. Single-choice lists ---------- */
function choiceStep<K extends keyof Draft>(key: K, options: { value: string; title: string; subtitle: string }[]) {
  return function Choice() {
    const { spacing } = useTheme();
    const d = useDraft();
    const set = useSet();
    return (
      <View style={{ gap: spacing[3] }}>
        {options.map((o, i) => (
          <Appear key={o.value} index={i}>
            <OptionCard
              title={o.title}
              subtitle={o.subtitle}
              selected={d[key] === o.value}
              onPress={() => set({ [key]: o.value } as Draft)}
            />
          </Appear>
        ))}
      </View>
    );
  };
}

/* ---------- 5. Location + equipment ---------- */
function Location() {
  const { spacing } = useTheme();
  const d = useDraft();
  const set = useSet();
  const toggle = (v: string) =>
    set({ equipment: d.equipment?.includes(v) ? d.equipment.filter((x) => x !== v) : [...(d.equipment ?? []), v] });
  return (
    <View style={{ gap: spacing[3] }}>
      {LOCATIONS.map((o) => (
        <OptionCard
          key={o.value}
          title={o.title}
          subtitle={o.subtitle}
          selected={d.location === o.value}
          onPress={() => set({ location: o.value, equipment: o.value === 'GYM' ? FULL_GYM : d.equipment })}
        />
      ))}
      {d.location ? (
        <Appear style={{ gap: spacing[3], marginTop: spacing[2] }}>
          <Text variant="label" dim>Your equipment</Text>
          <Chips options={EQUIPMENT} value={d.equipment ?? []} onToggle={toggle} />
          <Text variant="caption" muted>Nothing selected means bodyweight only. That is enough to start.</Text>
        </Appear>
      ) : null}
    </View>
  );
}

/* ---------- 6. Schedule ---------- */
function Schedule() {
  const { spacing } = useTheme();
  const d = useDraft();
  const set = useSet();
  const [h, m] = (d.questTime ?? '07:00').split(':').map(Number) as [number, number];
  const minutesOfDay = h * 60 + m;
  const fmt = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  return (
    <View style={{ gap: spacing[3] }}>
      <Stepper label="Training days per week" value={d.daysPerWeek ?? 4} min={2} max={6} onChange={(v) => set({ daysPerWeek: v })} unit="DAYS" />
      <Text variant="label" dim>Session length</Text>
      <Segmented
        options={[15, 30, 45, 60, 75].map((v) => ({ value: String(v), label: `${v}m` }))}
        value={String(d.sessionMinutes ?? 45)}
        onChange={(v) => set({ sessionMinutes: Number(v) as Draft['sessionMinutes'] })}
      />
      <Stepper
        label="Daily Quest arrives at"
        value={minutesOfDay}
        min={5 * 60}
        max={22 * 60}
        step={15}
        format={fmt}
        onChange={(v) => set({ questTime: fmt(v) })}
      />
    </View>
  );
}

/* ---------- Body: empty fields, so nobody keeps a made-up default by accident ---------- */
function NumberField({ label, unit, value, onChange, decimals = false }: {
  label: string; unit: string; value: number | undefined; onChange: (v: number | undefined) => void; decimals?: boolean;
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  return (
    <View style={{ flex: 1 }}>
      <TextField
        label={`${label} (${unit})`}
        value={text}
        placeholder="—"
        keyboardType={decimals ? 'decimal-pad' : 'number-pad'}
        maxLength={5}
        onChangeText={(t) => {
          const clean = t.replace(',', '.').replace(decimals ? /[^0-9.]/g : /[^0-9]/g, '');
          setText(clean);
          const n = Number(clean);
          onChange(clean && Number.isFinite(n) ? n : undefined);
        }}
      />
    </View>
  );
}

const LB = 0.45359237;
export const bodyValid = (d: Draft) =>
  !!d.sex && d.ageYears != null && d.ageYears >= 13 && d.ageYears <= 90
  && d.heightCm != null && d.heightCm >= 120 && d.heightCm <= 230
  && d.weightKg != null && d.weightKg >= 30 && d.weightKg <= 300;

function Body() {
  const { c, spacing } = useTheme();
  const d = useDraft();
  const set = useSet();
  const units = useOnboarding((s) => s.units);
  const setUnits = useOnboarding((s) => s.setUnits);
  const imperial = units === 'imperial';
  const totalIn = d.heightCm != null ? Math.round(d.heightCm / 2.54) : undefined;
  const [ft, setFt] = useState<number | undefined>(totalIn != null ? Math.floor(totalIn / 12) : undefined);
  const [inch, setInch] = useState<number | undefined>(totalIn != null ? totalIn % 12 : undefined);
  const setImperialHeight = (f: number | undefined, i: number | undefined) => {
    setFt(f);
    setInch(i);
    set({ heightCm: f != null ? Math.round((f * 12 + (i ?? 0)) * 2.54) : undefined });
  };
  const outOfRange = (v: number | undefined, min: number, max: number) => v != null && (v < min || v > max);
  return (
    <View style={{ gap: spacing[3] }}>
      <Segmented
        options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]}
        value={d.sex}
        onChange={(v) => set({ sex: v })}
      />
      <Text variant="caption" muted>Used only for calorie math and fitness norms.</Text>
      <Segmented
        options={[{ value: 'metric', label: 'Metric' }, { value: 'imperial', label: 'Imperial' }]}
        value={units}
        onChange={(v) => setUnits(v)}
      />
      <NumberField label="Age" unit="years" value={d.ageYears} onChange={(v) => set({ ageYears: v })} />
      {imperial ? (
        <View key="imperial" style={{ gap: spacing[3] }}>
          <View style={{ flexDirection: 'row', gap: spacing[3] }}>
            <NumberField label="Height" unit="ft" value={ft} onChange={(v) => setImperialHeight(v, inch)} />
            <NumberField label="" unit="in" value={inch} onChange={(v) => setImperialHeight(ft, v)} />
          </View>
          <NumberField label="Weight" unit="lb" value={d.weightKg != null ? Math.round(d.weightKg / LB) : undefined}
            onChange={(v) => set({ weightKg: v != null ? Math.round(v * LB * 10) / 10 : undefined })} />
        </View>
      ) : (
        <View key="metric" style={{ flexDirection: 'row', gap: spacing[3] }}>
          <NumberField label="Height" unit="cm" value={d.heightCm} onChange={(v) => set({ heightCm: v })} />
          <NumberField label="Weight" unit="kg" value={d.weightKg} decimals onChange={(v) => set({ weightKg: v })} />
        </View>
      )}
      <NumberField label="Body fat, optional" unit="%" value={d.bodyFatPct ?? undefined}
        onChange={(v) => set({ bodyFatPct: v != null && v >= 3 && v <= 60 ? v : null })} />
      {outOfRange(d.ageYears, 13, 90) ? <Text variant="caption" color={c.danger}>Age must be between 13 and 90.</Text> : null}
      {outOfRange(d.heightCm, 120, 230) ? <Text variant="caption" color={c.danger}>Height must be between 120 and 230 cm (3′11″–7′6″).</Text> : null}
      {outOfRange(d.weightKg, 30, 300) ? <Text variant="caption" color={c.danger}>Weight must be between 30 and 300 kg (66–660 lb).</Text> : null}
      {d.ageYears != null && d.ageYears >= 13 && d.ageYears < 18 ? (
        <Text variant="caption" color={c.mana}>Under 18: targets stay at maintenance or growth, never a deficit.</Text>
      ) : null}
    </View>
  );
}

/* ---------- Consent (GDPR Art. 9 explicit consent for health data) ---------- */
function Consent() {
  const d = useDraft();
  const set = useSet();
  const on = d.consentVersion === CONSENT_VERSION;
  return <ConsentTerms checked={on} onToggle={() => set({ consentVersion: on ? undefined : CONSENT_VERSION })} />;
}

/** The consent text + checkbox, shared by onboarding and the re-consent screen after a policy change. */
export function ConsentTerms({ checked: on, onToggle }: { checked: boolean; onToggle: () => void }) {
  const { c, spacing } = useTheme();
  const link = (label: string, url: string) =>
    url ? (
      <PressableScale haptic="tap" onPress={() => Linking.openURL(url)} accessibilityRole="link" accessibilityLabel={label}>
        <Text variant="callout" color={c.accentGlow}>{label}</Text>
      </PressableScale>
    ) : null;
  return (
    <View style={{ gap: spacing[3] }}>
      <Text dim>The System uses details about your body and health so your plan is safe and accurate. That’s sensitive data, so here’s the deal:</Text>
      {[
        'It’s used only to build your training and nutrition plan.',
        'It’s never sold and never used for ads.',
        'Export or delete everything any time in your profile.',
      ].map((t) => (
        <View key={t} style={{ flexDirection: 'row', gap: spacing[2] }}>
          <Icon name="shield-checkmark-outline" size={18} color={c.success} />
          <Text variant="callout" style={{ flex: 1 }}>{t}</Text>
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: spacing[4] }}>
        {link('Privacy Policy', env.privacyUrl)}
        {link('Terms of Use', env.termsUrl)}
      </View>
      <PressableScale haptic="tap" onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
        style={{ flexDirection: 'row', gap: spacing[3], alignItems: 'center', padding: spacing[3], borderRadius: 12, borderWidth: 1.5, borderColor: on ? c.accent : c.border, backgroundColor: on ? `${c.accent}1A` : c.surface }}>
        <Icon name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? c.accentGlow : c.textMuted} />
        <Text variant="callout" style={{ flex: 1 }}>I agree to the Terms and Privacy Policy, and consent to LIMITBREAK processing my health and fitness data to provide the app.</Text>
      </PressableScale>
    </View>
  );
}

/* ---------- 10. Health screen ---------- */
function Health() {
  const { c, spacing } = useTheme();
  const d = useDraft();
  const set = useSet();
  const [answers, setAnswers] = useState<boolean[]>(() => HEALTH_QUESTIONS.map(() => false));
  const toggle = (i: number) => {
    const next = answers.map((a, j) => (j === i ? !a : a));
    setAnswers(next);
    set({ parqAnyYes: next.some(Boolean) });
  };
  const toggleInjury = (v: string) =>
    set({ injuries: d.injuries?.includes(v) ? d.injuries.filter((x) => x !== v) : [...(d.injuries ?? []), v] });
  return (
    <View style={{ gap: spacing[3] }}>
      <Text dim>Tap any statement that applies to you.</Text>
      {HEALTH_QUESTIONS.map((q, i) => (
        <PressableScale
          key={q}
          haptic="tap"
          onPress={() => toggle(i)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: answers[i] }}
          style={{
            flexDirection: 'row', gap: spacing[3], alignItems: 'center', padding: spacing[3], borderRadius: 12,
            borderWidth: 1, borderColor: answers[i] ? c.danger : c.border, backgroundColor: answers[i] ? `${c.danger}1A` : c.surface,
          }}>
          <Icon name={answers[i] ? 'checkbox' : 'square-outline'} size={20} color={answers[i] ? c.danger : c.textMuted} />
          <Text variant="callout" style={{ flex: 1 }}>{q}</Text>
        </PressableScale>
      ))}
      {d.parqAnyYes ? (
        <SystemWindow title="Caution" accent={c.danger} glow={false}>
          <Text>Please check with a doctor before starting a new training program. The System will keep intensity conservative.</Text>
        </SystemWindow>
      ) : null}
      <Text variant="label" dim style={{ marginTop: spacing[2] }}>Any injuries to protect?</Text>
      <Chips options={INJURIES} value={d.injuries ?? []} onToggle={toggleInjury} accent={c.danger} />
    </View>
  );
}

/**
 * Only what the first workout needs. Daily movement, nutrition and the strength assessment moved to the
 * "Finish setup" card on Home (first week), and notifications are asked after the first quest is cleared.
 */
export const STEPS: StepDef[] = [
  { id: 'cold-open', kicker: 'SYSTEM', title: '', fullBleed: true, valid: () => true, Component: ColdOpen },
  { id: 'identity', kicker: 'IDENTITY', title: 'Who are you, Hunter?', valid: (d) => (d.hunterName?.trim().length ?? 0) >= 2 && !!d.heroId && !!d.heroClass, Component: Identity },
  { id: 'goal', kicker: 'OBJECTIVE', title: 'What do you seek?', valid: (d) => !!d.goal, Component: choiceStep('goal', GOALS) },
  { id: 'experience', kicker: 'EXPERIENCE', title: 'How long have you trained?', valid: (d) => !!d.experience, Component: choiceStep('experience', EXPERIENCE) },
  { id: 'location', kicker: 'BATTLEGROUND', title: 'Where will you train?', valid: (d) => !!d.location, Component: Location },
  { id: 'schedule', kicker: 'SCHEDULE', title: 'When can you train?', valid: () => true, Component: Schedule },
  { id: 'consent', kicker: 'YOUR DATA', title: 'Your data stays yours', valid: (d) => d.consentVersion === CONSENT_VERSION, Component: Consent },
  { id: 'body', kicker: 'VITALS', title: 'Your body, measured', valid: bodyValid, Component: Body },
  { id: 'health', kicker: 'SAFETY CHECK', title: 'Before we begin', valid: () => true, Component: Health },
];
