import { View } from 'react-native';
import { useTheme } from '@/theme';
import { Icon, PressableScale, Text } from '@/ui';
import { money, planName, planPeriod, type Plan } from './plans';

/**
 * One plan. The amount actually charged is the largest text; the per-month figure and the trial stay smaller
 * (App Store guideline 3.1.2).
 */
export function PlanCard({ plan, selected, savingPct, onSelect, disabled }: {
  plan: Plan; selected: boolean; savingPct: number; onSelect: () => void; disabled?: boolean;
}) {
  const { c, radius, spacing } = useTheme();
  const price = money(plan.price, plan.currency);
  const period = planPeriod(plan.id);
  const note = plan.id === 'annual' ? `About ${money(plan.price / 12, plan.currency)} a month` : 'Pay month by month';
  const trial = plan.trialDays ? `${plan.trialDays} days free first` : null;
  return (
    <PressableScale
      haptic="tap" onPress={onSelect} disabled={disabled}
      accessibilityRole="radio" accessibilityState={{ selected, disabled }}
      accessibilityLabel={[planName(plan.id), `${price} a ${period}`, note, trial, savingPct ? `Save ${savingPct} percent` : null].filter(Boolean).join(', ')}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3], borderRadius: radius.lg,
        borderWidth: 1.5, borderColor: selected ? c.accent : c.border, backgroundColor: selected ? `${c.accent}1F` : c.surface,
      }}>
      <Icon name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={selected ? c.accentGlow : c.textMuted} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing[2] }}>
          <Text variant="heading">{planName(plan.id)}</Text>
          {savingPct ? (
            <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: `${c.success}22` }}>
              <Text variant="micro" color={c.success} style={{ fontFamily: 'Inter_600SemiBold' }}>{`Save ${savingPct}%`}</Text>
            </View>
          ) : null}
        </View>
        {trial ? <Text variant="caption" dim>{trial}</Text> : null}
        <Text variant="caption" dim>{note}</Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text variant="headline">{price}</Text>
        <Text variant="caption" dim>{`a ${period}`}</Text>
      </View>
    </PressableScale>
  );
}
