import { daysLeft, planNotice } from '@lb/engine';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useTheme } from '@/theme';
import { Card, Icon, PressableScale, Text } from '@/ui';
import { longDate } from './plans';
import { openStoreSubscriptions, storeName, useSubscription } from './useSubscription';

/** Home: a failed payment, or a trial about to be charged. Nothing else about plans ever shows there. */
export function PlanNotice() {
  const { c, spacing } = useTheme();
  const sub = useSubscription();
  const notice = planNotice(sub, new Date());
  if (!notice) return null;
  const billing = notice === 'billingIssue';
  const title = billing ? 'Your payment didn’t go through' : `Your free trial ends ${longDate(sub.endsAt!)}`;
  const body = billing ? `Update your payment method in ${storeName} to keep Awakened.` : daysLeft(new Date(sub.endsAt!), new Date()) > 1 ? 'Your plan starts then. See the price, or cancel at least a day before.'
    // the stores want a day's notice, so the last day can't promise a free way out
    : 'Your plan starts then. See the price and your options.';
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={`${title}. ${body}`}
      onPress={billing ? openStoreSubscriptions : () => router.push('/settings/subscription')}>
      <Card tint={billing ? c.danger : c.accent}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
          <Icon name={billing ? 'card' : 'time'} size={22} color={billing ? c.danger : c.accentGlow} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="callout" style={{ fontFamily: 'Inter_600SemiBold' }}>{title}</Text>
            <Text variant="caption" dim>{body}</Text>
          </View>
          <Icon name="chevron-forward" size={16} color={c.textMuted} />
        </View>
      </Card>
    </PressableScale>
  );
}
