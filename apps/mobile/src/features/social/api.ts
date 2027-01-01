/**
 * Friends / guilds / raids / leagues / DMs / Hunter License (SYSTEMS.md §5.6).
 */
import type {
  ConversationDto, CreateDuelInput, CreateGuildInput, CreateGuildMessageInput, DuelDto, FriendStreakDto,
  GuildDto, GuildMessageDto, HunterLicenseDto, JoinGuildInput, LeagueDto, MessageDto, MessageReplyDto, RaidDto, SendMessageInput,
} from '@lb/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/features/session';
import { unwrapCommunity } from '@/features/community/api';
import { ApiError, api } from '@/lib/api';
import { newId } from '@/lib/id';
import { retryUpTo } from '@/lib/query';
import { dropUnsent, markFailed, mergeNewest, putSending, putSent, realId, useOlderMessages, type ChatPage } from './chatCache';

export const socialKeys = {
  all: ['social'] as const,
  friends: ['social', 'friends'] as const,
  requests: ['social', 'follow-requests'] as const,
  duels: ['social', 'duels'] as const,
  guildMine: ['social', 'guild', 'mine'] as const,
  openGuilds: ['social', 'guild', 'open'] as const,
  guild: (id: string) => ['social', 'guild', id] as const,
  raid: (id: string) => ['social', 'raid', id] as const,
  guildMessages: (id: string) => ['social', 'guild', id, 'messages'] as const,
  league: ['social', 'league'] as const,
  conversations: ['social', 'conversations'] as const,
  messages: (id: string) => ['social', 'messages', id] as const,
  license: ['social', 'license'] as const,
};

/** Retry a send when the connection or server hiccups; a refusal (4xx) won't change, so show it right away. */
const retrySend = (count: number, e: unknown) => !(e instanceof ApiError && e.status < 500) && retryUpTo(2)(count, e);

const useSignedIn = () => useSession((s) => s.status === 'signedIn');

export function useFriends() {
  const on = useSignedIn();
  return useQuery({
    queryKey: socialKeys.friends, enabled: on, staleTime: 30_000,
    queryFn: async () => unwrapCommunity<{ friends: FriendStreakDto[] }>(await api.social.friends.$get()),
  });
}

export function useGiftShield() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (friendId: string) => unwrapCommunity(await api.social.friends[':id'].shield.$post({ param: { id: friendId } })),
    // the shield shows as sent on tap; a failure takes it back
    onMutate: async (friendId: string) => {
      await qc.cancelQueries({ queryKey: socialKeys.friends });
      const prev = qc.getQueryData<{ friends: FriendStreakDto[] }>(socialKeys.friends);
      if (prev) {
        qc.setQueryData<{ friends: FriendStreakDto[] }>(socialKeys.friends, {
          ...prev, friends: prev.friends.map((f) => (f.friend.userId === friendId ? { ...f, giftedThisMonth: true } : f)),
        });
      }
      return () => qc.setQueryData(socialKeys.friends, prev);
    },
    onError: (_e, _v, undo) => undo?.(),
    onSettled: () => void qc.invalidateQueries({ queryKey: socialKeys.friends }),
  });
}

export function useFollowRequests() {
  const on = useSignedIn();
  return useQuery({
    queryKey: socialKeys.requests, enabled: on, staleTime: 30_000,
    queryFn: async () => unwrapCommunity<{ requests: { from: FriendStreakDto['friend']; createdAt: string }[] }>(await api.social['follow-requests'].$get()),
  });
}

export function useRespondFollowRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (i: { id: string; accept: boolean }) =>
      unwrapCommunity(await (i.accept
        ? api.social['follow-requests'][':id'].accept.$post({ param: { id: i.id } })
        : api.social['follow-requests'][':id'].decline.$post({ param: { id: i.id } }))),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: socialKeys.requests });
      void qc.invalidateQueries({ queryKey: socialKeys.friends });
    },
  });
}

export function useDuels() {
  const on = useSignedIn();
  return useQuery({
    queryKey: socialKeys.duels, enabled: on, staleTime: 30_000,
    queryFn: async () => unwrapCommunity<{ duels: DuelDto[] }>(await api.social.duels.$get()),
  });
}

export function useCreateDuel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (opponentId: string) => {
      const json: CreateDuelInput = { id: newId(), opponentId };
      return unwrapCommunity<DuelDto>(await api.social.duels.$post({ json }));
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: socialKeys.duels }),
  });
}

