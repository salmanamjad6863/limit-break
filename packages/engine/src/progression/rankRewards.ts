/**
 * What every rank gives the moment its trial is passed. One table so the API (granting) and the app
 * (Rank Road, promotion ceremony) always agree.
 *
 * Cosmetics listed here are either `rankReward` items (granted automatically at that rank) or the
 * Rank Up achievement's frames, which the achievement already grants; both are shown together.
 */
import { RANKS, type Rank } from './ranks';

export interface RankReward {
  /** a title only this rank can wear */
  title: string;
  /** one-time Essence bonus on promotion */
  essence: number;
  /** cosmetic ids unlocked at this rank (frames, auras, outfits) */
  cosmetics: readonly string[];
  /** short perk line for the ceremony / Rank Road */
  perk: string;
}

export const RANK_REWARDS: Record<Exclude<Rank, 'E'>, RankReward> = {
  D: { title: 'Proven Hunter', essence: 100, cosmetics: ['frame-rank-d', 'aura-rank-d'], perk: 'Emerald seal and a living aura' },
  C: { title: 'Gatebreaker', essence: 250, cosmetics: ['frame-rank-c', 'aura-rank-c'], perk: 'Storm-blue current around your hero' },
  B: { title: 'Vanguard', essence: 500, cosmetics: ['frame-rank-b', 'aura-rank-b'], perk: 'Crystal sigil and orbiting shards' },
  A: { title: 'Ascendant', essence: 1000, cosmetics: ['frame-rank-a', 'aura-rank-a'], perk: 'Crimson crown and a flare aura' },
  S: { title: 'Sovereign', essence: 2500, cosmetics: ['frame-s', 'frame-rank-s', 'aura-rank-s'], perk: 'Golden storm crown. The rarest look in the game' },
};

const atLeast = (have: Rank, need: Rank) => RANKS.indexOf(have) >= RANKS.indexOf(need);

/** Rank titles a hunter of `rank` has earned (shaped like achievement titles so they share one list). */
export function rankTitles(rank: Rank): { title: string; achievementId: string; tier: number }[] {
  return (Object.keys(RANK_REWARDS) as Exclude<Rank, 'E'>[])
    .filter((r) => atLeast(rank, r))
    .map((r) => ({ title: RANK_REWARDS[r].title, achievementId: `rank-${r}`, tier: 0 }));
}
