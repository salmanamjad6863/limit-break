import { useEffect, type ReactNode } from 'react';
import { View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '@/theme';
import { Card } from './Card';

/** Subtle opacity pulse (UI thread). Wrap a group of static blocks so they breathe together. */
export function SkeletonPulse({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduce = useReducedMotion();
  const o = useSharedValue(1);
  useEffect(() => {
    if (reduce) return;
    o.set(withRepeat(withTiming(0.45, { duration: 800, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => cancelAnimation(o);
  }, [reduce, o]);
  const animated = useAnimatedStyle(() => ({ opacity: o.get() }));
  return (
    <Animated.View style={[style, animated]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {children}
    </Animated.View>
  );
}

/** Static placeholder block (no animation of its own — put it inside a SkeletonPulse). */
export function SkeletonBlock({
  width = '100%',
  height = 14,
  radius,
  style,
}: {
  width?: DimensionValue;
  height?: DimensionValue;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { c, radius: r } = useTheme();
  return <View style={[{ width, height, borderRadius: radius ?? r.sm, backgroundColor: c.border }, style]} />;
}

/** A single pulsing placeholder block. */
export function Skeleton(props: React.ComponentProps<typeof SkeletonBlock>) {
  return (
    <SkeletonPulse>
      <SkeletonBlock {...props} />
    </SkeletonPulse>
  );
}

/** Lines of placeholder text; the last line is shorter. */
export function SkeletonLines({ lines = 2, lineHeight = 12 }: { lines?: number; lineHeight?: number }) {
  const { spacing } = useTheme();
  return (
    <View style={{ gap: spacing[2] }}>
      {Array.from({ length: lines }, (_, i) => (
        <SkeletonBlock key={i} height={lineHeight} width={i === lines - 1 && lines > 1 ? '60%' : '100%'} />
      ))}
    </View>
  );
}

/** Card-shaped placeholder: optional icon + heading row, then text lines, optional fixed body height. */
export function SkeletonCard({
  lines = 2,
  icon = false,
  height,
  style,
}: {
  lines?: number;
  icon?: boolean;
  /** extra body block height (charts, rings, big numbers) */
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { spacing, radius } = useTheme();
  return (
    <Card style={style}>
      <SkeletonPulse style={{ gap: spacing[3] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
          {icon ? <SkeletonBlock width={44} height={44} radius={12} /> : null}
          <View style={{ flex: 1, gap: spacing[2] }}>
            <SkeletonBlock width="55%" height={18} />
            <SkeletonBlock width="35%" height={11} />
          </View>
        </View>
        {height ? <SkeletonBlock height={height} radius={radius.md} /> : null}
        {lines > 0 ? <SkeletonLines lines={lines} /> : null}
      </SkeletonPulse>
    </Card>
  );
}

/** List-in-a-card placeholder (settings rows, title pickers): avatar + two lines per row. */
export function SkeletonList({ rows = 4, avatar = 40 }: { rows?: number; avatar?: number }) {
  const { c, spacing, radius } = useTheme();
  return (
    <Card padded={false}>
      <SkeletonPulse>
        {Array.from({ length: rows }, (_, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3], padding: spacing[3], paddingHorizontal: spacing[4], borderTopWidth: i ? 1 : 0, borderColor: c.border }}>
            {avatar ? <SkeletonBlock width={avatar} height={avatar} radius={radius.pill} /> : null}
            <View style={{ flex: 1, gap: 6 }}>
              <SkeletonBlock width="50%" height={14} />
              <SkeletonBlock width="30%" height={10} />
            </View>
          </View>
        ))}
      </SkeletonPulse>
    </Card>
  );
}

/** Screen-level wrapper: announces "Loading" once to screen readers and stacks the placeholders. */
export function SkeletonStack({ children, gap }: { children: ReactNode; gap?: number }) {
  const { spacing } = useTheme();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ gap: gap ?? spacing[5] }}>
      {children}
    </View>
  );
}