export function useRespondDuel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (i: { id: string; accept: boolean }) =>
      unwrapCommunity(await (i.accept
        ? api.social.duels[':id'].accept.$post({ param: { id: i.id } })
        : api.social.duels[':id'].decline.$post({ param: { id: i.id } }))),
    // the duel moves to active / declined on tap; the server's dates and scores arrive with the refetch
    onMutate: async (i: { id: string; accept: boolean }) => {
      await qc.cancelQueries({ queryKey: socialKeys.duels });
      const prev = qc.getQueryData<{ duels: DuelDto[] }>(socialKeys.duels);
      if (prev) {
        qc.setQueryData<{ duels: DuelDto[] }>(socialKeys.duels, {
          ...prev, duels: prev.duels.map((d) => (d.id === i.id ? { ...d, status: i.accept ? 'active' : 'declined' } : d)),
        });
      }
      return () => qc.setQueryData(socialKeys.duels, prev);
    },
    onError: (_e, _v, undo) => undo?.(),
    onSettled: () => void qc.invalidateQueries({ queryKey: socialKeys.duels }),
  });
}

export function useMyGuild() {
  const on = useSignedIn();
  return useQuery({
    queryKey: socialKeys.guildMine, enabled: on, staleTime: 30_000,
    queryFn: async () => unwrapCommunity<{ guild: GuildDto | null }>(await api.social.guilds.mine.$get()),
  });
}

/** Public guilds with room, for hunters without one. */
export function useOpenGuilds(enabled: boolean) {
  const on = useSignedIn();
  return useQuery({
    queryKey: socialKeys.openGuilds, enabled: on && enabled, staleTime: 60_000,
    queryFn: async () => unwrapCommunity<{ guilds: GuildDto[] }>(await api.social.guilds.$get({ query: {} })),
  });
}

export function useCreateGuild() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: Omit<CreateGuildInput, 'id'> & { id?: string }) => {
      const json: CreateGuildInput = { id: input.id ?? newId(), name: input.name, isPublic: input.isPublic ?? true, language: input.language ?? null, timezone: input.timezone ?? 'UTC' };
      return unwrapCommunity<GuildDto>(await api.social.guilds.$post({ json }));
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: socialKeys.guildMine }),
  });
}

export function useJoinGuild() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) => {
      const json: JoinGuildInput = { code };
      return unwrapCommunity<GuildDto>(await api.social.guilds.join.$post({ json }));
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: socialKeys.guildMine }),
  });
}

export function useLeaveGuild() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (guildId: string) => unwrapCommunity(await api.social.guilds[':id'].leave.$post({ param: { id: guildId } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: socialKeys.all }),
  });
}

export function useRaid(guildId: string | undefined) {
  const on = useSignedIn();
  return useQuery({
    queryKey: socialKeys.raid(guildId ?? ''), enabled: on && !!guildId, staleTime: 15_000,
    queryFn: async () => unwrapCommunity<RaidDto>(await api.social.guilds[':id'].raid.$get({ param: { id: guildId! } })),
  });
}

type GuildChat = ChatPage<GuildMessageDto>;

export function useGuildMessages(guildId: string | undefined) {
  const on = useSignedIn();
  const qc = useQueryClient();
  const key = socialKeys.guildMessages(guildId ?? '');
  const load = async (before?: string) =>
    (await unwrapCommunity<{ messages: GuildMessageDto[] }>(await api.social.guilds[':id'].messages.$get({ param: { id: guildId! }, query: before ? { before } : {} }))).messages;
  const q = useQuery({
    queryKey: key, enabled: on && !!guildId, staleTime: 10_000, refetchOnMount: 'always',
    queryFn: async () => {
      const page = await load();
      return mergeNewest(qc.getQueryData<GuildChat>(key), page);
    },
  });
  return { ...q, ...useOlderMessages<GuildMessageDto>(key, load) };
}

type GuildSend = { id: string; body: string; reply: MessageReplyDto | null };

/** Post to guild chat: shows on tap; if it can't be sent it stays in the thread as "Not sent" to retry. */
export function usePostGuildMessage(guildId: string | undefined) {
  const qc = useQueryClient();
  const key = socialKeys.guildMessages(guildId ?? '');
  const m = useMutation({
    retry: retrySend,
    mutationFn: async ({ id, body, reply }: GuildSend) => {
      const json: CreateGuildMessageInput = { id, body, replyToId: reply?.id ?? null };
      return unwrapCommunity<GuildMessageDto>(await api.social.guilds[':id'].messages.$post({ param: { id: guildId! }, json }));
    },
    onMutate: async ({ id, body, reply }: GuildSend) => {
      await qc.cancelQueries({ queryKey: key });
      putSending<GuildMessageDto>(qc, key, {
        id, body, status: 'visible', mine: true, createdAt: new Date().toISOString(), replyTo: reply,
        author: { userId: 'me', handle: 'you', heroId: null, heroClass: null, rank: 'E', level: 1, powerLevel: 0, title: null, photoUrl: null, frame: null, aura: null },
      });
    },
    onSuccess: async (row) => {
      // a recheck that started before the send landed would drop it again
      await qc.cancelQueries({ queryKey: key });
      putSent(qc, key, row);
    },
    onError: (_e, { id }) => void markFailed(qc, key, id),
  });
  return {
    ...m,
    send: (body: string, reply: MessageReplyDto | null) => m.mutate({ id: newId(), body, reply }),
    resend: (row: { id: string; body: string; replyTo?: MessageReplyDto | null }) => m.mutate({ id: realId(row.id), body: row.body, reply: row.replyTo ?? null }),
    discard: (id: string) => void dropUnsent(qc, key, id),
  };
}

