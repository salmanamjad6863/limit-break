/**
 * One chat layout for DMs and guild chat: messages fill the screen with the newest at the bottom
 * (inverted list), the composer stays pinned above the keyboard, and a sent message shows at once.
 *
 * Replies work like Instagram: swipe someone's message right or your own left (or use the "Reply" accessibility action),
 * a "Replying to" bar appears above the composer, and the sent message carries a quote of the original.
 * Tapping a quote jumps to the original message and flashes it.
 */
import type { MessageReplyDto } from '@lb/contracts';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { haptics } from '@/lib/haptics';
import { Avatar } from '@/features/community/Avatar';
import { ScreenBackground } from '@/ui/fx/ScreenBackground';
import { useTheme } from '@/theme';
import { Icon, PressableScale, SkeletonBlock, SkeletonPulse, Text } from '@/ui';
import { isFailed, isUnsent, realId } from './chatCache';

export type ChatReply = MessageReplyDto;

export interface ChatRow {
  id: string;
  body: string;
  mine: boolean;
  status: 'pending' | 'visible' | 'hidden';
  createdAt: string;
  /** shown above others' messages (guild chat) */
  author?: string;
  authorColor?: string;
  authorPhoto?: string | null;
  /** the message this one answers */
  replyTo?: ChatReply | null;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const dayKey = (iso: string) => new Date(iso).toDateString();
/** "Today", "Yesterday", a weekday within the last week, otherwise the date. */
function dayLabel(iso: string) {
  const d = new Date(iso);
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(new Date()) - midnight(d)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
}
/** how far a message must be dragged to count as "reply" */
const REPLY_AT = 56;
const snippet = (s: string) => (s.length > 140 ? `${s.slice(0, 139)}…` : s);
const who = (r: { mine: boolean; authorHandle?: string | null; author?: string }) =>
  r.mine ? 'yourself' : r.authorHandle ?? r.author ? `@${r.authorHandle ?? r.author}` : 'them';

export function ChatView({ header, note, rows, onSend, placeholder, maxLength, error, empty, canSend = true, peerHandle, loading = false, loadingOlder = false, onLoadOlder, onRetry, onDiscard, onOpenAuthor }: {
  header: ReactNode;
  /** DMs: the other person's handle, for "Replying to @…" (their rows carry no author) */
  peerHandle?: string;
  note?: string;
  /** any order: shown newest at the bottom (sorted by createdAt here) */
  rows: ChatRow[];
  /** replyTo is the quoted message, or null */
  onSend: (text: string, replyTo: ChatReply | null) => void;
  placeholder: string;
  maxLength: number;
  error?: string | null;
  empty: string;
  canSend?: boolean;
  /** first load, nothing to show yet */
  loading?: boolean;
  loadingOlder?: boolean;
  /** scrolled near the oldest loaded message */
  onLoadOlder?: () => void;
  /** a message that couldn't be sent: try again, or remove it */
  onRetry?: (m: ChatRow) => void;
  onDiscard?: (m: ChatRow) => void;
  /** tap on someone's avatar or name */
  onOpenAuthor?: (handle: string) => void;
}) {
  const { c, spacing, type } = useTheme();
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState<ChatReply | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const list = useRef<FlatList<ChatRow>>(null);
  // newest first; a message on its way is always the newest, whatever this phone's clock says
  const sorted = useMemo(() => {
    const at = (m: ChatRow) => (m.id.startsWith('sending:') ? Number.MAX_SAFE_INTEGER : Date.parse(m.createdAt));
    return [...rows].sort((a, b) => at(b) - at(a) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [rows]);

  const onFailed = useCallback((m: ChatRow) => {
    Alert.alert('Message not sent', undefined, [
      { text: 'Try again', onPress: () => onRetry?.(m) },
      { text: 'Delete', style: 'destructive', onPress: () => onDiscard?.(m) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [onRetry, onDiscard]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1200);
    return () => clearTimeout(t);
  }, [flash]);

  /** what was just sent and when: catches iOS putting the last word back after the field is cleared */
  const lastSent = useRef<{ text: string; at: number } | null>(null);
  const wipe = useCallback(() => {
    input.current?.clear();
    setBody('');
  }, []);

  const send = () => {
    const text = body.trim();
    if (!text || !canSend) return;
    lastSent.current = { text, at: Date.now() };
    // The field is uncontrolled and cleared natively. On iOS the word being typed is still "marked"
    // (autocorrect / predictive) when Send is tapped, and the keyboard commits it back a moment after
    // the clear ("Fahd Van" → "Van" stays). Clear again on the next frames and in onChange (below).
    wipe();
    requestAnimationFrame(wipe);
    setTimeout(wipe, 60);
    setReplyTo(null);
    onSend(text, replyTo);
    // back to the newest message if you were reading history
    list.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const onChangeText = useCallback((t: string) => {
    const sent = lastSent.current;
    // the keyboard re-inserting a piece of the message we just sent: drop it
    if (sent && Date.now() - sent.at < 400 && t.trim() && sent.text.endsWith(t.trim())) {
      wipe();
      return;
    }
    setBody(t);
  }, [wipe]);

  const startReply = useCallback((m: ChatRow) => {
    if (m.status !== 'visible' || isUnsent(m.id)) return;
    setReplyTo({ id: m.id, body: snippet(m.body), authorHandle: m.mine ? null : m.author ?? peerHandle ?? null, mine: m.mine });
    input.current?.focus();
  }, [peerHandle]);

  const jumpTo = useCallback((id: string) => {
    const index = sorted.findIndex((m) => m.id === id);
    if (index < 0) return;
    list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
    setFlash(id);
  }, [sorted]);

  const renderItem = useCallback(({ item: m, index }: { item: ChatRow; index: number }) => {
    // inverted: index 0 is the newest (bottom). "older" is the message drawn above this one.
    const older = sorted[index + 1];
    const newer = sorted[index - 1];
    const sameDay = (o?: ChatRow) => !!o && dayKey(o.createdAt) === dayKey(m.createdAt);
    const sameAs = (o?: ChatRow) => !!o && o.mine === m.mine && o.author === m.author && sameDay(o);
    return (
      <Bubble m={m} first={!sameAs(older)} last={!sameAs(newer)} flash={flash === m.id} day={sameDay(older) ? null : dayLabel(m.createdAt)}
        onReply={startReply} onQuote={jumpTo} onFailed={onFailed} onOpenAuthor={onOpenAuthor} />
    );
  }, [sorted, flash, startReply, jumpTo, onFailed, onOpenAuthor]);

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScreenBackground />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {header}
          {note ? <Text variant="caption" muted style={{ paddingHorizontal: spacing[4], paddingBottom: spacing[2] }}>{note}</Text> : null}
          <FlatList
            ref={list}
            inverted
            data={sorted}
            extraData={flash}
            keyExtractor={rowKey}
            style={{ flex: 1 }}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: spacing[4], flexGrow: 1 }}
            // reading history: a new message below doesn't push the one you're on
            maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 80 }}
            onEndReached={onLoadOlder}
            onEndReachedThreshold={0.6}
            // inverted: the footer is drawn at the top, above the oldest message
            ListFooterComponent={loadingOlder ? <ActivityIndicator color={c.textMuted} style={{ paddingVertical: spacing[3] }} /> : undefined}
            onScrollToIndexFailed={(info) => {
              // rows have different heights: get close first, then retry once they are measured
              list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true });
              setTimeout(() => list.current?.scrollToIndex({ index: info.index, viewPosition: 0.5, animated: true }), 250);
            }}
            ListEmptyComponent={loading ? <ChatSkeleton /> : (
              // inverted lists draw the empty state upside down; flip it back
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[2], transform: [{ scaleY: -1 }] }}>
                <Icon name="chatbubbles-outline" size={28} color={c.textMuted} />
                <Text variant="callout" muted style={{ textAlign: 'center' }}>{empty}</Text>
              </View>
            )}
            renderItem={renderItem}
          />
          {error ? <Text variant="caption" color={c.danger} style={{ paddingHorizontal: spacing[4] }}>{error}</Text> : null}
          <View style={{ borderTopWidth: 1, borderColor: c.border }}>
            {replyTo ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[2] }}>
                <View style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: c.accentGlow }} />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text variant="micro" color={c.accentGlow}>{`Replying to ${who(replyTo)}`}</Text>
                  <Text variant="caption" muted numberOfLines={1}>{replyTo.body}</Text>
                </View>
                <PressableScale haptic="tap" onPress={() => setReplyTo(null)} accessibilityRole="button" accessibilityLabel="Cancel reply" hitSlop={10}
                  style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surfaceRaised }}>
                  <Icon name="close" size={16} color={c.textMuted} />
                </PressableScale>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: spacing[2], alignItems: 'flex-end', paddingHorizontal: spacing[4], paddingVertical: spacing[2] }}>
              <TextInput
                ref={input}
                onChangeText={onChangeText} placeholder={replyTo ? 'Write a reply…' : placeholder} placeholderTextColor={c.textMuted} multiline maxLength={maxLength}
                editable={canSend} accessibilityLabel="Message"
                style={{ flex: 1, minHeight: 44, maxHeight: 120, color: c.text, fontFamily: type.body.font, fontSize: 16, paddingHorizontal: spacing[3], paddingTop: 12, paddingBottom: 12, borderRadius: 22, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}
              />
              <PressableScale haptic="tap" onPress={send} disabled={!body.trim() || !canSend} accessibilityRole="button" accessibilityLabel="Send"
                style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: body.trim() && canSend ? c.accent : c.surfaceRaised }}>
                <Icon name="arrow-up" size={20} color={body.trim() && canSend ? '#FFFFFF' : c.textMuted} />
              </PressableScale>
            </View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

