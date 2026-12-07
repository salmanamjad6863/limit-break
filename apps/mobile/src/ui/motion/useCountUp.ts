import { useEffect, useRef, useState } from 'react';
import {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedReaction,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

/** JS re-renders while counting are throttled to ~15fps; the final value always lands exactly. */
const FRAME_MS = 1000 / 15;

/**
 * Animates a number from its previous value to `target` (ease-out cubic).
 * The tween runs on the UI thread (reanimated); React only re-renders ~15 times/s while counting.
 * Unchanged targets do not re-animate.
 */
export function useCountUp(target: number, durationMs = 900, delayMs = 0): number {
  const reduce = useReducedMotion();
  const [value, setValue] = useState(reduce ? target : 0);
  const sv = useSharedValue(reduce ? target : 0);
  const lastEmit = useSharedValue(0);
  const animatedTo = useRef<number | null>(reduce ? target : null);

  useEffect(() => {
    if (reduce) {
      cancelAnimation(sv);
      sv.set(target);
      animatedTo.current = target;
      return;
    }
    if (animatedTo.current === target) return;
    animatedTo.current = target;
    sv.set(withDelay(delayMs, withTiming(target, { duration: durationMs, easing: Easing.out(Easing.cubic) })));
  }, [target, durationMs, delayMs, reduce, sv]);

  useEffect(() => () => cancelAnimation(sv), [sv]);

  useAnimatedReaction(
    () => sv.get(),
    (v, prev) => {
      if (v === prev) return;
      const now = Date.now();
      const done = v === target;
      if (!done && now - lastEmit.get() < FRAME_MS) return;
      lastEmit.set(now);
      runOnJS(setValue)(v);
    },
    [target],
  );

  return reduce ? target : value;
}
