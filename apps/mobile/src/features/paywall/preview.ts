import { create } from 'zustand';
import { NO_SUBSCRIPTION, type Subscription } from './plans';

/**
 * Development only: a pretend store, so every pricing screen and state can be seen before real payments exist.
 * Kept in memory (a reload turns it off) and never on in a release build. Controls: Settings → Your plan.
 */
export type PreviewOutcome = 'purchased' | 'pending' | 'cancelled' | 'failed';

interface PreviewState {
  on: boolean;
  subscription: Subscription;
  outcome: PreviewOutcome;
  pricesFail: boolean;
  set: (p: Partial<Pick<PreviewState, 'on' | 'subscription' | 'outcome' | 'pricesFail'>>) => void;
}

const useStore = create<PreviewState>()((set) => ({
  on: false,
  subscription: NO_SUBSCRIPTION,
  outcome: 'purchased',
  pricesFail: false,
  set: (p) => set(p),
}));

export const usePreview = () => {
  const s = useStore();
  return { ...s, on: __DEV__ && s.on };
};

export const previewState = () => {
  const s = useStore.getState();
  return { ...s, on: __DEV__ && s.on };
};
