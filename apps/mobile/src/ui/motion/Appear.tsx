import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

/** Per-slot stagger, max delay and fade duration: the whole entrance finishes within ~350ms. */
const STAGGER_MS = 30;
const MAX_DELAY_MS = 150;
const DURATION_MS = 200;

/**
 * Staggered entrance (fade + rise) that plays once per screen instance, on its first focus
 * (so tabs pre-mounted while hidden still animate when first shown). Re-focusing the screen
 * never replays it. Short by design and never blocks touches (no pointerEvents changes).
 * `index` sets the stagger slot.
 */
export function Appear({
  children,
  index = 0,
  style,
}: {
  children: ReactNode;
  index?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduce = useReducedMotion();
  const p = useSharedValue(reduce ? 1 : 0);
  const played = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (played.current) return;
      played.current = true;
      if (reduce) {
        p.set(1);
        return;
      }
      const delay = Math.min(Math.max(0, index) * STAGGER_MS, MAX_DELAY_MS);
      p.set(withDelay(delay, withTiming(1, { duration: DURATION_MS, easing: Easing.out(Easing.cubic) })));
    }, [index, reduce, p]),
  );

  const animated = useAnimatedStyle(() => ({
    opacity: interpolate(p.get(), [0, 1], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(p.get(), [0, 1], [10, 0], Extrapolation.CLAMP) }],
  }));

  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
