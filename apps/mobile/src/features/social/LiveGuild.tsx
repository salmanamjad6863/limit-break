/**
 * Live Guild / Friends / League panel for the Community tab (SYSTEMS.md §5.6).
 */
import type { GuildDto } from '@lb/contracts';
import { GUILD_FOUNDER_RANK, RANK_REQUIREMENTS, rankAtLeast } from '@lb/engine';
import { useCommunityMe } from '@/features/community/api';
import { Avatar } from '@/features/community/Avatar';
import { heroColor } from '@/features/community/PostCard';
import { useMe } from '@/features/progression';
import { ApiError } from '@/lib/api';
import { useAchievements } from '@/features/achievements';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Share, View } from 'react-native';
import { useSession } from '@/features/session';
import { useTheme } from '@/theme';
import { Appear, Bar, Button, Card, Icon, PressableScale, SectionHeader, SkeletonBlock, SkeletonCard, SkeletonPulse, SkeletonStack, Text } from '@/ui';
import { TextField } from '@/ui/form';
import {
  useConversations, useCreateDuel, useCreateGuild, useDuels, useFriends, useGiftShield, useHunterLicense, useJoinGuild, useLeague,
  useLeaveGuild, useMyGuild, useOpenGuilds, useRaid, useRespondDuel,
} from './api';

export function LiveGuild() {
  const isGuest = useSession((s) => s.isGuest);
  if (isGuest) {
    return (
      <Appear index={2}>
        <Card>
          <Text variant="headline">Guilds & friends</Text>
          <Text variant="callout" dim>Save your account to join a guild, run weekly raids, duel friends and climb leagues.</Text>
          <Button size="md" label="Save your progress" onPress={() => router.push('/sign-in?mode=save')} />
        </Card>
      </Appear>
    );
  }
  return (
    <>
      <ModLink />
      <RaidBlock />
      <FriendsBlock />
      <DuelsBlock />
      <LeagueBlock />
      <LicenseBlock />
    </>
  );
}

