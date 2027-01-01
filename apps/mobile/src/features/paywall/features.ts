import type { FeatureKey } from '@lb/contracts';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/features/session';
import { api, unwrap } from '@/lib/api';

export type FeaturesResponse = {
  paywallEnabled: boolean;
  features: Record<FeatureKey, { tier: 'free' | 'premium'; enabled: boolean }>;
};

/** The server's feature gates. Shared by useFeature() and useCanSell(). */
export function useFeatureGates() {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: ['features'],
    enabled: status === 'signedIn',
    queryFn: async () => unwrap<FeaturesResponse>(await api.features.$get()),
    staleTime: 5 * 60_000,
  }).data;
}
