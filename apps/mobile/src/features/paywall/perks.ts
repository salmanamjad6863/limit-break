import { programs, starterProgramIds } from '@lb/content';
import type { FeatureKey } from '@lb/contracts';
import type { IconName } from '@/ui';

/**
 * What Awakened gives, in words. ONLY features that work today: selling something that isn't built gets an app
 * rejected and people refunded. When a planned feature ships, move it up from PLANNED.
 */
export const PERKS: readonly { key: FeatureKey; icon: IconName; title: string; body: string; headline: string }[] = [
  {
    key: 'allPrograms', icon: 'barbell', title: `All ${programs.length} training programs`,
    body: `${programs.length - starterProgramIds.size} more than Free, for home and gym.`,
    headline: 'Unlock every program',
  },
  {
    key: 'adaptiveTdee', icon: 'analytics', title: 'A calorie target that learns',
    body: 'Uses your own food log and weight to update your target each week.',
    headline: 'Calories that learn from you',
  },
];

/** In the plan (SYSTEMS.md §7.2) but not built yet: shown only in Settings, and only while nothing is for sale. */
export const PLANNED: readonly string[] = ['Photo and voice food logging', 'Deeper Shadow-Self and muscle stats', 'Season track with exclusive looks', '2 extra Streak Shields a month'];

export const FREE_PERKS: readonly string[] = [
  'Daily, Side and Penalty Quests', 'Levels, ranks and Rank Trials', 'Unlimited workout logging',
  `${starterProgramIds.size} starter programs`, 'Food log with barcode scanning', 'Friends, guilds and raids',
];