export function useLeague() {
  const on = useSignedIn();
  return useQuery({
    queryKey: socialKeys.league, enabled: on, staleTime: 30_000,
    queryFn: async () => unwrapCommunity<LeagueDto>(await api.social.league.$get()),
  });
}

/** The inbox. `live` keeps it fresh while it's on screen (new messages move their thread to the top). */
export function useConversations(live = false) {
  const on = useSession((s) => s.status === 'signedIn' && !s.isGuest);
  return useQuery({
    queryKey: socialKeys.conversations, enabled: on, staleTime: 20_000, refetchInterval: live ? 20_000 : false,
    queryFn: async () => unwrapCommunity<{ conversations: ConversationDto[] }>(await api.social.conversations.$get()),
  });
}

type Thread = ChatPage<MessageDto>;

/** Opening a thread reads it: clear its badge in the cached inbox without another request. */
function clearUnread(qc: ReturnType<typeof useQueryClient>, conversationId: string) {
  qc.setQueryData<{ conversations: ConversationDto[] }>(socialKeys.conversations, (d) =>
    d?.conversations.some((c) => c.id === conversationId && c.unread)
      ? { ...d, conversations: d.conversations.map((c) => (c.id === conversationId ? { ...c, unread: 0 } : c)) }
      : d);
}

export function useMessages(conversationId: string | undefined) {
  const on = useSignedIn();
  const qc = useQueryClient();
  const key = socialKeys.messages(conversationId ?? '');
  const load = async (before?: string) =>
    (await unwrapCommunity<{ messages: MessageDto[] }>(await api.social.conversations[':id'].messages.$get({ param: { id: conversationId! }, query: before ? { before } : {} }))).messages;
  const q = useQuery({
    // always asks on open: loading the newest page is also what marks the thread read on the server
    queryKey: key, enabled: on && !!conversationId, staleTime: 10_000, refetchOnMount: 'always',
    queryFn: async () => {
      const page = await load();
      clearUnread(qc, conversationId!);
      return mergeNewest(qc.getQueryData<Thread>(key), page);
    },
  });
  return { ...q, ...useOlderMessages<MessageDto>(key, load) };
}

type DmSend = { id: string; peerId: string; body: string; reply: MessageReplyDto | null };

/** Send a DM: shows on tap; if it can't be sent it stays in the thread as "Not sent" to retry. */
export function useSendMessage(conversationId: string) {
  const qc = useQueryClient();
  const key = socialKeys.messages(conversationId);
  const m = useMutation({
    retry: retrySend,
    mutationFn: async ({ id, peerId, body, reply }: DmSend) => {
      const json: SendMessageInput = { id, peerId, body, replyToId: reply?.id ?? null };
      return unwrapCommunity<MessageDto>(await api.social.messages.$post({ json }));
    },
    onMutate: async ({ id, body, reply }: DmSend) => {
      await qc.cancelQueries({ queryKey: key });
      putSending<MessageDto>(qc, key, { id, senderId: 'me', body, status: 'visible', mine: true, createdAt: new Date().toISOString(), replyTo: reply });
    },
    onSuccess: async (row) => {
      // a recheck that started before the send landed would drop it again
      await qc.cancelQueries({ queryKey: key });
      putSent(qc, key, row);
      void qc.invalidateQueries({ queryKey: socialKeys.conversations });
    },
    onError: (_e, { id }) => void markFailed(qc, key, id),
  });
  return {
    ...m,
    send: (peerId: string, body: string, reply: MessageReplyDto | null) => m.mutate({ id: newId(), peerId, body, reply }),
    resend: (peerId: string, row: { id: string; body: string; replyTo?: MessageReplyDto | null }) => m.mutate({ id: realId(row.id), peerId, body: row.body, reply: row.replyTo ?? null }),
    discard: (id: string) => void dropUnsent(qc, key, id),
  };
}

export function useOpenConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (peerId: string) => unwrapCommunity<ConversationDto>(await api.social.conversations.$post({ json: { peerId } })),
    // the thread screen reads who it's with from the inbox: put it there so the chat opens ready to type
    onSuccess: (convo) => {
      qc.setQueryData<{ conversations: ConversationDto[] }>(socialKeys.conversations, (d) => ({
        conversations: [convo, ...(d?.conversations ?? []).filter((c) => c.id !== convo.id)],
      }));
    },
  });
}

export function useHunterLicense() {
  const on = useSignedIn();
  return useQuery({
    queryKey: socialKeys.license, enabled: on, staleTime: 60_000,
    queryFn: async () => unwrapCommunity<HunterLicenseDto>(await api.social.license.$get()),
  });
}
