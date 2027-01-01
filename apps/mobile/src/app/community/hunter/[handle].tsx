import { heroes } from '@lb/content';
import type { PostDto } from '@lb/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { ActionSheetIOS, Alert, Platform, View } from 'react-native';
import { useBlock, useCommunityMe, useFollow, useHunter, useReport } from '@/features/community/api';
import { Avatar } from '@/features/community/Avatar';
import { heroColor, PostCard } from '@/features/community/PostCard';
import { useOpenConversation } from '@/features/social/api';
import { useTheme } from '@/theme';
import { Button, Card, Icon, PageList, Pill, PressableScale, ScreenHeader, SkeletonCard, Text } from '@/ui';

const postKey = (p: PostDto) => p.id;

/** A hunter's public profile: handle, hero, rank, Power Level, bio, posts. */
export default function HunterScreen() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const { c, spacing } = useTheme();
  const me = useCommunityMe();
  const q = useHunter(handle);
  const follow = useFollow();
  const block = useBlock();
  const report = useReport();
  const dm = useOpenConversation();
  const p = q.data;
  const h = p?.hunter;
  const isMe = !!h && me.data?.handle === h.handle;
  const hero = heroes.find((x) => x.id === h?.heroId);
  const canDm = !!p?.iFollow && p.followsMe && !me.data?.isGuest && !me.data?.isMinor;
  const canReact = !!me.data?.can.react;
  const renderItem = useCallback(({ item }: { item: PostDto }) => <PostCard post={item} canReact={canReact} />, [canReact]);

  const toggleFollow = () => {
    if (!h || !p) return;
    if (!p.iFollow) return follow.mutate({ userId: h.userId, follow: true });
    Alert.alert(`Unfollow @${h.handle}?`, p.followsMe ? 'You’ll stop being friends: no more messages or shared streak.' : undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Unfollow', style: 'destructive', onPress: () => follow.mutate({ userId: h.userId, follow: false }) },
    ]);
  };
  const doReport = () => h && report.mutate({ targetType: 'profile', targetId: h.userId, reason: 'other' }, {
    onSuccess: () => Alert.alert('Reported', 'Thanks. A moderator will review it.'),
    onError: () => Alert.alert('Couldn’t send the report', 'Check your connection and try again.'),
  });
  const doBlock = () => h && Alert.alert(`Block @${h.handle}?`, 'You won’t see each other’s posts, comments or profiles. They aren’t told.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Block', style: 'destructive', onPress: () => block.mutate(h.userId, { onSuccess: () => router.back() }) },
  ]);
  const menu = () => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options: ['Report', 'Block', 'Cancel'], destructiveButtonIndex: 1, cancelButtonIndex: 2 }, (i) => {
        if (i === 0) doReport();
        else if (i === 1) doBlock();
      });
    } else {
      Alert.alert(`@${h?.handle}`, undefined, [{ text: 'Report', onPress: doReport }, { text: 'Block', style: 'destructive', onPress: doBlock }, { text: 'Cancel', style: 'cancel' }]);
    }
  };
  const count = (n: number, label: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
      <Text variant="heading">{n.toLocaleString()}</Text>
      <Text variant="caption" dim>{label}</Text>
    </View>
  );

  const header = h && p ? (
    <>
      <Card tint={heroColor(h)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
          <Avatar handle={h.handle} color={heroColor(h)} rank={h.rank} size={72} frame={h.frame} aura={h.aura} photoUrl={h.photoUrl} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="title" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{`@${h.handle}`}</Text>
            {h.title ? <Text variant="caption" color={c.accentGlow} style={{ letterSpacing: 0.5, fontFamily: 'Inter_600SemiBold' }}>{h.title.toUpperCase()}</Text> : null}
            <Text variant="caption" dim>{hero ? `${hero.name} · ${hero.epithet}` : h.heroClass ?? ''}</Text>
          </View>
        </View>
        {p.bio ? <Text variant="callout">{p.bio}</Text> : null}
        <View style={{ flexDirection: 'row', gap: spacing[2], flexWrap: 'wrap' }}>
          <Pill label={`${h.rank}-Rank`} />
          <Pill label={`Lv ${h.level}`} />
          <Pill icon="flash" label={`Power ${h.powerLevel.toLocaleString()}`} />
          {p.followsMe && !isMe ? <Pill icon="checkmark" label="Follows you" /> : null}
        </View>
        <View style={{ flexDirection: 'row', gap: spacing[5] }}>
          {count(p.followers, p.followers === 1 ? 'follower' : 'followers')}
          {count(p.following, 'following')}
        </View>
        {isMe ? (
          <Button variant="secondary" size="md" label="Edit community profile" onPress={() => router.push('/community/handle')} />
        ) : me.data?.can.follow ? (
          <View style={{ flexDirection: 'row', gap: spacing[2] }}>
            <View style={{ flex: 1 }}>
              <Button size="md" variant={p.iFollow ? 'secondary' : 'primary'} label={p.iFollow ? 'Following' : p.followsMe ? 'Follow back' : 'Follow'} onPress={toggleFollow} />
            </View>
            {canDm ? (
              <View style={{ flex: 1 }}>
                <Button size="md" icon="chatbubble-outline" label="Message" loading={dm.isPending}
                  onPress={() => dm.mutate(h.userId, { onSuccess: (convo) => router.push(`/social/messages/${convo.id}`) })} />
              </View>
            ) : null}
          </View>
        ) : null}
        {p.iFollow && !p.followsMe && !isMe ? <Text variant="caption" muted>You can message each other once they follow you back.</Text> : null}
        {follow.isError || dm.isError ? <Text variant="caption" color={c.danger}>{((follow.error ?? dm.error) as Error).message}</Text> : null}
      </Card>
      {p.posts.length ? null : <Text variant="callout" dim style={{ textAlign: 'center', paddingVertical: spacing[5] }}>{isMe ? 'Your posts will show here.' : 'No posts to show.'}</Text>}
    </>
  ) : q.isError ? (
    <Card>
      <Text variant="headline">This hunter isn’t available</Text>
      <Button variant="secondary" size="md" icon="refresh" label="Try again" loading={q.isFetching} onPress={() => void q.refetch()} />
    </Card>
  ) : (
    <>
      <SkeletonCard icon lines={2} height={44} />
      <SkeletonCard icon lines={2} />
    </>
  );

  return (
    <PageList
      pageHeader={
        <ScreenHeader
          right={h && !isMe && me.data && !me.data.isGuest ? (
            <PressableScale haptic="tap" onPress={menu} accessibilityRole="button" accessibilityLabel="Profile options" hitSlop={8}
              style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="ellipsis-horizontal" size={20} color={c.text} />
            </PressableScale>
          ) : undefined}
        />
      }
      data={p?.posts ?? []}
      keyExtractor={postKey}
      renderItem={renderItem}
      itemGap={spacing[4]}
      onRefresh={q.refetch}
      header={header}
    />
  );
}
