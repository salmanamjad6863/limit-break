import { Redirect } from 'expo-router';
import { useState } from 'react';
import { ChatView, type ChatReply, type ChatRow } from '@/features/social/ChatView';
import { ScreenHeader } from '@/ui';

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

/** Sample guild chat: how other hunters' messages, runs and replies look. */
const SAMPLE: ChatRow[] = [
  { id: 'z1', author: 'kai.runs', mine: false, status: 'visible', createdAt: ago(3 * 1440), body: 'New boss spawned. 6 days to go.' },
  { id: 'z2', mine: true, status: 'visible', createdAt: ago(1440), body: 'Logged a push day. Took a chunk off it.' },
  { id: 'a1', author: 'iron.vex', mine: false, status: 'visible', createdAt: ago(42), body: 'Raid boss is at 38% HP. Who’s training tonight?' },
  { id: 'a2', author: 'iron.vex', mine: false, status: 'visible', createdAt: ago(41), body: 'Leg day counts double this week 🦵' },
  { id: 'a3', author: 'nova.lifts', mine: false, status: 'visible', createdAt: ago(35), body: 'Me. Squats at 7pm, then 20 min run.' },
  { id: 'a4', mine: true, status: 'visible', createdAt: ago(30), body: 'In. Going for a new deadlift PR 💪',
    replyTo: { id: 'a1', body: 'Raid boss is at 38% HP. Who’s training tonight?', authorHandle: 'iron.vex', mine: false } },
  { id: 'a5', author: 'nova.lifts', mine: false, status: 'visible', createdAt: ago(12), body: 'Let’s go! What’s your current PR?',
    replyTo: { id: 'a4', body: 'In. Going for a new deadlift PR 💪', authorHandle: null, mine: true } },
  { id: 'a6', author: 'kai.runs', mine: false, status: 'visible', createdAt: ago(6), body: 'Finished 5k in 24:10. Boss took a hit 🔥' },
  { id: 'failed:a7', mine: true, status: 'visible', createdAt: ago(1), body: 'This one didn’t go through.' },
];

/** Dev-only preview of guild chat with sample hunters. Swipe others' messages right, your own left, to reply. Not reachable in release builds. */
export default function ChatPreview() {
  const [rows, setRows] = useState(SAMPLE);
  if (!__DEV__) return <Redirect href="/" />;
  const send = (body: string, replyTo: ChatReply | null) =>
    setRows((r) => [{ id: `local-${Date.now()}`, body, mine: true, status: 'visible', createdAt: new Date().toISOString(), replyTo }, ...r]);
  return (
    <ChatView
      header={<ScreenHeader title="Test Hunters · preview" />}
      note="Sample messages. Swipe a message to reply."
      rows={rows}
      onSend={send}
      onRetry={(m) => setRows((r) => r.map((x) => (x.id === m.id ? { ...x, id: 'a7' } : x)))}
      onDiscard={(m) => setRows((r) => r.filter((x) => x.id !== m.id))}
      placeholder="Message the guild…"
      maxLength={500}
      empty="No messages yet."
    />
  );
}
