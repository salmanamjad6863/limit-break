import { TRIAL_DAYS, type SubscriptionStatus } from '@lb/engine';

export type PlanId = 'annual' | 'monthly';

export interface Plan {
  id: PlanId;
  /** the product in App Store Connect / Google Play (SYSTEMS.md §7.3) */
  productId: string;
  price: number;
  currency: string;
  /** free days before the first charge; 0 = no trial, or this person already used it */
  trialDays: number;
}

export interface Subscription {
  status: SubscriptionStatus;
  planId: PlanId | null;
  /** trial: first charge · active: next renewal · ending / expired: last day of access */
  endsAt: string | null;
}

export const NO_SUBSCRIPTION: Subscription = { status: 'free', planId: null, endsAt: null };

/**
 * US launch prices. Only the preview uses them: once payments are connected the plans, prices, currency and
 * trial come from the store, so every country sees its own price.
 */
export const LAUNCH_PLANS: readonly Plan[] = [
  { id: 'annual', productId: 'lb_awakened_annual', price: 59.99, currency: 'USD', trialDays: TRIAL_DAYS },
  { id: 'monthly', productId: 'lb_awakened_monthly', price: 9.99, currency: 'USD', trialDays: 0 },
];

export const planName = (id: PlanId) => (id === 'annual' ? 'Yearly' : 'Monthly');
export const planPeriod = (id: PlanId) => (id === 'annual' ? 'year' : 'month');

export const money = (amount: number, currency: string) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);

/** "$59.99 a year" */
export const planPrice = (p: Plan) => `${money(p.price, p.currency)} a ${planPeriod(p.id)}`;

/** One line for the Settings row. */
export const planLabel = (s: Subscription): string => {
  const until = s.endsAt ? longDate(s.endsAt) : '';
  switch (s.status) {
    case 'trial': return `Awakened · free trial until ${until}`;
    case 'active': return `Awakened · renews ${until}`;
    case 'ending': return `Awakened · ends ${until}`;
    case 'billingIssue': return 'Awakened · payment needs attention';
    default: return 'Free';
  }
};

export const longDate = (d: Date | string) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
