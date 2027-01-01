import type { ConversationDto } from '@lb/contracts';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { View } from 'react-native';
import { Avatar } from '@/features/community/Avatar';
import { ago, heroColor } from '@/features/community/PostCard';
import { useConversations } from '@/features/social/api';
import { useTheme } from '@/theme';
import { Button, Card, Icon, PageList, PressableScale, ScreenHeader, SkeletonList, Text } from '@/ui';

const rowKey = (r: ConversationDto) => r.id;

export default function MessagesInbox() {
  const { c, spacing } = useTheme();
  const inbox = useConversations(true);
  const rows = inbox.data?.conversations;
  const renderItem = useCallback(({ item }: { item: ConversationDto }) => <Row row={item} />, []);

  return (
    <PageList
      pageHeader={<ScreenHeader title="Messages" />}
      data={rows ?? []}
      keyExtractor={rowKey}
      renderItem={renderItem}
      itemGap={spacing[1]}
      onRefresh={inbox.refetch}
      header={
        inbox.isLoading ? <SkeletonList rows={4} avatar={48} />
        : inbox.isError && !rows ? (
          <Card>
            <Text variant="headline">Couldn’t load your messages</Text>
            <Button variant="secondary" size="md" icon="refresh" label="Try again" loading={inbox.isFetching} onPress={() => void inbox.refetch()} />
          </Card>
        ) : rows?.length ? null : (
          <View style={{ alignItems: 'center', gap: spacing[2], paddingVertical: spacing[16], paddingHorizontal: spacing[5] }}>
            <Icon name="chatbubbles-outline" size={32} color={c.textMuted} />
            <Text variant="headline">No messages yet</Text>
            <Text variant="callout" dim style={{ textAlign: 'center' }}>When you and another hunter follow each other, you can message them from their profile. For hunters 18 and over.</Text>
          </View>
        )
      }
    />
  );
}

/** One thread: who, the last message and when. Unread ones are bright with a count. */
function Row({ row }: { row: ConversationDto }) {
  const { c, spacing } = useTheme();
  const unread = row.unread > 0;
  const strong = unread ? { fontFamily: 'Inter_600SemiBold' } : undefined;
  return (
    <PressableScale haptic="tap" onPress={() => router.push(`/social/messages/${row.id}`)} accessibilityRole="button"
      accessibilityLabel={`@${row.peer.handle}${unread ? `, ${row.unread} unread` : ''}. ${row.lastBody ?? ''}`}
      style={{ flexDirection: 'row', gap: spacing[3], alignItems: 'center', paddingVertical: spacing[2] }}>
      <Avatar handle={row.peer.handle} color={heroColor(row.peer)} rank={row.peer.rank} photoUrl={row.peer.photoUrl} frame={row.peer.frame} aura={row.peer.aura} size={48} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing[2] }}>
          <Text variant="heading" numberOfLines={1} style={{ flex: 1 }}>@{row.peer.handle}</Text>
          {row.lastAt ? <Text variant="micro" color={unread ? c.accentGlow : c.textMuted}>{ago(row.lastAt)}</Text> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
          <Text variant="callout" color={unread ? c.text : c.textDim} numberOfLines={1} style={[{ flex: 1 }, strong]}>{row.lastBody ?? 'Say hello'}</Text>
          {unread ? (
            <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent }}>
              <Text variant="micro" color="#FFFFFF" style={{ fontFamily: 'Inter_700Bold' }}>{row.unread > 99 ? '99+' : row.unread}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </PressableScale>
  );
}
