import { memo, useEffect, useState } from 'react';
import type { StyleProp, TextStyle } from 'react-native';
import { useTheme } from '@/theme';
import { Pill, Text } from '@/ui';
import { Ring } from '@/ui/fx';
import { mmss } from './format';

/**
 * Leaf clocks for the workout session. Each owns its own interval so a tick
 * re-renders only the few nodes showing the time, never the whole screen.
 */

/** Current time, refreshed every `ms` while `enabled`. Use only inside small leaf components. */
export function useNow(ms: number, enabled = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms, enabled]);
  return now;
}

/** Header pill showing time since the workout started. */
export const ElapsedPill = memo(function ElapsedPill({ startedAt }: { startedAt: string }) {
  const now = useNow(500);
  const elapsed = Math.floor((now - Date.parse(startedAt)) / 1000);
  return <Pill icon="time-outline" label={mmss(elapsed)} />;
});

/** Rest countdown ring + mm:ss. Renders nothing interactive; the parent owns the buttons. */
export const RestRing = memo(function RestRing({
  restUntil,
  restTotal,
  compact,
  gymMode,
}: {
  restUntil: number;
  restTotal: number;
  compact: boolean;
  gymMode: boolean;
}) {
  const { c } = useTheme();
  const now = useNow(500);
  const restLeft = restUntil > now ? Math.ceil((restUntil - now) / 1000) : 0;
  return (
    <Ring
      ratio={restLeft / Math.max(1, restTotal || restLeft)}
      size={compact ? 56 : gymMode ? 112 : 84}
      stroke={compact ? 6 : gymMode ? 10 : 8}
      color={c.accent}
    >
      <Text variant="stat" style={{ fontSize: compact ? 15 : gymMode ? 28 : 22, lineHeight: compact ? 18 : gymMode ? 32 : 26 }}>
        {mmss(restLeft)}
      </Text>
    </Ring>
  );
});

/** Stopwatch text for a timed set: ticks only while `running`, otherwise shows 0:00. */
export const SetStopwatch = memo(function SetStopwatch({
  running,
  startedAt,
  color,
  style,
}: {
  running: boolean;
  startedAt: number;
  color: string;
  style?: StyleProp<TextStyle>;
}) {
  const now = useNow(250, running);
  const elapsed = running ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  return (
    <Text variant="stat" color={color} style={style}>
      {mmss(elapsed)}
    </Text>
  );
});
