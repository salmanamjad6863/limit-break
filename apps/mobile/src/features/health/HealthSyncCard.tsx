import { useState } from 'react';
import { Switch, View } from 'react-native';
import { useNutritionActions, useNutritionSummary } from '@/features/nutrition';
import { useTheme } from '@/theme';
import { Button, Card, Text } from '@/ui';
import { health, healthName, healthStatusLabel, latestHealthWeight, setHealthSync, useHealthSync } from './index';

/** Settings card: connect Apple Health / Health Connect and pull the latest weight into the diary. */
export function HealthSyncCard() {
  const { c, spacing } = useTheme();
  const enabled = useHealthSync((s) => s.enabled);
  const { addWeighIn } = useNutritionActions();
  const last = useNutritionSummary().data?.weighIns?.at(-1);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = async (on: boolean) => {
    setBusy(true);
    const ok = await setHealthSync(on);
    setBusy(false);
    setNote(on && !ok ? `${healthName} access wasn’t granted. You can allow it in the phone’s settings.` : null);
  };

  const importWeight = async () => {
    setBusy(true);
    const w = await latestHealthWeight();
    setBusy(false);
    if (!w || w.kg < 30 || w.kg > 300) return setNote(`No recent weight found in ${healthName}.`);
    const localDate = new Date(w.at).toLocaleDateString('en-CA'); // YYYY-MM-DD in the phone's time zone
    if (last && last.date >= localDate && Math.abs(last.kg - w.kg) < 0.05) return setNote('Your diary already has this weigh-in.');
    addWeighIn.mutate({ weightKg: w.kg, localDate }, { onSuccess: () => setNote(`Added ${w.kg.toFixed(1)} kg from ${localDate}.`) });
  };

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="callout" style={{ fontFamily: 'Inter_600SemiBold' }}>{healthName}</Text>
          <Text variant="caption" muted>{healthStatusLabel()}</Text>
        </View>
        {health.available ? (
          <Switch value={enabled} onValueChange={(v) => void toggle(v)} disabled={busy} accessibilityLabel={`Sync with ${healthName}`} />
        ) : null}
      </View>
      {enabled ? (
        <View style={{ marginTop: spacing[3] }}>
          <Button variant="secondary" size="md" icon="scale-outline" label="Import latest weight" loading={busy || addWeighIn.isPending} onPress={() => void importWeight()} />
        </View>
      ) : null}
      {note ? <Text variant="caption" color={c.textMuted} style={{ marginTop: spacing[2] }}>{note}</Text> : null}
    </Card>
  );
}
