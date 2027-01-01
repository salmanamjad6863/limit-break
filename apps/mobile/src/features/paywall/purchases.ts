import { trialDates } from '@lb/engine';
import { LAUNCH_PLANS, type Plan } from './plans';
import { previewState } from './preview';

export type PurchaseResult =
  | 'purchased'
  /** waiting for a parent's approval or a slow payment method */
  | 'pending'
  | 'cancelled'
  | 'failed';
export type RestoreResult = 'restored' | 'nothing' | 'failed';

/**
 * The one place that talks to a store. Real payments (RevenueCat, SYSTEMS.md §7.4) replace the bodies below;
 * the screens only know these three calls. Until then nothing can be bought: `connected` is false, which keeps
 * every pricing screen out of release builds, and only the dev preview answers.
 */
export const purchases = {
  connected: false,

  async plans(): Promise<readonly Plan[]> {
    const p = previewState();
    if (!p.on) throw new Error('No store connected');
    await wait(500);
    if (previewState().pricesFail) throw new Error('Preview: prices failed');
    // the free trial is for first-time subscribers
    return p.subscription.status === 'expired' ? LAUNCH_PLANS.map((x) => ({ ...x, trialDays: 0 })) : LAUNCH_PLANS;
  },

  async buy(plan: Plan): Promise<PurchaseResult> {
    const p = previewState();
    if (!p.on) return 'failed';
    await wait(1100);
    if (p.outcome === 'purchased') {
      const end = plan.trialDays ? trialDates(new Date(), plan.trialDays).endsAt : renewal(plan);
      p.set({ subscription: { status: plan.trialDays ? 'trial' : 'active', planId: plan.id, endsAt: end.toISOString() } });
    }
    return p.outcome;
  },

  async restore(): Promise<RestoreResult> {
    const p = previewState();
    if (!p.on) return 'failed';
    await wait(900);
    if (p.outcome === 'failed') return 'failed';
    return p.subscription.status === 'free' || p.subscription.status === 'expired' ? 'nothing' : 'restored';
  },
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function renewal(plan: Plan): Date {
  const d = new Date();
  if (plan.id === 'annual') d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d;
}
