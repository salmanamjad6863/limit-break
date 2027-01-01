/**
 * The cached message list behind a chat (DMs and guild chat): one list that grows upward as older pages
 * load, and holds my unsent messages until the server has them.
 *
 * Unsent rows carry a prefix on the message id: `sending:` while on the way, `failed:` when refused or
 * given up on. The id itself never changes, so a retry can't post the same message twice.
 */
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '@/lib/supabase';

interface Row { id: string; createdAt: string }
export interface ChatPage<T extends Row> { messages: T[]; /** the first message ever is loaded */ end?: boolean }

/** page size of GET …/messages */
const PAGE = 50;
/** a send the app lost track of (closed mid-send) turns into "Not sent" after this long */
const SEND_TIMEOUT = 2 * 60_000;
/** safety net under Realtime: also covers a dropped connection */
const RECHECK_MS = 15_000;

export const realId = (id: string) => id.replace(/^(sending|failed):/, '');
export const isFailed = (id: string) => id.startsWith('failed:');
export const isUnsent = (id: string) => id.startsWith('sending:') || isFailed(id);

/** Put the newest page from the server into the list, keeping older pages already loaded and unsent rows. */
export function mergeNewest<T extends Row>(prev: ChatPage<T> | undefined, page: T[], now = Date.now()): ChatPage<T> {
  const ids = new Set(page.map((m) => m.id));
  const rows = prev?.messages ?? [];
  const unsent = rows.flatMap((m) => {
    if (!isUnsent(m.id) || ids.has(realId(m.id))) return [];
    const lost = !isFailed(m.id) && now - Date.parse(m.createdAt) > SEND_TIMEOUT;
    return [lost ? { ...m, id: `failed:${realId(m.id)}` } : m];
  });
  if (page.length < PAGE) return { messages: [...page, ...unsent], end: true };
  // no overlap = more than a page arrived since last time: start over rather than leave a hole
  const overlap = rows.some((m) => ids.has(m.id));
  const older = overlap ? rows.filter((m) => !isUnsent(m.id) && m.createdAt < page[0]!.createdAt) : [];
  return { messages: [...older, ...page, ...unsent], end: overlap ? prev?.end : false };
}

type Client = ReturnType<typeof useQueryClient>;

const patch = <T extends Row>(qc: Client, key: QueryKey, fn: (rows: T[]) => T[]) =>
  qc.setQueryData<ChatPage<T>>(key, (d) => ({ ...d, messages: fn(d?.messages ?? []) }));

/** Show a message as "Sending…" (also used to retry a failed one: it takes the failed row's place). */
export const putSending = <T extends Row>(qc: Client, key: QueryKey, row: T) =>
  patch<T>(qc, key, (rows) => [...rows.filter((m) => realId(m.id) !== row.id), { ...row, id: `sending:${row.id}` }]);

/** The server has it: swap in the real row. */
export const putSent = <T extends Row>(qc: Client, key: QueryKey, row: T) =>
  patch<T>(qc, key, (rows) => [...rows.filter((m) => realId(m.id) !== row.id), row]);

export const markFailed = (qc: Client, key: QueryKey, id: string) =>
  patch(qc, key, (rows) => rows.map((m) => (m.id === `sending:${id}` ? { ...m, id: `failed:${id}` } : m)));

export const dropUnsent = (qc: Client, key: QueryKey, id: string) =>
  patch(qc, key, (rows) => rows.filter((m) => !(isUnsent(m.id) && realId(m.id) === realId(id))));

/** Loads the page before the oldest message on screen; call it when the user scrolls near the top. */
export function useOlderMessages<T extends Row>(key: QueryKey, fetchBefore: (before: string) => Promise<T[]>) {
  const qc = useQueryClient();
  const busy = useRef(false);
  const [loading, setLoading] = useState(false);
  const keyText = JSON.stringify(key);
  const latest = useRef({ key, fetchBefore });
  useEffect(() => {
    latest.current = { key, fetchBefore };
  });

  const loadOlder = useCallback(async () => {
    const { key: k, fetchBefore: get } = latest.current;
    const d = qc.getQueryData<ChatPage<T>>(k);
    const oldest = d?.messages.find((m) => !isUnsent(m.id));
    if (busy.current || !oldest || d?.end) return;
    busy.current = true;
    setLoading(true);
    try {
      const older = await get(oldest.createdAt);
      qc.setQueryData<ChatPage<T>>(k, (cur) => {
        if (!cur) return cur;
        const have = new Set(cur.messages.map((m) => m.id));
        return { messages: [...older.filter((m) => !have.has(m.id)), ...cur.messages], end: older.length < PAGE };
      });
    } catch {
      // stays as it was; scrolling up again retries
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [qc]);

  // leaving the chat keeps only the newest page, so the saved cache stays small
  useEffect(() => () => {
    const k = JSON.parse(keyText) as QueryKey;
    const d = qc.getQueryData<ChatPage<T>>(k);
    if (d && d.messages.length > PAGE) qc.setQueryData<ChatPage<T>>(k, { messages: d.messages.slice(-PAGE), end: false });
  }, [qc, keyText]);

  return { loadOlder, loadingOlder: loading };
}

/**
 * New messages while the chat is open: Supabase Realtime says "something arrived" and the thread is
 * refetched (the API fills in author cards and blocks). Also rechecks on a slow timer and when the app returns.
 */
export function useLiveChat(table: 'Message' | 'GuildMessage', column: 'conversationId' | 'guildId', id: string | undefined, refetch: () => unknown, has: (messageId: string) => boolean) {
  const latest = useRef({ refetch, has });
  useEffect(() => {
    latest.current = { refetch, has };
  });
  useEffect(() => {
    if (!id) return;
    const check = () => void latest.current.refetch();
    // a burst of messages is one refetch, not one each
    let soon: ReturnType<typeof setTimeout> | null = null;
    const checkSoon = () => {
      soon ??= setTimeout(() => {
        soon = null;
        check();
      }, 250);
    };
    const channel = supabase
      ?.channel(`${table}:${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter: `${column}=eq.${id}` }, (payload) => {
        const row = payload.new as { id?: string; status?: string };
        if (row.id && row.status === 'visible' && !latest.current.has(row.id)) checkSoon();
      })
      .subscribe();
    const timer = setInterval(() => AppState.currentState === 'active' && check(), RECHECK_MS);
    const app = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => {
      clearInterval(timer);
      if (soon) clearTimeout(soon);
      app.remove();
      if (channel) void supabase?.removeChannel(channel);
    };
  }, [table, column, id]);
}
