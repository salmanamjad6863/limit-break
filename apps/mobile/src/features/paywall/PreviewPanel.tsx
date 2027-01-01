import type { SubscriptionStatus } from '@lb/engine';
import { router } from 'expo-router';
import { useCelebrations } from '@/features/celebrations/store';
import { useTheme } from '@/theme';
import { Button, Card, Text } from '@/ui';
import { Chips } from '@/ui/form';
import { NO_SUBSCRIPTION, type Subscription } from './plans';
import { usePreview, type PreviewOutcome } from './preview';
import { enterWithOffer, openPaywall } from './useSubscription';

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const SAMPLES: Record<SubscriptionStatus, () => Subscription> = {
  free: () => NO_SUBSCRIPTION,
  trial: () => ({ status: 'trial', planId: 'annual', endsAt: inDays(1.5) }),
  active: () => ({ status: 'active', planId: 'monthly', endsAt: inDays(21) }),
  ending: () => ({ status: 'ending', planId: 'annual', endsAt: inDays(40) }),
  billingIssue: () => ({ status: 'billingIssue', planId: 'monthly', endsAt: inDays(-1) }),
  expired: () => ({ status: 'expired', planId: 'monthly', endsAt: inDays(-9) }),
};
const STATUS: { value: SubscriptionStatus; label: string }[] = [
  { value: 'free', label: 'Free' }, { value: 'trial', label: 'Trial ending' }, { value: 'active', label: 'Active' },
  { value: 'ending', label: 'Cancelled' }, { value: 'billingIssue', label: 'Payment failed' }, { value: 'expired', label: 'Expired' },
];
const OUTCOME: { value: PreviewOutcome; label: string }[] = [
  { value: 'purchased', label: 'Works' }, { value: 'pending', label: 'Needs approval' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'failed', label: 'Fails' },
];

/** Development builds only: switch the pretend store on and step through every state. */
export function PreviewPanel() {
  const { c } = useTheme();
  const p = usePreview();
  const enqueue = useCelebrations((s) => s.enqueue);
  if (!__DEV__) return null;
  return (
    <Card>
      <Text variant="label" color={c.warning}>Developer preview</Text>
      <Text variant="caption" muted>Only in development builds. Nothing is charged, and a reload turns it off.</Text>
      <Button size="md" variant="secondary" icon={p.on ? 'eye-off-outline' : 'eye-outline'} label={p.on ? 'Turn preview off' : 'Preview as if on sale'}
        onPress={() => p.set({ on: !p.on, subscription: NO_SUBSCRIPTION, outcome: 'purchased', pricesFail: false })} />
      {p.on ? (
        <>
          <Text variant="caption" dim>My plan</Text>
          <Chips options={STATUS} value={[p.subscription.status]} onToggle={(v) => p.set({ subscription: SAMPLES[v]() })} />
          <Text variant="caption" dim>Buying</Text>
          <Chips options={OUTCOME} value={[p.outcome]} onToggle={(v) => p.set({ outcome: v })} />
          <Text variant="caption" dim>Prices</Text>
          <Chips options={[{ value: 'ok', label: 'Load' }, { value: 'fail', label: 'Fail to load' }]} value={[p.pricesFail ? 'fail' : 'ok']} onToggle={(v) => p.set({ pricesFail: v === 'fail' })} />
          <Text variant="caption" dim>Open it from</Text>
          <Button size="md" variant="ghost" label="End of onboarding" onPress={enterWithOffer} />
          <Button size="md" variant="ghost" label="Level 10 celebration" onPress={() => enqueue([{ type: 'levelUp', from: 9, to: 10, ap: 3 }])} />
          <Button size="md" variant="ghost" label="Locked calorie target" onPress={() => openPaywall('feature', 'adaptiveTdee')} />
          <Button size="md" variant="ghost" label="Programs list, with locks" onPress={() => router.push('/programs')} />
        </>
      ) : null}
    </Card>
  );
}
