import { trialDates } from '@lb/engine';
import { View } from 'react-native';
import { useTheme } from '@/theme';
import { Icon, Text, type IconName } from '@/ui';
import { longDate, money, type Plan } from './plans';

/** What happens on which day of the free trial, so the first charge is never a surprise. */
export function TrialTimeline({ plan, now }: { plan: Plan; now: Date }) {
  const { c, spacing } = useTheme();
  const t = trialDates(now, plan.trialDays);
  const steps: { icon: IconName; color: string; title: string; body: string }[] = [
    { icon: 'lock-open', color: c.accentGlow, title: 'Today', body: 'Everything in Awakened opens. You pay nothing.' },
    { icon: 'notifications', color: c.warning, title: longDate(t.remindAt), body: 'A reminder that your trial is ending, if you turn it on.' },
    { icon: 'card', color: c.textDim, title: longDate(t.endsAt), body: `${money(plan.price, plan.currency)} is charged for the year. Cancel at least a day before and you pay nothing.` },
  ];
  return (
    <View>
      {steps.map((s, i) => (
        <View key={s.title} accessible accessibilityLabel={`${s.title}: ${s.body}`} style={{ flexDirection: 'row', gap: spacing[3] }}>
          <View style={{ alignItems: 'center', width: 32 }}>
            <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: `${s.color}22` }}>
              <Icon name={s.icon} size={16} color={s.color} />
            </View>
            {i < steps.length - 1 ? <View style={{ flex: 1, width: 2, backgroundColor: c.borderStrong }} /> : null}
          </View>
          <View style={{ flex: 1, paddingTop: 5, paddingBottom: i < steps.length - 1 ? spacing[4] : 0 }}>
            <Text variant="callout" style={{ fontFamily: 'Inter_600SemiBold' }}>{s.title}</Text>
            <Text variant="caption" dim>{s.body}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}
