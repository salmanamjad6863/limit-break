import { cosmeticById } from '@lb/content';
import { levelProgress, RANK_REQUIREMENTS, RANK_REWARDS, RANKS, type Rank } from '@lb/engine';
import { rankColor } from '@lb/tokens';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useCelebrations } from '@/features/celebrations/store';
import { useMe } from '@/features/progression';
import { useTheme } from '@/theme';
import { Bar, Button, Card, Icon, LoadState, Page, Pill, ScreenHeader, Text } from '@/ui';
import { FrameRing, RankEmblem, type FrameStyle } from '@/ui/fx';
import { Appear } from '@/ui/motion';

const EPITHET: Record<Rank, string> = { E: 'Awakened', D: 'Hunter', C: 'Veteran', B: 'Elite', A: 'Vanguard', S: 'Sovereign' };

/**
 * Rank Road: every rank from E to S with its animated emblem, what it takes to get there and
 * everything it unlocks (title, Essence, frames, auras). Your rank and the next one animate.
 */
export default function RankRoad() {
  const { c, spacing } = useTheme();
  const { data: me, failed, refetch } = useMe();
  const enqueue = useCelebrations((s) => s.enqueue);
  if (!me?.state) return <Page header={<ScreenHeader title="Rank Road" />}><LoadState failed={failed} onRetry={() => void refetch()} what="your rank" /></Page>;

  const rank = me.state.rank as Rank;
  const at = RANKS.indexOf(rank);
  const next = RANKS[at + 1] ?? null;
  const level = levelProgress(me.state.xp).level;
  const nextReq = next && next !== 'E' ? RANK_REQUIREMENTS[next] : null;

  return (
    <Page accent={rankColor[rank]} header={<ScreenHeader title="Rank Road" />}>
      <Appear index={0}>
        <Card tint={rankColor[rank]}>
          <View style={{ alignItems: 'center', gap: spacing[2] }}>
            <RankEmblem rank={rank} size={180} />
            <Text variant="title">{`${rank}-Rank · ${EPITHET[rank]}`}</Text>
            {next && nextReq ? (
              <View style={{ alignSelf: 'stretch', gap: 6 }}>
                <Bar ratio={Math.min(1, level / nextReq.level)} height={6} color={rankColor[next]} />
                <Text variant="caption" muted style={{ textAlign: 'center' }}>
                  {level >= nextReq.level ? `${next}-Rank trial unlocked. Prove it.` : `Level ${level} of ${nextReq.level} for the ${next}-Rank trial`}
                </Text>
                {level >= nextReq.level ? <Button size="md" label={`Take the ${next}-Rank trial`} onPress={() => router.push('/trial')} /> : null}
              </View>
            ) : (
              <Text variant="caption" color={rankColor.S}>The highest rank. Few hunters ever stand here.</Text>
            )}
          </View>
        </Card>
      </Appear>

      {RANKS.map((r, i) => {
        const reached = i <= at;
        const isNext = r === next;
        const color = rankColor[r];
        const req = r === 'E' ? null : RANK_REQUIREMENTS[r];
        const reward = r === 'E' ? null : RANK_REWARDS[r];
        const looks = (reward?.cosmetics ?? []).map((id) => cosmeticById.get(id)).filter((x) => !!x);
        return (
          <Appear key={r} index={i + 1}>
            <Card tint={reached || isNext ? color : undefined}>
              <View style={{ flexDirection: 'row', gap: spacing[3], alignItems: 'center', opacity: reached || isNext ? 1 : 0.7 }}>
                <RankEmblem rank={r} size={88} animated={r === rank || isNext} />
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text variant="headline" color={reached || isNext ? c.text : c.textDim}>{`${r}-Rank`}</Text>
                    {r === rank ? <Pill label="You" color={color} />
                      : reached ? <Icon name="checkmark-circle" size={18} color={c.success} />
                      : isNext ? <Pill label="Next" color={c.accentGlow} />
                      : <Icon name="lock-closed" size={16} color={c.textMuted} />}
                  </View>
                  <Text variant="caption" color={color}>{EPITHET[r]}</Text>
                  <Text variant="micro" muted>{req ? `Level ${req.level} · trial score ${req.composite}+ · every test ${req.minEvent}+` : 'Every hunter starts here'}</Text>
                </View>
              </View>

              {reward ? (
                <View style={{ gap: spacing[2], marginTop: spacing[3], paddingTop: spacing[3], borderTopWidth: 1, borderColor: c.border }}>
                  <Text variant="micro" muted>{reached ? 'UNLOCKED' : 'UNLOCKS'}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}>
                    <Pill icon="ribbon-outline" label={`Title: ${reward.title}`} color={color} />
                    <Pill icon="diamond-outline" label={`+${reward.essence.toLocaleString()} Essence`} color={c.accentGlow} />
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] }}>
                    {looks.map((x) => (
                      <View key={x.id} style={{ alignItems: 'center', gap: 4, width: 84 }}>
                        {x.slot === 'frame' && x.style && x.colors ? (
                          // FrameRing draws absolutely: give it a box of its own so it can't sit on the label
                          <View style={{ width: 52, height: 52 }}>
                            <FrameRing style={x.style as FrameStyle} colors={x.colors as [string, string]} size={52} />
                          </View>
                        ) : (
                          <View style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center',
                            backgroundColor: `${x.colors?.[0] ?? color}26`, borderWidth: 1.5, borderColor: x.colors?.[0] ?? color }}>
                            <Icon name="sparkles" size={20} color={x.colors?.[0] ?? color} />
                          </View>
                        )}
                        <Text variant="micro" numberOfLines={2} style={{ textAlign: 'center' }}>{x.name}</Text>
                        <Text variant="micro" muted>{x.slot}</Text>
                      </View>
                    ))}
                  </View>
                  <Text variant="caption" muted>{reward.perk}</Text>
                </View>
              ) : null}
            </Card>
          </Appear>
        );
      })}

      {__DEV__ ? (
        <Card>
          <Text variant="micro" muted>DEV · preview the promotion ceremony</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}>
            {RANKS.slice(1).map((r, i) => (
              <Button key={r} size="md" variant="secondary" label={`${r}-Rank`}
                onPress={() => enqueue([{ type: 'rankUp', from: RANKS[i]!, to: r }])} />
            ))}
          </View>
        </Card>
      ) : null}
    </Page>
  );
}
