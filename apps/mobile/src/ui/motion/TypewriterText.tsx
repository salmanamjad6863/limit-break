import { useEffect, useState } from 'react';
import { useReducedMotion } from 'react-native-reanimated';
import { Text } from '../Text';

/** System-message reveal: characters type in, with a blinking block cursor while typing. */
export function TypewriterText({
  text,
  speedMs = 28,
  delayMs = 0,
  ...rest
}: Omit<React.ComponentProps<typeof Text>, 'children'> & { text: string; speedMs?: number; delayMs?: number }) {
  const reduce = useReducedMotion();
  const [typed, setTyped] = useState(0);
  const [forText, setForText] = useState(text);
  // a new text starts typing from the beginning (reset during render, not in the effect)
  if (forText !== text) {
    setForText(text);
    setTyped(0);
  }
  const count = reduce ? text.length : typed;

  useEffect(() => {
    if (reduce) return;
    let interval: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      interval = setInterval(() => {
        setTyped((c) => {
          if (c >= text.length) {
            clearInterval(interval);
            return c;
          }
          return c + 1;
        });
      }, speedMs);
    }, delayMs);
    return () => {
      clearTimeout(start);
      clearInterval(interval);
    };
  }, [text, speedMs, delayMs, reduce]);

  const typing = count < text.length;
  return (
    <Text {...rest}>
      {text.slice(0, count)}
      {typing ? '▌' : ''}
    </Text>
  );
}
