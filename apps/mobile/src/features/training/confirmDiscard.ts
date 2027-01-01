import { Alert } from 'react-native';
import type { ActiveSession } from './session';

export const loggedSetCount = (a: ActiveSession | null) => Object.values(a?.logs ?? {}).reduce((n, l) => n + l.length, 0);

/** Logged sets can't be brought back, so throwing them away always asks first. Nothing logged: no question. */
export function confirmDiscard(a: ActiveSession | null, discard: () => void) {
  const n = loggedSetCount(a);
  if (!a || !n) return discard();
  Alert.alert(`Discard ${a.name}?`, `${n} logged ${n === 1 ? 'set' : 'sets'} will be deleted and earn no XP.`, [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: discard },
  ]);
}
