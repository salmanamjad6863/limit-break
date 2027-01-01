import { useState } from 'react';
import { View } from 'react-native';
import { useGameDate } from '@/features/nutrition';
import { useMeasurements, useUpsertMeasurement } from '@/features/depth';
import { loadFailed } from '@/lib/query';
import { useTheme } from '@/theme';
import { Button, Card, LoadState, Page, ScreenHeader, SectionHeader, Text } from '@/ui';
import { TextField } from '@/ui/form';

/** Empty = not measured today; anything else has to be a number the server accepts. */
function parseCm(s: string, min: number, max: number): { cm?: number; error?: string } {
  if (!s.trim()) return {};
  const n = Math.round(Number(s.replace(',', '.')) * 10) / 10;
  return n >= min && n <= max ? { cm: n } : { error: `Enter ${min} to ${max} cm.` };
}

/** Private tape measurements (SYSTEMS.md §6.2). Weight stays on the nutrition weigh-in screen. */
export default function MeasurementsScreen() {
  const { c, spacing } = useTheme();
  const today = useGameDate();
  const query = useMeasurements();
  const { data } = query;
  const save = useUpsertMeasurement();
  const [waist, setWaist] = useState('');
  const [chest, setChest] = useState('');
  const [arm, setArm] = useState('');
  const [hip, setHip] = useState('');

  const fields = [
    { key: 'waistCm', label: 'Waist (cm)', hint: 'e.g. 82', value: waist, set: setWaist, ...parseCm(waist, 30, 250) },
    { key: 'chestCm', label: 'Chest (cm)', hint: 'optional', value: chest, set: setChest, ...parseCm(chest, 40, 250) },
    { key: 'armCm', label: 'Arm (cm)', hint: 'optional', value: arm, set: setArm, ...parseCm(arm, 10, 80) },
    { key: 'hipCm', label: 'Hip (cm)', hint: 'optional', value: hip, set: setHip, ...parseCm(hip, 40, 250) },
  ] as const;
  const valid = fields.some((f) => f.cm != null) && !fields.some((f) => f.error);

  const rows = [...(data?.measurements ?? [])].reverse().slice(0, 20);

  return (
    <Page header={<ScreenHeader title="Measurements" />}>
      <Card>
        <Text variant="callout" dim>Same spot, same tension, same time of day. These never leave your private vault.</Text>
        {fields.map((f) => (
          <View key={f.key} style={{ gap: spacing[1] }}>
            <TextField label={f.label} placeholder={f.hint} value={f.value} onChangeText={f.set} keyboardType="decimal-pad" maxLength={6} />
            {f.error ? <Text variant="caption" color={c.warning}>{f.error}</Text> : null}
          </View>
        ))}
        <Button
          size="md"
          icon="checkmark"
          label="Save today’s tape"
          disabled={!valid}
          loading={save.isPending}
          onPress={() =>
            save.mutate(
              {
                localDate: today,
                ...Object.fromEntries(fields.filter((f) => f.cm != null).map((f) => [f.key, f.cm])),
              },
              { onSuccess: () => { setWaist(''); setChest(''); setArm(''); setHip(''); } },
            )
          }
        />
        {save.isError ? <Text variant="caption" color={c.warning}>Couldn’t save. Check your connection and try again.</Text> : null}
      </Card>

      {!data && query.isEnabled ? <LoadState list failed={loadFailed(query)} onRetry={() => void query.refetch()} what="your measurements" /> : null}
      {rows.length ? <SectionHeader title="History" /> : null}
      {rows.length ? (
        <Card padded={false}>
          {rows.map((m, i) => (
            <View key={m.id} style={{ paddingVertical: spacing[3], paddingHorizontal: spacing[4], borderTopWidth: i ? 1 : 0, borderColor: c.border, gap: 2 }}>
              <Text variant="callout">{new Date(`${m.localDate}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</Text>
              <Text variant="caption" muted>
                {[
                  m.waistCm != null ? `Waist ${m.waistCm} cm` : null,
                  m.chestCm != null ? `Chest ${m.chestCm} cm` : null,
                  m.armCm != null ? `Arm ${m.armCm} cm` : null,
                  m.hipCm != null ? `Hip ${m.hipCm} cm` : null,
                  m.weightKg != null ? `Weight ${m.weightKg} kg` : null,
                ].filter(Boolean).join(' · ') || '—'}
              </Text>
            </View>
          ))}
        </Card>
      ) : data || !query.isEnabled ? (
        <Text variant="caption" muted>No measurements yet.</Text>
      ) : null}
    </Page>
  );
}