/** Messages, in the Community header: one tap from every pane, with how many are unread. */
export function InboxButton() {
  const { c } = useTheme();
  const isGuest = useSession((s) => s.isGuest);
  const inbox = useConversations();
  const unread = (inbox.data?.conversations ?? []).reduce((n, x) => n + x.unread, 0);
  if (isGuest) return null;
  return (
    <PressableScale haptic="tap" onPress={() => router.push('/social/messages')} accessibilityRole="button"
      accessibilityLabel={unread ? `Messages, ${unread} unread` : 'Messages'}
      style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surfaceRaised, borderWidth: 1, borderColor: c.border }}>
      <Icon name="chatbubbles-outline" size={20} color={c.text} />
      {unread ? (
        <View style={{ position: 'absolute', top: -4, right: -4, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent }}>
          <Text variant="micro" color="#FFFFFF" style={{ fontFamily: 'Inter_700Bold' }}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}

function ModLink() {
  const me = useCommunityMe();
  if (!me.data?.isModerator) return null;
  return (
    <Appear index={1} style={{ flexDirection: 'row' }}>
      <Button size="md" variant="ghost" icon="shield-checkmark-outline" label="Mod queue" onPress={() => router.push('/community/moderation')} />
    </Appear>
  );
}

const shareCode = (g: GuildDto) => Share.share({ message: `Join my guild "${g.name}" on LIMITBREAK. Code: ${g.code}` });

/** No guild yet: join an open one or use a code (any rank), or found your own (from GUILD_FOUNDER_RANK). */
function FindGuild() {
  const { c, spacing } = useTheme();
  const rank = useMe().data?.state?.rank;
  const canFound = rankAtLeast(rank, GUILD_FOUNDER_RANK);
  const open = useOpenGuilds(true);
  const create = useCreateGuild();
  const join = useJoinGuild();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const guilds = open.data?.guilds.slice(0, 5) ?? [];
  const error = (e: Error | null) => (e ? <Text variant="caption" color={c.warning}>{sentence(e.message)}</Text> : null);

  return (
    <Appear index={2} style={{ gap: spacing[3] }}>
      <SectionHeader title="Find a guild" />
      <Card>
        <Text variant="callout" dim>Train with up to 20 hunters, chat, and take down a raid boss every week.</Text>
        {guilds.map((g) => (
          <View key={g.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
            <Icon name="shield" size={20} color="#F5C451" />
            <View style={{ flex: 1 }}>
              <Text variant="heading" numberOfLines={1}>{g.name}</Text>
              <Text variant="caption" dim>{`${g.memberCount}/20 hunters`}</Text>
            </View>
            <Button size="md" variant="secondary" label="Join" loading={join.isPending && join.variables === g.code} disabled={join.isPending} onPress={() => join.mutate(g.code)} />
          </View>
        ))}
        <TextField label="Have a code?" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={12} placeholder="ABCD12" />
        <Button variant="secondary" size="md" label="Join with code" loading={join.isPending && join.variables === code.trim()} disabled={code.trim().length < 4 || join.isPending}
          onPress={() => join.mutate(code.trim())} />
        {error(join.error)}
      </Card>

      <SectionHeader title="Found a guild" />
      {canFound ? (
        <Card>
          <Text variant="callout" dim>You lead it: invite hunters with a code. Open guilds also show to hunters looking for one.</Text>
          <TextField label="Guild name" value={name} onChangeText={setName} maxLength={32} placeholder="Shadow Pavilion" />
          <Button size="md" label="Create guild" loading={create.isPending} disabled={name.trim().length < 3}
            onPress={() => create.mutate({ name: name.trim(), isPublic: true })} />
          {error(create.error)}
        </Card>
      ) : (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
            <Icon name="lock-closed" size={20} color={c.textMuted} />
            <View style={{ flex: 1 }}>
              <Text variant="heading">{`Unlocks at ${GUILD_FOUNDER_RANK}-Rank`}</Text>
              <Text variant="caption" dim>{`Reach level ${RANK_REQUIREMENTS[GUILD_FOUNDER_RANK as 'D'].level} and pass the ${GUILD_FOUNDER_RANK}-Rank Trial to lead your own guild.`}</Text>
            </View>
          </View>
          <Button size="md" variant="secondary" label="See the Rank Road" onPress={() => router.push('/ranks')} />
        </Card>
      )}
    </Appear>
  );
}

function RaidBlock() {
  const { c, spacing } = useTheme();
  const mine = useMyGuild();
  const guild = mine.data?.guild ?? null;
  const raid = useRaid(guild?.id);
  const leave = useLeaveGuild();
  const profile = useCommunityMe();

  if (mine.isLoading) return (
    <SkeletonStack gap={spacing[3]}>
      <SkeletonPulse><SkeletonBlock width="40%" height={16} /></SkeletonPulse>
      <SkeletonCard icon lines={1} height={10} />
    </SkeletonStack>
  );
  // a failed load is not "no guild": don't offer to join another one
  if (mine.isError && !mine.data) return (
    <Card>
      <Text variant="headline">Couldn’t load your guild</Text>
      <Button variant="secondary" size="md" icon="refresh" label="Try again" loading={mine.isFetching} onPress={() => void mine.refetch()} />
    </Card>
  );

  // Guilds need a public hunter handle: send the user to pick one instead of failing on Create.
  if (!guild && profile.data && !profile.data.handle) {
    return (
      <Appear index={2} style={{ gap: spacing[3] }}>
        <SectionHeader title="Your guild" />
        <Card>
          <Text variant="headline">Pick your hunter handle first</Text>
          <Text variant="callout" dim>Guild members see your handle, never your real name. Choose one to join a guild.</Text>
          <Button size="md" icon="at-outline" label="Choose a handle" onPress={() => router.push('/community/handle')} />
        </Card>
      </Appear>
    );
  }

  if (!guild) return <FindGuild />;

  const r = raid.data;
  const hpLeft = r ? Math.max(0, 1 - r.damageTotal / Math.max(1, r.bossHp)) : 0;
  const confirmLeave = () => Alert.alert(
    `Leave ${guild.name}?`,
    guild.memberCount <= 1 ? 'You’re the only hunter here, so the guild and its chat will be deleted.'
      : guild.myRole === 'leader' ? 'Leadership passes to the longest-standing member. You’ll need the code to come back.'
      : 'You’ll need the code to come back.',
    [
      { text: 'Stay', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => leave.mutate(guild.id) },
    ],
  );

  return (
    <Appear index={2} style={{ gap: spacing[3] }}>
      <SectionHeader title={guild.name} action="Invite" onAction={() => void shareCode(guild)} />
      <Card tint="#F5C451">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
          <View style={{ width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F5C45122' }}>
            <Icon name="shield" size={22} color="#F5C451" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="heading">{r?.cleared ? 'Raid cleared' : 'Weekly raid'}</Text>
            <Text variant="caption" dim>
              {r
                ? `${Math.round(hpLeft * 100)}% HP left · ${guild.memberCount}/20 · code ${guild.code}`
                : raid.isError ? 'Couldn’t load the raid. Pull down to refresh.' : 'Opening this week’s raid…'}
            </Text>
          </View>
        </View>
        {r ? (
          <>
            <Bar ratio={1 - hpLeft} height={8} color="#F5C451" delayMs={200} />
            {r.contributions.slice(0, 8).map((m, i) => (
              <PressableScale key={m.user.userId} haptic="tap" onPress={() => router.push(`/community/hunter/${m.user.handle}`)} accessibilityRole="button" style={{ gap: spacing[2] }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing[3] }}>
                  <Text variant="callout" numberOfLines={1} style={{ flex: 1 }}>@{m.user.handle}</Text>
                  <Text variant="callout" dim>{`${Math.round(m.contribution * 100)}% of usual week`}</Text>
                </View>
                <Bar ratio={Math.min(1, m.contribution / 1.2)} height={5} color={i === 0 ? '#3DDC97' : '#A893FF'} delayMs={300 + i * 60} />
              </PressableScale>
            ))}
          </>
        ) : null}
        <Button size="md" icon="chatbubble-outline" label="Guild chat" onPress={() => router.push(`/social/guild/${guild.id}/chat`)} />
        <Button variant="ghost" size="md" label="Leave guild" loading={leave.isPending} onPress={confirmLeave} />
        {leave.error ? <Text variant="caption" color={c.warning}>{sentence(leave.error.message)}</Text> : null}
      </Card>
    </Appear>
  );
}

function FriendsBlock() {
  const { c, spacing } = useTheme();
  const friends = useFriends();
  const gift = useGiftShield();
  const duels = useDuels().data?.duels ?? [];
  const duel = useCreateDuel();
  const dueling = (id: string) => duels.some((d) => (d.status === 'pending' || d.status === 'active') && (d.opponent.userId === id || d.challenger.userId === id));
  const list = friends.data?.friends ?? [];
  if (!friends.data) return null; // loading or offline: don't claim there are no friends
  return (
    <Appear index={3} style={{ gap: spacing[3] }}>
      <SectionHeader title="Friend streaks" />
      {list.length === 0 ? (
        <Card><Text variant="callout" dim>Mutual follows become friends. Complete the Daily Quest together to build a shared streak.</Text></Card>
      ) : list.map((f) => (
        <Card key={f.friend.userId}>
          <PressableScale haptic="tap" onPress={() => router.push(`/community/hunter/${f.friend.handle}`)} accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
            <Avatar handle={f.friend.handle} color={heroColor(f.friend)} rank={f.friend.rank} photoUrl={f.friend.photoUrl} />
            <View style={{ flex: 1 }}>
              <Text variant="heading" numberOfLines={1}>@{f.friend.handle}</Text>
              <Text variant="caption" dim>{`Streak ${f.current} · best ${f.longest}`}</Text>
            </View>
          </PressableScale>
          <View style={{ flexDirection: 'row', gap: spacing[2] }}>
            <Button size="md" variant="secondary" label={f.giftedThisMonth ? 'Gifted' : 'Gift shield'}
              disabled={f.giftedThisMonth || gift.isPending}
              onPress={() => gift.mutate(f.friend.userId)} />
            <Button size="md" variant="secondary" label={dueling(f.friend.userId) ? 'In a duel' : 'Duel'} disabled={dueling(f.friend.userId) || duel.isPending}
              onPress={() => duel.mutate(f.friend.userId)} />
          </View>
        </Card>
      ))}
      {duel.error ? <Text variant="caption" color={c.warning}>{sentence(duel.error.message)}</Text> : null}
    </Appear>
  );
}

function DuelsBlock() {
  const { spacing } = useTheme();
  const duels = useDuels();
  const respond = useRespondDuel();
  const list = duels.data?.duels ?? [];
  if (!duels.data) return null;
  return (
    <Appear index={4} style={{ gap: spacing[3] }}>
      <SectionHeader title="Duels" />
      {list.length === 0 ? (
        <Card><Text variant="callout" dim>Tap Duel on a friend for a 7-day XP duel. Score is effort vs your own baseline — beginners can win.</Text></Card>
      ) : list.slice(0, 5).map((d) => {
        const peer = d.mine === 'challenger' ? d.opponent : d.challenger;
        const myScore = d.mine === 'challenger' ? d.challengerScore : d.opponentScore;
        const theirScore = d.mine === 'challenger' ? d.opponentScore : d.challengerScore;
        return (
          <Card key={d.id}>
            <Text variant="heading">vs @{peer.handle}</Text>
            <Text variant="caption" dim>{`${d.status} · you ${myScore.toFixed(2)} · them ${theirScore.toFixed(2)}`}</Text>
            {d.status === 'pending' && d.mine === 'opponent' ? (
              <View style={{ flexDirection: 'row', gap: spacing[2] }}>
                <Button size="md" label="Accept" onPress={() => respond.mutate({ id: d.id, accept: true })} />
                <Button size="md" variant="ghost" label="Decline" onPress={() => respond.mutate({ id: d.id, accept: false })} />
              </View>
            ) : null}
          </Card>
        );
      })}
    </Appear>
  );
}

function LeagueBlock() {
  const { spacing } = useTheme();
  const league = useLeague();
  if (league.error instanceof ApiError && league.error.status === 403) {
    return (
      <Appear index={5}>
        <Card><Text variant="callout" dim>Leagues need a public profile and age 18+. Make your profile public in community settings.</Text></Card>
      </Appear>
    );
  }
  const L = league.data;
  if (!L) return null;
  return (
    <Appear index={5} style={{ gap: spacing[3] }}>
      <SectionHeader title={`${L.tier} league`} />
      <Card>
        <Text variant="caption" dim>{`Top ${L.promoteThrough} promote · bottom from #${L.demoteFrom} demote · your place ${L.myPlace ?? '—'}`}</Text>
        {L.members.slice(0, 10).map((m) => (
          <View key={m.user.userId} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
            <Text variant="callout">{`${m.place ?? '—'}  @${m.user.handle}${m.mine ? ' (you)' : ''}`}</Text>
            <Text variant="callout" dim>{`${m.xp} XP`}</Text>
          </View>
        ))}
      </Card>
    </Appear>
  );
}

function LicenseBlock() {
  const { c, spacing, radius } = useTheme();
  const license = useHunterLicense();
  const title = useAchievements().data?.equippedTitle ?? null;
  const L = license.data;
  if (!L) return null;
  return (
    <Appear index={6} style={{ gap: spacing[3] }}>
      <SectionHeader title="Hunter License" />
      <Card tint={c.accent}>
        <Text variant="headline">@{L.handle}</Text>
        {title ? <Text variant="caption" color={c.accentGlow} style={{ letterSpacing: 0.5, fontFamily: 'Inter_600SemiBold' }}>{title.toUpperCase()}</Text> : null}
        <Text variant="caption" color={c.accent}>{`${L.rank}-Rank · Lv ${L.level} · PL ${L.powerLevel}`}</Text>
        <Text variant="caption" dim>{`Streak ${L.streak} · ${L.heroClass ?? 'hunter'}`}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3], marginTop: spacing[2] }}>
          {Object.entries(L.stats).map(([k, v]) => (
            <View key={k} style={{ minWidth: 56, padding: spacing[2], borderRadius: radius.md, backgroundColor: c.surface }}>
              <Text variant="caption" muted>{k}</Text>
              <Text variant="stat">{v}</Text>
            </View>
          ))}
        </View>
        <Button size="md" icon="share-outline" label="Share license"
          onPress={() => Share.share({ message: `LIMITBREAK Hunter License\n@${L.handle}${title ? ` · ${title}` : ''} · ${L.rank}-Rank · Lv ${L.level} · Power ${L.powerLevel}` })} />
      </Card>
    </Appear>
  );
}

/** Server errors come back lowercase ("pick a hunter handle first"): show them as a sentence. */
function sentence(msg: string) {
  const s = msg.trim();
  return s ? `${s[0].toUpperCase()}${s.slice(1)}${/[.!?]$/.test(s) ? '' : '.'}` : 'Something went wrong. Please try again.';
}
