import { router, useLocalSearchParams } from 'expo-router';
import { Avatar } from '@/features/community/Avatar';
import { heroColor } from '@/features/community/PostCard';
import { useConversations, useMessages, useSendMessage } from '@/features/social/api';
import { isUnsent, realId, useLiveChat } from '@/features/social/chatCache';
import { ChatView } from '@/features/social/ChatView';
import { PressableScale, ScreenHeader } from '@/ui';

/** A DM thread: newest at the bottom, composer pinned above the keyboard, sends show instantly. */
export default function MessageThread() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const inbox = useConversations();
  const messages = useMessages(id);
  const send = useSendMessage(id);
  const peer = inbox.data?.conversations.find((x) => x.id === id)?.peer;
  const rows = messages.data?.messages ?? [];
  useLiveChat('Message', 'conversationId', id, messages.refetch, (mid) => rows.some((m) => realId(m.id) === mid));
  const openPeer = () => peer && router.push(`/community/hunter/${peer.handle}`);
  const problem = send.isError && rows.some((m) => isUnsent(m.id)) ? (send.error as Error).message
    : messages.isError && !rows.length ? 'Couldn’t load this chat. Check your connection.' : null;

  return (
    <ChatView
      header={
        <ScreenHeader
          title={peer ? `@${peer.handle}` : 'Messages'}
          right={peer ? (
            <PressableScale haptic="tap" onPress={openPeer} accessibilityRole="button" accessibilityLabel={`Open @${peer.handle}`}>
              <Avatar handle={peer.handle} color={heroColor(peer)} photoUrl={peer.photoUrl} frame={peer.frame} aura={peer.aura} size={34} />
            </PressableScale>
          ) : undefined}
        />
      }
      rows={rows}
      loading={messages.isLoading}
      loadingOlder={messages.loadingOlder}
      onLoadOlder={messages.loadOlder}
      onSend={(text, reply) => peer && send.send(peer.userId, text, reply)}
      onRetry={(m) => peer && send.resend(peer.userId, m)}
      onDiscard={(m) => send.discard(m.id)}
      canSend={!!peer}
      peerHandle={peer?.handle}
      placeholder="Message…"
      maxLength={1000}
      empty={peer ? `Say hi to @${peer.handle}.` : inbox.isLoading ? '' : 'This conversation isn’t available.'}
      error={problem}
    />
  );
}
