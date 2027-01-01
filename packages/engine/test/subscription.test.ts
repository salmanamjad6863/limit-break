import { describe, expect, it } from 'vitest';
import { crossesOfferLevel, daysLeft, hasPremiumAccess, planNotice, trialDates, yearlySavingPct } from '../src';

const at = (iso: string) => new Date(iso);

describe('subscription rules', () => {
  it('keeps premium on through cancellation and payment retries, and off once it is over', () => {
    expect((['trial', 'active', 'ending', 'billingIssue'] as const).every(hasPremiumAccess)).toBe(true);
    expect((['free', 'expired'] as const).some(hasPremiumAccess)).toBe(false);
  });

  it('works out the yearly saving and never shows a negative one', () => {
    expect(yearlySavingPct(9.99, 59.99)).toBe(50);
    expect(yearlySavingPct(5, 60)).toBe(0);
    expect(yearlySavingPct(5, 80)).toBe(0);
    expect(yearlySavingPct(0, 60)).toBe(0);
  });

  it('reminds two days before the first charge', () => {
    const t = trialDates(at('2027-01-02T10:00:00Z'));
    expect(t.remindDay).toBe(5);
    expect(t.remindAt.toISOString()).toBe('2027-01-07T10:00:00.000Z');
    expect(t.endsAt.toISOString()).toBe('2027-01-09T10:00:00.000Z');
  });

  it('counts a started day as a day left', () => {
    expect(daysLeft(at('2027-01-09T10:00:00Z'), at('2027-01-08T12:00:00Z'))).toBe(1);
    expect(daysLeft(at('2027-01-09T10:00:00Z'), at('2027-01-10T12:00:00Z'))).toBe(0);
  });

  it('shows a Home notice only for a failed payment or a trial about to be charged', () => {
    const now = at('2027-01-02T10:00:00Z');
    expect(planNotice({ status: 'billingIssue', endsAt: null }, now)).toBe('billingIssue');
    expect(planNotice({ status: 'trial', endsAt: '2027-01-04T09:00:00Z' }, now)).toBe('trialEnding');
    expect(planNotice({ status: 'trial', endsAt: '2027-01-08T09:00:00Z' }, now)).toBeNull();
    // cancelled during the trial: nothing will be charged, so nothing to warn about
    expect(planNotice({ status: 'ending', endsAt: '2027-01-03T09:00:00Z' }, now)).toBeNull();
  });

  it('offers once, when level 10 is crossed', () => {
    expect(crossesOfferLevel(9, 10)).toBe(true);
    expect(crossesOfferLevel(8, 12)).toBe(true);
    expect(crossesOfferLevel(10, 11)).toBe(false);
  });
});
