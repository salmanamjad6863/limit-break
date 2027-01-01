import { daysLeft, hasPremiumAccess } from '@lb/engine';
import { useState } from 'react';
import { View } from 'react-native';
import { openPaywall, openStoreSubscriptions, purchases, storeName, useCanSell, usePlans, useSubscription } from '@/features/paywall';
import { FREE_PERKS, PERKS, PLANNED } from '@/features/paywall/perks';
import { longDate, planName, planPrice, type Plan, type Subscription } from '@/features/paywall/plans';
import { PreviewPanel } from '@/features/paywall/PreviewPanel';
import { useTheme } from '@/theme';
import { Button, Card, Icon, Page, ScreenHeader, SectionHeader, Text, type IconName } from '@/ui';

/** What the plan is, in words: title, what happens next, and whether it needs attention. */
function describe(s: Subscription, plan: Plan | undefined, canSell: boolean): { kicker: string; title: string; body: string; alert?: boolean } {
  const date = s.endsAt ? longDate(s.endsAt) : '';
  const price = plan ? planPrice(plan) : 'the price you agreed to';
  const name = s.planId ? `Awakened · ${planName(s.planId)}` : 'Awakened';
  switch (s.status) {
    case 'trial': return { kicker: 'Free trial', title: name, body: `Free until ${date}, then ${price}.${s.endsAt && daysLeft(new Date(s.endsAt), new Date()) > 1 ? ' Cancel at least a day before and you pay nothing.' : ''}` };
    case 'active': return { kicker: 'Active', title: name, body: `Renews on ${date} for ${price}.` };
    case 'ending': return { kicker: 'Cancelled', title: name, body: `You keep everything in Awakened until ${date}. You won’t be charged again.` };
    case 'billingIssue': return { kicker: 'Payment failed', title: name, body: `Update your payment method in ${storeName} to keep Awakened. Nothing is lost in the meantime.`, alert: true };
    case 'expired': return { kicker: 'Current', title: 'Free', body: `Awakened ended on ${date}. Your logs, history and current program are all still here.` };
    default: return {
      kicker: 'Current', title: 'Free',
      body: canSell ? 'Quests, ranks, logging and guilds are all included.'
        : 'Everything in the app is open to you today. Awakened isn’t for sale yet; when it is, you’ll manage it here.',
    };
  }
}

/** Settings → Your plan: what you have, what happens next, and the store's own page to change or cancel it. */
export default function SubscriptionSettings() {
  const { c, spacing } = useTheme();
  const sub = useSubscription();
  const canSell = useCanSell();
  const { data: plans } = usePlans();
  const [restoring, setRestoring] = useState(false);
  const [restored, setRestored] = useState<string | null>(null);

  const premium = hasPremiumAccess(sub.status);
  const d = describe(sub, plans?.find((p) => p.id === sub.planId), canSell);

  const restore = async () => {
    setRestoring(true);
    setRestored(null);
    const r = await purchases.restore().catch(() => 'failed' as const);
    setRestoring(false);
    setRestored(r === 'restored' ? 'Your subscription is active.' : r === 'nothing' ? 'No earlier subscription was found on this store account.' : 'Couldn’t check your purchases. Try again in a moment.');
  };

  return (
    <Page header={<ScreenHeader title="Your plan" />}>
      <Card tint={d.alert ? c.danger : c.accent}>
        <Text variant="label" color={d.alert ? c.danger : c.accentGlow}>{d.kicker}</Text>
        <Text variant="title">{d.title}</Text>
        <Text variant="callout" dim>{d.body}</Text>
        {d.alert ? <Button size="md" icon="card-outline" label="Update payment" onPress={openStoreSubscriptions} /> : null}
        {canSell && !premium ? <Button size="md" icon="sparkles" label="See Awakened" onPress={() => openPaywall('settings')} /> : null}
      </Card>

      <SectionHeader title="Free, for everyone" />
      <Card>
        {FREE_PERKS.map((t) => <Line key={t} icon="checkmark" color={c.success} text={t} />)}
      </Card>

      <SectionHeader title={canSell ? 'Awakened' : 'Awakened (later)'} />
      <Card>
        {PERKS.map((p) => <Line key={p.key} icon={!canSell || premium ? 'checkmark' : 'lock-closed'} color={!canSell || premium ? c.success : c.textMuted} text={p.title} />)}
        {canSell ? null : PLANNED.map((t) => <Line key={t} icon="time-outline" color={c.textMuted} text={`${t} (planned)`} dim />)}
        <Text variant="caption" muted>XP, stats and rank are never sold.</Text>
      </Card>

      {canSell ? (
        <View style={{ gap: spacing[2] }}>
          <Button variant="secondary" size="md" icon="refresh-outline" label="Restore purchases" loading={restoring} onPress={() => void restore()} />
          {restored ? <Text variant="caption" dim accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>{restored}</Text> : null}
          {premium ? <Button variant="ghost" size="md" icon="open-outline" label="Change or cancel plan" onPress={openStoreSubscriptions} /> : null}
          {premium ? <Text variant="caption" muted style={{ textAlign: 'center' }}>{`Plans are changed and cancelled in ${storeName}.`}</Text> : null}
        </View>
      ) : null}

      {__DEV__ ? <PreviewPanel /> : null}
    </Page>
  );
}

function Line({ icon, color, text, dim }: { icon: IconName; color: string; text: string; dim?: boolean }) {
  const { spacing } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
      <Icon name={icon} size={16} color={color} />
      <Text variant="callout" dim={dim} style={{ flex: 1 }}>{text}</Text>
    </View>
  );
}
