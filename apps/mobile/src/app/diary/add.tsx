import type { FoodDto, Meal } from '@lb/contracts';
import { dataColors } from '@lb/tokens';
import { router, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useState } from 'react';
import { View } from 'react-native';
import { MEALS, useFoodDraft, useFoodSearch, useGameDate, useNutritionActions } from '@/features/nutrition';
import { useTheme } from '@/theme';
import { Card, CardRow, Icon, PageList, PressableScale, ScreenHeader, Text } from '@/ui';
import { TextField } from '@/ui/form';

/** Add food: search (curated + yours, ranked by your history), barcode, quick add, custom food. */
export default function AddFood() {
  const { c, spacing, radius } = useTheme();
  const params = useLocalSearchParams<{ meal?: Meal; date?: string }>();
  const today = useGameDate();
  const draft = useFoodDraft();
  const meal = params.meal ?? draft.meal;
  const date = params.date ?? (draft.date || today);
  const [q, setQ] = useState('');
  const { foods, isLoading, offline } = useFoodSearch(q);
  const { addLog } = useNutritionActions();
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const mealLabel = MEALS.find((m) => m.id === meal)?.label ?? 'Food';

  // stable across keystrokes so memoized rows only re-render when their food changes
  const setDraft = draft.set;
  const pick = useCallback((food: FoodDto) => {
    setDraft({ food, meal, date, logId: null, grams: null, servingLabel: null });
    router.push('/diary/portion');
  }, [setDraft, meal, date]);
  // the + logs the serving shown on the row and stays here, so a whole meal goes in without leaving the list
  const logNow = addLog.mutate;
  const quickAdd = useCallback((food: FoodDto) => {
    const s = food.servings[0];
    logNow({ food, grams: s?.grams ?? 100, meal, servingLabel: s?.label ?? null, localDate: date });
    setAdded((a) => new Set(a).add(food.id));
  }, [logNow, meal, date]);
  const actions = [
    { icon: 'barcode-outline' as const, label: 'Scan', go: () => { draft.set({ meal, date }); router.push('/diary/scan'); } },
    { icon: 'flash-outline' as const, label: 'Quick add', go: () => { draft.set({ meal, date }); router.push('/diary/quick'); } },
    { icon: 'create-outline' as const, label: 'New food', go: () => { draft.set({ meal, date }); router.push('/diary/create'); } },
  ];
  const count = foods.length;
  const renderItem = useCallback(({ item, index }: { item: FoodDto; index: number }) => <FoodRow food={item} index={index} count={count} added={added.has(item.id)} onPick={pick} onAdd={quickAdd} />, [count, pick, added, quickAdd]);

  return (
    <PageList
      accent={c.mana}
      pageHeader={<ScreenHeader title={`Add to ${mealLabel}`} icon="close" />}
      data={foods}
      keyExtractor={foodKey}
      renderItem={renderItem}
      header={
        <>
          <TextField label="Search foods" placeholder="e.g. chicken, rice, roti, oats" value={q} onChangeText={setQ} autoFocus autoCorrect={false} returnKeyType="search" accessibilityLabel="Search foods" />
          <View style={{ flexDirection: 'row', gap: spacing[2] }}>
            {actions.map((a) => (
              <PressableScale key={a.label} haptic="tap" onPress={a.go} accessibilityRole="button" accessibilityLabel={a.label}
                style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: spacing[3], borderRadius: radius.md, backgroundColor: c.surfaceRaised, borderWidth: 1, borderColor: c.border }}>
                <Icon name={a.icon} size={20} color={c.mana} />
                <Text variant="caption">{a.label}</Text>
              </PressableScale>
            ))}
          </View>
          <Text variant="label" muted>{added.size ? `${added.size} added to ${mealLabel}` : q.trim() ? 'Results' : foods.length ? 'Your frequent foods' : 'Start typing to search'}</Text>
          {isLoading ? <Text dim>Searching…</Text> : null}
          {offline ? <Text variant="caption" muted>Can’t reach the server: showing built-in foods only.</Text> : null}
          {q.trim() && !isLoading && foods.length === 0 ? (
            <Card>
              <Text variant="callout">{`No match for “${q.trim()}”.`}</Text>
              <Text variant="caption" muted>Scan its barcode, use Quick add, or create it once and it’s yours forever.</Text>
            </Card>
          ) : null}
        </>
      }
    />
  );
}

const foodKey = (f: FoodDto) => f.id;

/** One search result; together the rows draw a single card. */
const FoodRow = memo(function FoodRow({ food: f, index, count, added, onPick, onAdd }: { food: FoodDto; index: number; count: number; added: boolean; onPick: (f: FoodDto) => void; onAdd: (f: FoodDto) => void }) {
  const { c, spacing } = useTheme();
  const s = f.servings[0];
  const per = s ? s.grams / 100 : 1;
  return (
    <CardRow index={index} count={count}>
      <View style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: index ? 1 : 0, borderColor: c.border }}>
        <PressableScale haptic="tap" onPress={() => onPick(f)} accessibilityRole="button" accessibilityLabel={f.name} accessibilityHint="Choose the amount" style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingVertical: spacing[3], paddingLeft: spacing[4] }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="callout" numberOfLines={1}>{f.name}</Text>
              <Text variant="caption" muted numberOfLines={1}>
                {`${Math.round(f.per100.kcal * per)} kcal · ${s ? s.label : '100 g'}${f.brand ? ` · ${f.brand}` : ''}${f.source === 'recipe' ? ' · home-cooked' : ''}`}
              </Text>
            </View>
            <Text variant="caption" color={dataColors.protein}>{`${Math.round(f.per100.protein * per)} g P`}</Text>
          </View>
        </PressableScale>
        <PressableScale haptic="tap" onPress={() => onAdd(f)} disabled={added} accessibilityRole="button" accessibilityState={{ disabled: added }}
          accessibilityLabel={added ? `${f.name} added` : `Add ${s ? s.label : '100 g'} of ${f.name}`}
          style={{ alignSelf: 'stretch', justifyContent: 'center', paddingLeft: spacing[3], paddingRight: spacing[4] }}>
          <Icon name={added ? 'checkmark-circle' : 'add-circle'} size={26} color={added ? c.success : c.mana} />
        </PressableScale>
      </View>
    </CardRow>
  );
});
