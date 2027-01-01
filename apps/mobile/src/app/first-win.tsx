import type { MeResponse } from '@lb/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { firstGate, useFirstGate } from '@/features/onboarding/firstGate';
import { enterWithOffer, useCanSell } from '@/features/paywall';
import { progressionKeys, useMe } from '@/features/progression';
import { useQuests } from '@/features/quests';
import { useSession } from '@/features/session';
import { api, unwrap } from '@/lib/api';
import { haptics } from '@/lib/haptics';
import { requestNotificationPermission, scheduleDailyQuestReminder } from '@/lib/notifications';
import { useTheme } from '@/theme';
import { Appear, Button, Card, CountUp, GlitchText, Icon, Text, TypewriterText } from '@/ui';
import { ParticleBurst, RankEmblem, ScreenBackground } from '@/ui/fx';

/**
 * After the First Gate: the first win, then the two asks that land best right here (research: ask for
 * permissions and the account after the first value moment, not before it): streak reminders and,
 * for guests, saving the account.
 */
export default function FirstWin() {
  const { c, spacing } = useTheme();
  const result = useFirstGate((s) => s.result);
  const me = useMe().data;
  const quests = useQuests().data;
  const isGuest = useSession((s) => s.isGuest);
  const status = useSession((s) => s.status);
  const qc = useQueryClient();
  const [reminders, setReminders] = useState<'idle' | 'busy' | 'on' | 'denied'>(me?.notificationsOptIn ? 'on' : 'idle');

  // the optimistic quest cache knows right away; the server's answer brings the XP
  const completed = result?.status === 'done' ? result.completed : quests?.daily.status === 'COMPLETED';
  const xp = result?.status === 'done' ? result.xp : 0;
  const pending = result?.status === 'pending';
  // the server's streak once it has counted today; day 1 for a brand-new hunter
  const streak = Math.max(1, quests?.streak.current ?? 0);

  useEffect(() => {
    if (!completed) return;
    firstGate.markCleared();
    haptics.levelUp();
  }, [completed]);

  const enableReminders = async () => {
    setReminders('busy');
    const granted = await requestNotificationPermission();
    if (!granted) return setReminders('denied');
    const questTime = me?.questTime ?? '07:00';
    await scheduleDailyQuestReminder(questTime, me?.hunterName ?? 'Hunter').catch(() => {});
    if (status === 'signedIn') {
      try {
        const next = await unwrap<MeResponse>(await api.me.notifications.$put({ json: { notificationsOptIn: true, questTime } }));
        qc.setQueryData(progressionKeys.me(), next);
      } catch {
        // the reminder is scheduled on the device either way; the setting syncs next time it is saved
      }
    }
    setReminders('on');
  };

  const canSell = useCanSell();
  const enter = () => (completed && canSell ? enterWithOffer() : router.replace('/'));

  const slots = quests?.daily ? quests.daily.slots.length : 0;

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScreenBackground />
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: spacing[4], gap: spacing[4], justifyContent: 'center', maxWidth: 560, width: '100%', alignSelf: 'center' }}>
          <Appear index={0} style={{ alignItems: 'center', gap: spacing[2] }}>
            <View style={{ width: 220, height: 220, alignItems: 'center', justifyContent: 'center' }}>
              {completed ? <ParticleBurst width={220} height={220} color={c.accentGlow} trigger={1} /> : null}
              <RankEmblem rank="E" size={190} />
            </View>
            <TypewriterText variant="label" color={c.accentGlow} text={completed ? 'Gate cleared' : 'Gate opened'} />
            <GlitchText variant="title" repeatEveryMs={4000}>{completed ? 'Your first win' : 'Good start'}</GlitchText>
            {!completed ? (
              <Text dim style={{ textAlign: 'center' }}>
                {`Finish the rest of today's quest${slots ? ` (${slots} moves)` : ''} to start your streak.`}
              </Text>
            ) : null}
          </Appear>

          {completed ? (
            <Appear index={2} style={{ flexDirection: 'row', gap: spacing[3] }}>
              {pending || xp > 0 ? (
                <Card style={{ flex: 1, alignItems: 'center' }}>
                  <Icon name="sparkles" size={20} color={c.accentGlow} />
                  {pending ? <Text variant="headline" dim>…</Text> : <CountUp variant="headline" value={xp} format={(n) => `+${Math.round(n)}`} color={c.accentGlow} />}
                  <Text variant="micro" muted>XP</Text>
                </Card>
              ) : null}
              <Card style={{ flex: 1, alignItems: 'center' }}>
                <Icon name="flame" size={20} color={c.warning} />
                <Text variant="headline">{`Day ${streak}`}</Text>
                <Text variant="micro" muted>STREAK</Text>
              </Card>
            </Appear>
          ) : null}

          {reminders !== 'on' ? (
            <Appear index={3}>
              <Card tint={c.danger}>
                <Text variant="headline">Keep your streak alive</Text>
                <Text variant="callout" dim>
                  {`The System sends your Daily Quest at ${me?.questTime ?? '07:00'} and warns you before a streak breaks. Nothing else.`}
                </Text>
                {reminders === 'denied' ? (
                  <Text variant="caption" color={c.warning}>Notifications are off for LIMITBREAK. You can turn them on in your phone’s Settings.</Text>
                ) : (
                  <Button size="md" icon="notifications-outline" label="Turn on reminders" loading={reminders === 'busy'} onPress={enableReminders} />
                )}
              </Card>
            </Appear>
          ) : (
            <Appear index={3} style={{ flexDirection: 'row', gap: spacing[2], alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="checkmark-circle" size={18} color={c.success} />
              <Text variant="callout" dim>Reminders on</Text>
            </Appear>
          )}

          {isGuest ? (
            <Appear index={4}>
              <Card tint={c.accent}>
                <Text variant="headline">Save your progress</Text>
                <Text variant="callout" dim>Add your email so your rank, XP and streak stay with you on any phone.</Text>
                <Button size="md" variant="secondary" icon="mail-outline" label="Save with email" onPress={() => router.push('/sign-in?mode=save')} />
              </Card>
            </Appear>
          ) : null}

          <Appear index={5} style={{ gap: spacing[2] }}>
            {!completed && quests?.daily ? (
              <Button label="Finish the quest" icon="play" onPress={() => router.replace(`/workout/quest/${quests.daily.id}?first=1`)} />
            ) : null}
            <Button variant={completed ? 'primary' : 'ghost'} label={completed ? 'Enter the System' : 'Later'} onPress={enter} />
          </Appear>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
