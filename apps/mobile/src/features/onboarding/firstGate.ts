import { create } from 'zustand';
import { storage } from '@/lib/storage';

/**
 * The First Gate: the guided first quest right after the Awakening. Its result is carried to the
 * "Gate cleared" screen here (in memory), and a stored flag remembers that it was cleared, which
 * Home uses for the setup checklist and the "Save your progress" prompt.
 */
const CLEARED = 'lb.firstGate.clearedAt';
const SETUP_SEEN = 'lb.setup.seen.';
const SETUP_HIDDEN = 'lb.setup.hiddenAt';
const NEW_AT = 'lb.setup.newAt';
const SETUP_DAYS = 14;

type Result = { status: 'pending' } | { status: 'done'; xp: number; completed: boolean } | { status: 'failed' };

export const useFirstGate = create<{ result: Result | null; setResult: (r: Result | null) => void }>()((set) => ({
  result: null,
  setResult: (result) => set({ result }),
}));

export const firstGate = {
  /** set when an Awakening finishes on this phone: only new hunters get the setup checklist */
  markNew: () => storage.set(NEW_AT, Date.now()),
  /** new hunter, within the first two weeks, checklist not hidden */
  setupOpen: (now = Date.now()) => {
    const at = storage.getNumber(NEW_AT) ?? 0;
    return at > 0 && now - at < SETUP_DAYS * 86_400_000 && !((storage.getNumber(SETUP_HIDDEN) ?? 0) > 0);
  },
  markCleared: () => storage.set(CLEARED, Date.now()),
  cleared: () => (storage.getNumber(CLEARED) ?? 0) > 0,
  /** setup items that are done once opened (their screen saves its own values) */
  markSeen: (id: string) => storage.set(`${SETUP_SEEN}${id}`, Date.now()),
  seen: (id: string) => (storage.getNumber(`${SETUP_SEEN}${id}`) ?? 0) > 0,
  hideSetup: () => storage.set(SETUP_HIDDEN, Date.now()),
};
