import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { useCommunityMe } from '@/features/community/api';
import { heroColor } from '@/features/community/PostCard';
import { useGuildMessages, useMyGuild, usePostGuildMessage } from '@/features/social/api';
import { isUnsent, realId, useLiveChat } from '@/features/social/chatCache';
import { ChatView } from '@/features/social/ChatView';
import { ScreenHeader } from '@/ui';

const openHunter = (handle: string) => router.push(`/community/hunter/${handle}`);

/** Guild chat: loads from the API, then listens for new messages. */
export default function GuildChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const guild = useMyGuild().data?.guild;
  const me = useCommunityMe().data;
  const query = useGuildMessages(id);
  const post = usePostGuildMessage(id);
  const messages = query.data?.messages;
  const rows = useMemo(() => (messages ?? []).map((m) => ({
    id: m.id, body: m.body, mine: m.mine, status: m.status, createdAt: m.createdAt, replyTo: m.replyTo,
    author: m.author.handle, authorColor: heroColor(m.author), authorPhoto: m.author.photoUrl,
  })), [messages]);
  useLiveChat('GuildMessage', 'guildId', id, query.refetch, (mid) => rows.some((m) => realId(m.id) === mid));

  // the same rules as the server, said up front instead of after a refused send
  const locked = me?.isMinor ? 'Guild chat is for hunters 18 and over.'
    : me && me.trustLevel < 1 ? 'You can write here after 3 days and 3 logged workouts.' : null;
  const problem = post.isError && rows.some((m) => isUnsent(m.id)) ? (post.error as Error).message
    : query.isError && !rows.length ? 'Couldn’t load this chat. Check your connection.' : null;

  return (
    <ChatView
      header={<ScreenHeader title={guild?.id === id ? guild.name : 'Guild chat'} />}
      note={locked ?? undefined}
      rows={rows}
      loading={query.isLoading}
      loadingOlder={query.loadingOlder}
      onLoadOlder={query.loadOlder}
      onSend={post.send}
      onRetry={post.resend}
      onDiscard={(m) => post.discard(m.id)}
      onOpenAuthor={openHunter}
      canSend={!locked}
      placeholder="Message the guild…"
      maxLength={500}
      empty="No messages yet. Rally your guild."
      error={problem}
    />
  );
}