/** the same key while sending and once sent, so the bubble never remounts */
const rowKey = (m: ChatRow) => realId(m.id);

/**
 * One message. Others' messages in a guild get the handle on the first of a run and a small avatar
 * on the last, like Instagram groups. Swipe toward the middle to reply: others' right, your own left.
 */
const Bubble = memo(function Bubble({ m, first, last, flash, day, onReply, onQuote, onFailed, onOpenAuthor }: {
  m: ChatRow;
  /** first (oldest) of a run from the same sender */
  first: boolean;
  /** last (newest) of a run: shows the time and the avatar */
  last: boolean;
  flash: boolean;
  /** day divider above this message, when it's the first of its day */
  day: string | null;
  onReply: (m: ChatRow) => void;
  onQuote: (id: string) => void;
  onFailed: (m: ChatRow) => void;
  onOpenAuthor?: (handle: string) => void;
}) {
  const { c, spacing, radius } = useTheme();
  const x = useSharedValue(0);
  const armed = useSharedValue(false);
  const failed = isFailed(m.id);
  const canReply = m.status === 'visible' && !isUnsent(m.id);
  const reply = useCallback(() => onReply(m), [onReply, m]);
  const showAvatar = !m.mine && !!m.author;
  // your own bubbles hug the right edge, so they swipe left (as on Instagram)
  const dir = m.mine ? -1 : 1;

  const pan = usePanGesture({
    enabled: canReply,
    // only a rightward drag starts it; any vertical movement first leaves the list scrolling
    activeOffsetX: m.mine ? -12 : 12,
    failOffsetY: [-10, 10],
    onUpdate: (e) => {
      'worklet';
      const pull = Math.max(0, Math.min(dir * e.translationX * 0.6, REPLY_AT + 16));
      x.value = dir * pull;
      const over = pull >= REPLY_AT;
      if (over !== armed.value) {
        armed.value = over;
        if (over) scheduleOnRN(haptics.tap);
      }
    },
    onDeactivate: () => {
      'worklet';
      if (armed.value) scheduleOnRN(reply);
      armed.value = false;
      x.value = withSpring(0, { damping: 18, stiffness: 220 });
    },
  });

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const arrow = useAnimatedStyle(() => ({
    opacity: interpolate(dir * x.value, [8, REPLY_AT], [0, 1], 'clamp'),
    transform: [{ scale: interpolate(dir * x.value, [8, REPLY_AT], [0.6, 1], 'clamp') }],
  }));

  const corner = 6;
  const bubbleRadius = {
    borderRadius: radius.lg,
    // the tail corner sits on the sender's side; inner corners of a run stay tight
    borderTopLeftRadius: !m.mine && !first ? corner : radius.lg,
    borderBottomLeftRadius: !m.mine && !last ? corner : !m.mine ? corner : radius.lg,
    borderTopRightRadius: m.mine && !first ? corner : radius.lg,
    borderBottomRightRadius: m.mine ? corner : radius.lg,
  };
  const status = failed ? 'Not sent · Tap to retry' : m.status === 'pending' ? 'Pending review' : m.id.startsWith('sending:') ? 'Sending…' : time(m.createdAt);

  return (
    <View style={{ marginTop: first ? spacing[3] : 2 }}>
      {day ? <Text variant="micro" muted accessibilityRole="header" style={{ textAlign: 'center', marginTop: spacing[2], marginBottom: spacing[3] }}>{day}</Text> : null}
      <View>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', [m.mine ? 'right' : 'left']: 0, top: 0, bottom: last ? 16 : 0, justifyContent: 'center' }, arrow]}>
        <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surfaceRaised }}>
          <Icon name="arrow-undo" size={16} color={c.text} />
        </View>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing[2], justifyContent: m.mine ? 'flex-end' : 'flex-start' }, slide]}
          accessible
          accessibilityLabel={`${m.mine ? 'You' : m.author ? `@${m.author}` : 'Them'}${m.replyTo ? `, replying to ${who(m.replyTo)}` : ''}: ${m.body}. ${status}`}
          accessibilityActions={[
            ...(canReply ? [{ name: 'reply', label: 'Reply' }] : []),
            ...(failed ? [{ name: 'retry', label: 'Try again or delete' }] : []),
            ...(showAvatar && onOpenAuthor ? [{ name: 'profile', label: `Open @${m.author}` }] : []),
          ]}
          onAccessibilityAction={(e) => {
            const a = e.nativeEvent.actionName;
            if (a === 'reply') reply();
            else if (a === 'retry') onFailed(m);
            else if (a === 'profile') onOpenAuthor?.(m.author!);
          }}>
          {showAvatar ? (
            <View style={{ width: 28, marginBottom: last ? 18 : 0 }}>
              {last ? (
                <Pressable onPress={() => onOpenAuthor?.(m.author!)} hitSlop={8}>
                  <Avatar handle={m.author!} color={m.authorColor ?? c.accent} photoUrl={m.authorPhoto} size={28} />
                </Pressable>
              ) : null}
            </View>
          ) : null}
          <View style={{ maxWidth: '78%', gap: 2, alignItems: m.mine ? 'flex-end' : 'flex-start' }}>
            {first && showAvatar ? <Text variant="micro" color={c.accentGlow} onPress={() => onOpenAuthor?.(m.author!)} style={{ marginLeft: 4 }}>{`@${m.author}`}</Text> : null}
            {m.replyTo ? <Quote r={m.replyTo} mine={m.mine} onPress={onQuote} /> : null}
            <Pressable disabled={!failed} onPress={() => onFailed(m)} style={[{
              opacity: failed ? 0.6 : 1, paddingHorizontal: spacing[3], paddingVertical: spacing[2],
              backgroundColor: m.mine ? c.accent : c.surfaceRaised,
              borderWidth: flash ? 2 : 0, borderColor: c.accentGlow,
            }, bubbleRadius]}>
              <Text variant="callout" color={m.mine ? '#FFFFFF' : c.text}>{m.body}</Text>
            </Pressable>
            {last || m.status !== 'visible' || isUnsent(m.id) ? (
              <Text variant="micro" muted={!failed} color={failed ? c.danger : undefined} onPress={failed ? () => onFailed(m) : undefined} style={{ marginHorizontal: 4 }}>{status}</Text>
            ) : null}
          </View>
        </Animated.View>
      </GestureDetector>
      </View>
    </View>
  );
});

