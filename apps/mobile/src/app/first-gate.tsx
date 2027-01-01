import { activeSlots } from '@lb/contracts';
import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMe } from '@/features/progression';
import { useQuests } from '@/features/quests';
import { exerciseName } from '@/features/training';
import { useTheme } from '@/theme';
import { Appear, Button, GlitchText, Icon, SystemWindow, Text, TypewriterText } from '@/ui';
import { RankEmblem, ScreenBackground } from '@/ui/fx';

const UNIT: Record<string, string> = { reps: 'reps', sec: 's', min: 'min' };

/**
 * The First Gate: straight after the Awakening, one short guided quest (today's Daily Quest, which also
 * exists on rest days as the Rest Ritual). Clearing it is the first win: XP, streak day 1, first achievement.
 */
export default function FirstGate() {
  const { c, spacing } = useTheme();
  const name = useMe().data?.hunterName ?? 'Hunter';
  const { data } = useQuests();
  const daily = data?.daily;
  const slots = daily ? activeSlots(daily) : [];
  const ritual = daily?.progress.option === 1;

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScreenBackground />
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: spacing[4], gap: spacing[5], justifyContent: 'center', maxWidth: 560, width: '100%', alignSelf: 'center' }}>
          <View style={{ alignItems: 'center' }}>
            <RankEmblem rank="E" size={170} />
          </View>
          <Appear index={0} style={{ alignItems: 'center', gap: spacing[2] }}>
            <TypewriterText variant="label" color={c.accentGlow} text="System message" />
            <GlitchText variant="title" repeatEveryMs={4200}>Your First Gate is open</GlitchText>
            <Text dim style={{ textAlign: 'center' }}>
              {`${name}, prove you are ready. About 5 minutes, no equipment, at your own pace.`}
            </Text>
          </Appear>

          <Appear index={2}>
            <SystemWindow title={ritual ? 'Gate · Rest Ritual' : 'Gate · E-Rank'} accent={c.danger} typeDelayMs={300}>
              {daily ? (
                slots.map((s) => (
                  <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text variant="callout">{exerciseName(s.exerciseId)}</Text>
                    <Text variant="headline" color={c.accentGlow}>{`${s.target} ${UNIT[s.unit] ?? s.unit}`}</Text>
                  </View>
                ))
              ) : (
                <Text dim>Opening the gate…</Text>
              )}
              <View style={{ flexDirection: 'row', gap: spacing[2], alignItems: 'center', marginTop: spacing[1] }}>
                <Icon name="gift-outline" size={16} color={c.accentGlow} />
                <Text variant="caption" muted style={{ flex: 1 }}>Clear it for XP, day 1 of your streak and your first achievement.</Text>
              </View>
            </SystemWindow>
          </Appear>

          <Appear index={4} style={{ gap: spacing[2] }}>
            <Button
              label="Enter the Gate"
              icon="play"
              disabled={!daily}
              onPress={() => daily && router.replace(`/workout/quest/${daily.id}?first=1`)}
            />
            <Button variant="ghost" label="Not now" onPress={() => router.replace('/')} />
          </Appear>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
