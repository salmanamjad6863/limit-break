/** Subscription rules (SYSTEMS.md §7): what a plan status allows, and the numbers a pricing screen shows. */

/**
 * free: never subscribed · trial: free trial running · active: paid and renewing · ending: cancelled, still paid up ·
 * billingIssue: the store is retrying a failed payment (access stays on meanwhile) · expired: was subscribed, now over
 */
export type SubscriptionStatus = 'free' | 'trial' | 'active' | 'ending' | 'billingIssue' | 'expired';

export const TRIAL_DAYS = 7;
/** the "your trial ends soon" reminder comes this many days before the first charge */
export const TRIAL_REMINDER_DAYS = 2;
/** reaching this level offers Awakened on the celebration screen */
export const OFFER_LEVEL = 10;

const DAY_MS = 86_400_000;

export const hasPremiumAccess = (s: SubscriptionStatus): boolean => s !== 'free' && s !== 'expired';

/** What 12 monthly payments cost more than one yearly payment, in whole percent. 0 when yearly isn't cheaper. */
export function yearlySavingPct(monthly: number, yearly: number): number {
  if (!(monthly > 0) || !(yearly >= 0)) return 0;
  return Math.max(0, Math.round((1 - yearly / (monthly * 12)) * 100));
}

/** Key dates of a trial that starts now: the reminder and the first charge. */
export function trialDates(start: Date, days = TRIAL_DAYS): { remindAt: Date; endsAt: Date; remindDay: number } {
  const remindDay = Math.max(1, days - TRIAL_REMINDER_DAYS);
  return { remindAt: new Date(start.getTime() + remindDay * DAY_MS), endsAt: new Date(start.getTime() + days * DAY_MS), remindDay };
}

/** Whole days left, counting a started day as one. Never negative. */
export const daysLeft = (endsAt: Date, now: Date): number => Math.max(0, Math.ceil((endsAt.getTime() - now.getTime()) / DAY_MS));

/** The two moments worth a notice on Home: a failed payment, and a trial about to turn into a charge. */
export function planNotice(s: { status: SubscriptionStatus; endsAt: string | null }, now: Date): 'billingIssue' | 'trialEnding' | null {
  if (s.status === 'billingIssue') return 'billingIssue';
  if (s.status === 'trial' && s.endsAt && daysLeft(new Date(s.endsAt), now) <= TRIAL_REMINDER_DAYS) return 'trialEnding';
  return null;
}

export const crossesOfferLevel = (from: number, to: number): boolean => from < OFFER_LEVEL && to >= OFFER_LEVEL;
