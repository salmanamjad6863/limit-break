import type { FoodDto } from '@lb/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { MEALS, useFoodDraft, useNutritionActions } from '@/features/nutrition';
import { newId } from '@/lib/id';
import { useTheme } from '@/theme';
import { Button, Card, Page, ScreenHeader, Text } from '@/ui';
import { TextField } from '@/ui/form';

const n = (s: string) => Math.max(0, Number(s.replace(',', '.')) || 0);

/** Quick add: calories and macros straight in, when you know the numbers (restaurant label, coach plan). */
export default function QuickAdd() {
  const { c } = useTheme();
  const d = useFoodDraft();
  const { addLog } = useNutritionActions();
  const [name, setName] = useState('');
  const [kcal, setKcal] = useState('');
  const [p, setP] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');
  // lock the button the moment we stamp an id so a double-tap can't log twice
  const [locked, setLocked] = useState(false);
  const fromMacros = 4 * n(p) + 4 * n(carbs) + 9 * n(fat);
  const k = n(kcal) || Math.round(fromMacros);
  const mismatch = n(kcal) > 0 && fromMacros > 0 && Math.abs(n(kcal) - fromMacros) / n(kcal) > 0.15;
  const valid = k > 0 && k <= 5000 && n(p) <= 400 && n(carbs) <= 800 && n(fat) <= 400;

  const save = () => {
    if (locked || !valid) return;
    setLocked(true);
    // one entry = 100 "g", so per100 holds the entry's own numbers; a bigger entry weighs more to stay inside per-100 limits
    const parts = Math.max(1, Math.ceil(Math.max(k / 900, n(p) / 100, n(carbs) / 100, n(fat) / 100)));
    const per = (v: number) => v / parts;
    const grams = 100 * parts;
    const food: FoodDto = {
      id: `quick:${newId()}`, name: name.trim() || 'Quick add', per100: { kcal: per(k), protein: per(n(p)), carbs: per(n(carbs)), fat: per(n(fat)) },
      servings: [{ label: '1 entry', grams }], source: 'quick', verified: false, brand: null, barcode: null,
    };
    // shows in the diary right away (optimistic) and saves in the background
    addLog.mutate({ food, grams, meal: d.meal, servingLabel: 'Quick add', localDate: d.date });
    router.dismissTo('/nutrition');
  };

  return (
    <Page accent={c.mana} header={<ScreenHeader title={`Quick add · ${MEALS.find((m) => m.id === d.meal)?.label ?? ''}`} />}
      footer={<Button label="Add" icon="checkmark" disabled={!valid || locked} loading={addLog.isPending || locked} onPress={save} />}>
      <TextField label="Name (optional)" placeholder="e.g. Restaurant burger" value={name} onChangeText={setName} maxLength={120} />
      <TextField label="Calories (kcal)" placeholder={fromMacros ? `${Math.round(fromMacros)} from macros` : '0'} value={kcal} onChangeText={setKcal} keyboardType="number-pad" />
      <TextField label="Protein (g)" value={p} onChangeText={setP} keyboardType="decimal-pad" />
      <TextField label="Carbs (g)" value={carbs} onChangeText={setCarbs} keyboardType="decimal-pad" />
      <TextField label="Fat (g)" value={fat} onChangeText={setFat} keyboardType="decimal-pad" />
      {mismatch ? (
        <Card tint={c.warning}>
          <Text variant="callout">{`Macros add up to ${Math.round(fromMacros)} kcal, not ${n(kcal)}.`}</Text>
          <Text variant="caption" muted>Double-check the label (alcohol and fiber explain small gaps).</Text>
        </Card>
      ) : null}
      {!valid && k > 0 ? <Text variant="caption" color={c.warning}>One entry can hold up to 5,000 kcal, 400 g protein, 800 g carbs and 400 g fat.</Text> : null}
    </Page>
  );
}
