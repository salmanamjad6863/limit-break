import { features } from '@lb/content';
import type { FeatureKey } from '@lb/contracts';
import { hasPremiumAccess } from '@lb/engine';
import { useFeatureGates } from './features';
import { usePreview } from './preview';

/**
 * SYSTEMS.md §7.1 — the ONLY way the app checks premium access.
 * The server decides; until it answers (or in demo mode) everything is enabled,
 * matching PAYWALL_ENABLED=false during the build. The dev preview can lock features to show the locked screens.
 */
export function useFeature(key: FeatureKey): { enabled: boolean; tier: 'free' | 'premium' } {
  const entry = useFeatureGates()?.features[key];
  const preview = usePreview();
  const tier = entry?.tier ?? features[key];
  if (preview.on) return { tier, enabled: tier === 'free' || hasPremiumAccess(preview.subscription.status) };
  return { enabled: entry?.enabled ?? true, tier };
}
