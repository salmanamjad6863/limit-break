import { achievementById, cosmetics } from '@lb/content';
import { crossesOfferLevel, describeTier, RANK_REWARDS, tierName, tierXp } from '@lb/engine';
import { rankColor } from '@lb/tokens';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ZoomIn } from 'react-native-reanimated';
import { openPaywall, useCanSell, useSubscription } from '@/features/paywall';
import { haptics } from '@/lib/haptics';
import { useTheme } from '@/theme';
import { Button, Text } from '@/ui';
import { AchievementBadge, ParticleBurst, RankEmblem, TIER_METAL } from '@/ui/fx';
import type { IconName } from '@/ui';
import { CountUp, GlitchText, TypewriterText } from '@/ui/motion';
import { useCelebrations, type Celebration } from './store';

function copyFor(c: Celebration): { kicker: string; headline: string; line: string; color?: string } {
  switch (c.type) {
    case 'levelUp':
      return { kicker: '[ SYSTEM ]', headline: 'LEVEL UP', line: `Ability Points +${c.ap}. Your limits have been rewritten.` };
    case 'rankUp':
    {
      const r = c.to === 'E' ? null : RANK_REWARDS[c.to];
      const looks = (r?.cosmetics ?? []).map((id) => cosmetics.find((x) => x.id === id)?.name).filter(Boolean);
      return {
        kicker: '[ PROMOTION ]', headline: `${c.to}-RANK`, color: rankColor[c.to],
        line: r
          ? `You have surpassed ${c.from}-Rank. Title: ${r.title} · +${r.essence.toLocaleString()} Essence${looks.length ? ` · Unlocked: ${looks.join(', ')}` : ''}`
          : `You have surpassed ${c.from}-Rank.`,
      };
    }
    case 'pr':
      return { kicker: '[ LIMIT BROKEN ]', headline: 'NEW RECORD', line: `Estimated max: ${Math.round(c.e1rmKg)} kg` };
    case 'title':
      return { kicker: '[ TITLE ACQUIRED ]', headline: c.titleId.toUpperCase(), line: 'A new title echoes through the System.' };
    case 'achievement': {
      const def = achievementById.get(c.achievementId);
      if (!def) return { kicker: '[ ACHIEVEMENT ]', headline: 'UNLOCKED', line: '' };
      const tier = tierName(def, c.tier);
      const title = def.tiers[c.tier]?.title;
      const looks = cosmetics.filter((x) => x.unlock?.achievement === def.id && x.unlock.tier === c.tier).map((x) => `${x.name} ${x.slot}`);
      return {
        kicker: def.hidden ? '[ HIDDEN ACHIEVEMENT ]' : `[ ${tier.toUpperCase()} ACHIEVEMENT ]`,
        headline: def.name.toUpperCase(),
        line: `${describeTier(def, c.tier)}. +${tierXp(def, c.tier)} XP${title ? ` · Title: ${title}` : ''}${looks.length ? ` · Unlocked: ${looks.join(', ')}` : ''}`,
        color: TIER_METAL[tier].light,
      };
    }
    case 'challengeComplete':
      return {
        kicker: '[ CHALLENGE CLEARED ]', headline: `${c.days} DAYS`,
        line: c.flawless ? `${c.name}: flawless. Not a single day missed.` : `${c.name}: complete. You kept going.`,
      };
  }
}

/** Mounted once in the root layout; plays the head of the celebration queue. */
export function CinematicOverlay() {
  const current = useCelebrations((s) => s.queue[0]);
  const dismiss = useCelebrations((s) => s.dismiss);
  const { width, height } = useWindowDimensions();
  const { c, spacing } = useTheme();
  const canSell = useCanSell();
  const plan = useSubscription().status;
  const [burst, setBurst] = useState(0);
  const [burstFor, setBurstFor] = useState<typeof current | null>(null);
  // a new celebration fires one particle burst (counted during render, not in the effect)
  if (current && current !== burstFor) {
    setBurstFor(current);
    setBurst((b) => b + 1);
  }

  useEffect(() => {
    if (current) haptics.levelUp();
  }, [current]);

  if (!current) return null;
  const copy = copyFor(current);
  const color = copy.color ?? c.accentGlow;
  const offer = canSell && plan === 'free' && current.type === 'levelUp' && crossesOfferLevel(current.from, current.to);

  return (
    <Animated.View
      entering={FadeIn.duration(220)}
      exiting={FadeOut.duration(260)}
      style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,4,10,0.88)', zIndex: 100 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Continue"
        onPress={dismiss}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing[6] }}>
        <ParticleBurst width={width} height={height} color={color} trigger={burst} />
        <Animated.View entering={ZoomIn.springify().damping(12).stiffness(140)} style={{ alignItems: 'center', gap: spacing[3] }}>
          {current.type === 'rankUp' ? <RankEmblem rank={current.to} size={200} /> : null}
          {current.type === 'achievement' && achievementById.get(current.achievementId) ? (
            <AchievementBadge size={160} icon={achievementById.get(current.achievementId)!.icon as IconName}
              tier={tierName(achievementById.get(current.achievementId)!, current.tier)} />
          ) : null}
          <Text variant="label" color={c.textDim}>{copy.kicker}</Text>
          <GlitchText variant="display" color={color} repeatEveryMs={2600} style={{ textAlign: 'center', textShadowColor: color, textShadowRadius: 24 }}>
            {copy.headline}
          </GlitchText>
          {current.type === 'levelUp' ? (
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing[3] }}>
              <Text variant="title" dim>{current.from}</Text>
              <Text variant="heading" color={c.textMuted}>→</Text>
              <CountUp variant="display" value={current.to} duration={700} delay={250} style={{ fontSize: 64, lineHeight: 70 }} color={color} />
            </View>
          ) : null}
          <TypewriterText variant="body" dim text={copy.line} delayMs={500} style={{ textAlign: 'center' }} />
        </Animated.View>
        <Animated.View entering={FadeIn.delay(1400)} style={{ position: 'absolute', bottom: spacing[16] }}>
          <Text variant="micro" color={c.textMuted}>TAP TO CONTINUE</Text>
        </Animated.View>
      </Pressable>
      {/* beside the full-screen button, not inside it, so screen readers can reach it */}
      {offer ? (
        <Animated.View entering={FadeIn.delay(1400)} pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: spacing[16] + spacing[8], alignItems: 'center' }}>
          <Button size="md" variant="secondary" icon="sparkles" label="See what Awakened adds" onPress={() => { dismiss(); openPaywall('level10'); }} />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