/** The quoted message drawn above a reply, slightly faded like Instagram. Tap to jump to it. */
function Quote({ r, mine, onPress }: { r: ChatReply; mine: boolean; onPress: (id: string) => void }) {
  const { c, spacing, radius } = useTheme();
  return (
    <Pressable onPress={() => onPress(r.id)} accessibilityRole="button" accessibilityLabel={`Go to the message from ${who(r)}`}
      style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 2, marginBottom: -2 }}>
      <Text variant="micro" muted style={{ marginHorizontal: 4 }}>
        {mine ? `You replied to ${who(r)}` : `Replied to ${r.mine ? 'you' : who(r)}`}
      </Text>
      <View style={{ flexDirection: 'row', gap: spacing[2], opacity: 0.75 }}>
        {mine ? null : <View style={{ width: 3, borderRadius: 2, backgroundColor: c.border }} />}
        <View style={{ paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderRadius: radius.lg, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, maxWidth: 240 }}>
          <Text variant="caption" muted numberOfLines={2}>{r.body}</Text>
        </View>
        {mine ? <View style={{ width: 3, borderRadius: 2, backgroundColor: c.border }} /> : null}
      </View>
    </Pressable>
  );
}

/** First load: bubble shapes at the bottom, where the messages will be. */
function ChatSkeleton() {
  const { spacing, radius } = useTheme();
  return (
    <SkeletonPulse style={{ gap: spacing[3] }}>
      {([['46%', true], ['62%', false], ['38%', false], ['55%', true]] as const).map(([w, mine], i) => (
        <SkeletonBlock key={i} width={w} height={38} radius={radius.lg} style={{ alignSelf: mine ? 'flex-end' : 'flex-start' }} />
      ))}
    </SkeletonPulse>
  );
}
