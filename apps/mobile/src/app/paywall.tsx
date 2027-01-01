import type { FeatureKey } from '@lb/contracts';
import { hasPremiumAccess, TRIAL_REMINDER_DAYS, yearlySavingPct } from '@lb/engine';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { purchases, useCanSell, usePlans, useSubscription, type PaywallFrom } from '@/features/paywall';
import { AwakenedMark } from '@/features/paywall/AwakenedMark';
import { PERKS } from '@/features/paywall/perks';
import { usePreview } from '@/features/paywall/preview';
import { PlanCard } from '@/features/paywall/PlanCard';
import { longDate, planPrice, type Plan, type PlanId } from '@/features/paywall/plans';
import { TrialTimeline } from '@/features/paywall/TrialTimeline';
import { track } from '@/lib/analytics';
import { env } from '@/lib/env';
import { haptics } from '@/lib/haptics';
import { requestNotificationPermission, scheduleTrialReminder } from '@/lib/notifications';
import { useTheme } from '@/theme';
import { Appear, Button, Card, GlitchText, Icon, LoadState, Page, PressableScale, ScreenHeader, Text } from '@/ui';
import { ParticleBurst } from '@/ui/fx';

const HEADLINE: Record<Exclude<PaywallFrom, 'feature'>, string> = {
  onboarding: 'Train fully awakened',
  level10: 'Level 10. Ready for more?',
  settings: 'Train fully awakened',
};

const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** The pricing screen (SYSTEMS.md §7.6). Always closable at once; never opens during a workout. */
export default function Paywall() {
  const params = useLocalSearchParams<{ from?: PaywallFrom; feature?: FeatureKey }>();
  const from = params.from ?? 'settings';
  const canSell = useCanSell();
  const sub = useSubscription();
  // what was bought here: keeps the thank-you on screen once the plan turns active
  const [bought, setBought] = useState<Plan | null>(null);
  useEffect(() => {
    if (canSell) track({ event: 'paywall_viewed', from });
  }, [canSell, from]);

  if (bought) return <Welcome plan={bought} />;
  // nothing is for sale, or already subscribed: the plan page says so
  if (!canSell || hasPremiumAccess(sub.status)) return <Redirect href="/settings/subscription" />;
  return <Offer from={from} feature={params.feature} onBought={setBought} />;
}

type Notice = { tone: 'info' | 'error'; text: string };

