import { gameDate } from '@lb/engine';
import { LinearGradient } from 'expo-linear-gradient';
import { useMemo } from 'react';
import { View } from 'react-native';
import { useTrainingProfile } from '@/features/training';
import { useTheme } from '@/theme';
import { Text } from '@/ui';

const DAY = 86_400_000;
const DAYS = 14;
const H = 112;
const shift = (iso: string, d: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * DAY).toISOString().slice(0, 10);
const weekday = (iso: string) => 'SMTWTFS'[new Date(`${iso}T12:00:00Z`).getUTCDay()]!;

/**
 * XP per day for the last 14 days. The API only sends days with XP, so every day is laid out here:
 * quiet days stay as small stubs and one good day never stretches into a full-width block.
 */
export function XpChart({ days }: { days: readonly { date: string; xp: number }[] }) {
  const { c, spacing, radius } = useTheme();
  const tz = useTrainingProfile().timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const today = gameDate(new Date(), tz);

  const slots = useMemo(() => {
    const byDate = new Map(days.map((d) => [d.date, d.xp]));
    return Array.from({ length: DAYS }, (_, i) => {
      const date = shift(today, i - (DAYS - 1));
      return { date, xp: byDate.get(date) ?? 0 };
    });
  }, [days, today]);

  const total = slots.reduce((s, d) => s + d.xp, 0);
  const active = slots.filter((d) => d.xp > 0);
  const best = Math.max(0, ...slots.map((d) => d.xp));
  const avg = active.length ? Math.round(total / active.length) : 0;
  const scale = Math.max(best, 100); // a 20 XP day shouldn't look like a max-effort day

  return (
    <View style={{ gap: spacing[4] }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <View>
          <Text variant="title" color={c.text}>{`${total.toLocaleString()} XP`}</Text>
          <Text variant="caption" muted>{`${active.length} of ${DAYS} days active`}</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: spacing[4] }}>
          <Stat label="Best day" value={best} />
          <Stat label="Avg / active day" value={avg} />
        </View>
      </View>

      <View accessibilityLabel={`XP per day, last ${DAYS} days. ${total} XP total, best day ${best}.`}
        style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: H }}>
        {slots.map((d) => {
          const isToday = d.date === today;
          const h = d.xp ? Math.max(10, (d.xp / scale) * H) : 4;
          return (
            <View key={d.date} style={{ flex: 1, height: H, justifyContent: 'flex-end', alignItems: 'center' }}>
              {d.xp && d.xp === best ? (
                <Text variant="micro" color={c.accentGlow} numberOfLines={1} style={{ marginBottom: 4, minWidth: 30, textAlign: 'center' }}>{d.xp}</Text>
              ) : null}
              {d.xp ? (
                <LinearGradient colors={isToday ? [c.accentGlow, c.accent] : [c.accent, `${c.accent}99`]}
                  style={{ width: '100%', height: h, borderRadius: radius.sm, borderWidth: isToday ? 1 : 0, borderColor: c.accentGlow }} />
              ) : (
                <View style={{ width: '100%', height: h, borderRadius: 2, backgroundColor: isToday ? `${c.accentGlow}66` : c.track }} />
              )}
            </View>
          );
        })}
      </View>

      <View style={{ flexDirection: 'row', gap: 6, marginTop: -spacing[2] }}>
        {slots.map((d) => (
          <Text key={d.date} variant="micro" color={d.date === today ? c.accentGlow : c.textMuted} style={{ flex: 1, textAlign: 'center' }}>
            {weekday(d.date)}
          </Text>
        ))}
      </View>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Text variant="headline" color={c.text}>{value.toLocaleString()}</Text>
      <Text variant="micro" muted>{label}</Text>
    </View>
  );
}
