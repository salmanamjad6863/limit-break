import type { FeatureKey } from '@lb/contracts';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Linking, Platform } from 'react-native';
import { useFeatureGates } from './features';
import { NO_SUBSCRIPTION, type Subscription } from './plans';
import { usePreview } from './preview';
import { purchases } from './purchases';

/** The hunter's plan. Real subscriptions will come from the store here; until then everyone is on Free. */
export function useSubscription(): Subscription {
  const preview = usePreview();
  return preview.on ? preview.subscription : NO_SUBSCRIPTION;
}

/** May the app show prices? Only when the server sells Premium AND a store is connected to take the payment. */
export function useCanSell(): boolean {
  const sells = useFeatureGates()?.paywallEnabled ?? false;
  const preview = usePreview();
  return preview.on || (sells && purchases.connected);
}

export function usePlans() {
  const canSell = useCanSell();
  const { pricesFail, subscription } = usePreview();
  return useQuery({
    queryKey: ['plans', pricesFail, subscription.status === 'expired'],
    enabled: canSell,
    queryFn: () => purchases.plans(),
    retry: false,
    staleTime: 60 * 60_000,
    meta: { persist: false },
  });
}

export type PaywallFrom = 'onboarding' | 'feature' | 'level10' | 'settings';

export const openPaywall = (from: PaywallFrom, feature?: FeatureKey) =>
  router.push(`/paywall?from=${from}${feature ? `&feature=${feature}` : ''}`);

/** Home with the plans on top: the one time they are shown unasked, right after the first win. "Continue free" lands on Home. */
export const enterWithOffer = () => {
  router.replace('/');
  openPaywall('onboarding');
};

export const storeName = Platform.OS === 'android' ? 'Google Play' : 'the App Store';

/** The store's own page: the only place a subscription can be cancelled or its payment method changed. */
export const openStoreSubscriptions = () =>
  void Linking.openURL(Platform.OS === 'android' ? 'https://play.google.com/store/account/subscriptions' : 'https://apps.apple.com/account/subscriptions');