function Offer({ from, feature, onBought }: { from: PaywallFrom; feature?: FeatureKey; onBought: (p: Plan) => void }) {
  const { c, spacing } = useTheme();
  const { data: plans, isError, refetch } = usePlans();
  const [picked, setPicked] = useState<PlanId>('annual');
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [now] = useState(() => new Date());

  const plan = plans?.find((p) => p.id === picked) ?? plans?.[0];
  const monthly = plans?.find((p) => p.id === 'monthly');
  const asked = PERKS.find((p) => p.key === feature);
  // the feature that was tapped comes first
  const perks = asked ? [asked, ...PERKS.filter((p) => p !== asked)] : PERKS;
  const headline = from === 'feature' ? (asked?.headline ?? HEADLINE.settings) : HEADLINE[from];

  const buy = async () => {
    if (!plan || busy) return;
    setBusy('buy');
    setNotice(null);
    const result = await purchases.buy(plan).catch(() => 'failed' as const);
    setBusy(null);
    track({ event: 'purchase_finished', plan: plan.id, result });
    if (result === 'purchased') return onBought(plan);
    if (result === 'pending') setNotice({ tone: 'info', text: 'Waiting for approval. Awakened opens by itself once the payment is approved.' });
    if (result === 'failed') setNotice({ tone: 'error', text: 'The purchase didn’t go through. Check your connection and payment method, then try again.' });
  };

  const restore = async () => {
    if (busy) return;
    setBusy('restore');
    setNotice(null);
    const result = await purchases.restore().catch(() => 'failed' as const);
    setBusy(null);
    if (result === 'nothing') setNotice({ tone: 'info', text: 'No earlier subscription was found on this store account.' });
    if (result === 'failed') setNotice({ tone: 'error', text: 'Couldn’t check your purchases. Try again in a moment.' });
  };

  const terms = plan
    ? `${plan.trialDays ? `${plan.trialDays} days free, then ` : ''}${planPrice(plan)}. Renews automatically until you cancel.`
    : null;

  return (
    <Page
      header={<ScreenHeader icon="close" onBack={close} right={
        <TextLink label={busy === 'restore' ? 'Checking…' : 'Restore'} hint="Restore purchases" onPress={() => void restore()} />
      } />}
      footer={
        <>
          {notice ? (
            <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', gap: spacing[2], alignItems: 'center' }}>
              <Icon name={notice.tone === 'error' ? 'alert-circle' : 'information-circle'} size={18} color={notice.tone === 'error' ? c.danger : c.accentGlow} />
              <Text variant="caption" style={{ flex: 1 }}>{notice.text}</Text>
            </View>
          ) : null}
          {plan ? (
            <>
              <Button label={plan.trialDays ? `Start ${plan.trialDays}-day free trial` : 'Subscribe'} loading={busy === 'buy'} disabled={busy === 'restore'} onPress={() => void buy()} />
              <Text variant="caption" dim style={{ textAlign: 'center' }}>{terms}</Text>
            </>
          ) : null}
          {from === 'onboarding' ? <Button size="md" variant="ghost" label="Continue free" disabled={busy === 'buy'} onPress={close} /> : null}
          {env.termsUrl || env.privacyUrl ? (
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing[5] }}>
              {env.termsUrl ? <TextLink label="Terms" onPress={() => void Linking.openURL(env.termsUrl)} /> : null}
              {env.privacyUrl ? <TextLink label="Privacy" onPress={() => void Linking.openURL(env.privacyUrl)} /> : null}
            </View>
          ) : null}
        </>
      }>
      <Appear index={0} style={{ alignItems: 'center', gap: spacing[1] }}>
        <AwakenedMark size={76} />
        <Text variant="label" color={c.accentGlow}>LIMITBREAK Awakened</Text>
        <Text variant="title" accessibilityRole="header" style={{ textAlign: 'center' }}>{headline}</Text>
      </Appear>

      <Appear index={1} style={{ gap: spacing[3] }}>
        {perks.map((p) => (
          <View key={p.key} style={{ flexDirection: 'row', gap: spacing[3] }}>
            <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${c.accent}26` }}>
              <Icon name={p.icon} size={20} color={c.accentGlow} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="callout" style={{ fontFamily: 'Inter_600SemiBold' }}>{p.title}</Text>
              <Text variant="caption" dim>{p.body}</Text>
            </View>
          </View>
        ))}
      </Appear>

      {plans ? (
        <Appear index={2} style={{ gap: spacing[3] }}>
          <View accessibilityRole="radiogroup" style={{ gap: spacing[3] }}>
            {plans.map((p) => (
              <PlanCard key={p.id} plan={p} selected={p.id === plan?.id} disabled={!!busy}
                savingPct={p.id === 'annual' && monthly ? yearlySavingPct(monthly.price, p.price) : 0}
                onSelect={() => { setPicked(p.id); setNotice(null); }} />
            ))}
          </View>
          {plan?.trialDays ? <Card><TrialTimeline plan={plan} now={now} /></Card> : null}
        </Appear>
      ) : (
        <LoadState failed={isError} what="the prices" onRetry={() => void refetch()} />
      )}

      <Text variant="caption" muted style={{ textAlign: 'center' }}>
        Quests, ranks, workout and food logging, and guilds stay free. XP, stats and rank are never sold.
      </Text>
    </Page>
  );
}

function Welcome({ plan }: { plan: Plan }) {
  const { c, spacing } = useTheme();
  const sub = useSubscription();
  const preview = usePreview().on;
  const [reminder, setReminder] = useState<'idle' | 'busy' | 'on' | 'denied'>('idle');
  const trial = plan.trialDays > 0;
  useEffect(() => {
    haptics.levelUp();
  }, []);

  const remind = async () => {
    setReminder('busy');
    // the preview only asks: a pretend trial must not send a real "you'll be charged" message days later
    const on = preview ? await requestNotificationPermission().catch(() => false)
      : !!sub.endsAt && (await scheduleTrialReminder(sub.endsAt, planPrice(plan)).catch(() => false));
    setReminder(on ? 'on' : 'denied');
  };

  return (
    <Page scroll={false} footer={
      <>
        {trial && (reminder === 'idle' || reminder === 'busy') ? <Button variant="secondary" icon="notifications-outline" label="Remind me before it ends" loading={reminder === 'busy'} onPress={() => void remind()} /> : null}
        <Button label="Continue" onPress={close} />
      </>
    }>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[3] }}>
        <View style={{ width: 260, height: 260, alignItems: 'center', justifyContent: 'center' }}>
          <ParticleBurst width={260} height={260} radius={105} color={c.accentGlow} trigger={1} />
          <AwakenedMark size={150} />
        </View>
        <GlitchText variant="title" repeatEveryMs={4000}>You are Awakened</GlitchText>
        <Text dim style={{ textAlign: 'center' }}>
          {trial && sub.endsAt ? `Free until ${longDate(sub.endsAt)}, then ${planPrice(plan)}. Manage or cancel it from Settings.` : 'Everything in Awakened is open. Manage it any time in Settings.'}
        </Text>
        {reminder === 'on' ? (
          <View style={{ flexDirection: 'row', gap: spacing[2], alignItems: 'center' }}>
            <Icon name="checkmark-circle" size={18} color={c.success} />
            <Text variant="callout" dim>{`We’ll remind you ${TRIAL_REMINDER_DAYS} days before`}</Text>
          </View>
        ) : null}
        {reminder === 'denied' ? (
          <Text variant="caption" color={c.warning} style={{ textAlign: 'center' }}>Notifications are off for LIMITBREAK. You can turn them on in your phone’s Settings.</Text>
        ) : null}
      </View>
    </Page>
  );
}

function TextLink({ label, hint, onPress }: { label: string; hint?: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressableScale haptic="tap" onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={hint ?? label} style={{ paddingVertical: 6, paddingHorizontal: 4 }}>
      <Text variant="caption" color={c.textDim}>{label}</Text>
    </PressableScale>
  );
}
