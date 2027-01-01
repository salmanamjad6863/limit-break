/**
 * Avatar Forge service (VISUALS.md §7 / docs/AVATAR.md).
 */
import type { AvatarLoadoutDto, AvatarMeResponse, BuyCosmeticInput, CosmeticDto, CosmeticSlot, EquipCosmeticInput } from '@lb/contracts';
import { achievementById, cosmeticById, cosmetics } from '@lb/content';
import type { PrismaClient } from '@lb/db';
import { gameDate, tierName } from '@lb/engine';
import { EssenceError, grantEssence } from './essence';

const RANKS = ['E', 'D', 'C', 'B', 'A', 'S'] as const;
const DEFAULTS: Record<CosmeticSlot, string | null> = {
  body: 'body-standard',
  hair: 'hair-shadow',
  outfit: 'outfit-training',
  accessory: null,
  aura: 'aura-spirit',
  prop: null,
  frame: 'frame-hunter',
};

export class AvatarError extends Error {
  constructor(public status: 400 | 403 | 404 | 409, message: string) {
    super(message);
  }
}

const emptyLoadout = (): AvatarLoadoutDto => ({
  body: DEFAULTS.body, hair: DEFAULTS.hair, outfit: DEFAULTS.outfit,
  accessory: null, aura: DEFAULTS.aura, prop: null, frame: DEFAULTS.frame,
});

function rankAtLeast(have: string, need: string | null) {
  if (!need) return true;
  // SOVEREIGN (above S) counts as S for every gate
  const h = have === 'SOVEREIGN' ? 'S' : have;
  return RANKS.indexOf(h as (typeof RANKS)[number]) >= RANKS.indexOf(need as (typeof RANKS)[number]);
}

/** achievement id → highest tier earned */
async function earnedTiers(prisma: PrismaClient, userId: string) {
  const rows = await prisma.achievementUnlock.findMany({ where: { userId }, select: { achievementId: true, tier: true } });
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.achievementId, Math.max(m.get(r.achievementId) ?? -1, r.tier));
  return m;
}
const earnedFor = (c: (typeof cosmetics)[number], earned: ReadonlyMap<string, number>) => !!c.unlock && (earned.get(c.unlock.achievement) ?? -1) >= c.unlock.tier;
const unlockText = (c: (typeof cosmetics)[number]) => {
  const a = c.unlock ? achievementById.get(c.unlock.achievement) : null;
  if (!c.unlock || !a) return null;
  const t = tierName(a, c.unlock.tier);
  return `Earn ${a.hidden ? 'a hidden achievement' : `${a.name} ${t.charAt(0).toUpperCase()}${t.slice(1)}`}`;
};

/** What the hunter has, in one round of reads; anything newly earned is granted on the way. */
async function loadInventory(prisma: PrismaClient, userId: string) {
  const [earned, state, profile, owned, row] = await Promise.all([
    earnedTiers(prisma, userId),
    prisma.hunterState.findUnique({ where: { userId } }),
    prisma.profile.findUnique({ where: { id: userId }, select: { heroClass: true } }),
    prisma.cosmeticOwned.findMany({ where: { userId }, select: { cosmeticId: true } }),
    prisma.avatarLoadout.findUnique({ where: { userId } }),
  ]);
  if (!state) throw new AvatarError(404, 'hunter not found');
  // Auto-grant free items with no rank/class gate, every item whose achievement tier is earned,
  // and every rank reward up to the hunter's rank.
  const have = new Set(owned.map((o) => o.cosmeticId));
  const missing = cosmetics.filter((c) => !have.has(c.id)
    && ((c.free && !c.rankLock && !c.classLock) || earnedFor(c, earned) || (!!c.rankReward && rankAtLeast(state.rank, c.rankReward))));
  if (missing.length) {
    await prisma.cosmeticOwned.createMany({ data: missing.map((c) => ({ userId, cosmeticId: c.id })), skipDuplicates: true });
    for (const c of missing) have.add(c.id);
  }
  if (!row) await prisma.avatarLoadout.upsert({ where: { userId }, create: { userId, ...emptyLoadout() }, update: {} });
  return { rank: state.rank, essence: state.essence, heroClass: profile?.heroClass ?? null, have, loadout: toLoadout(row) };
}
type Inventory = Awaited<ReturnType<typeof loadInventory>>;

function toLoadout(row: {
  body: string | null; hair: string | null; outfit: string | null; accessory: string | null;
  aura: string | null; prop: string | null; frame: string | null;
} | null): AvatarLoadoutDto {
  if (!row) return emptyLoadout();
  return {
    body: row.body, hair: row.hair, outfit: row.outfit, accessory: row.accessory,
    aura: row.aura, prop: row.prop, frame: row.frame,
  };
}

export async function getAvatarMe(prisma: PrismaClient, userId: string): Promise<AvatarMeResponse> {
  return avatarResponse(await loadInventory(prisma, userId));
}

function avatarResponse({ rank, essence, heroClass, have, loadout }: Inventory): AvatarMeResponse {
  const equipped = new Set(Object.values(loadout).filter(Boolean) as string[]);

  const catalog: CosmeticDto[] = cosmetics.map((c) => {
    let lockedReason: string | null = null;
    if (c.unlock && !have.has(c.id)) lockedReason = unlockText(c);
    else if (c.rankReward && !have.has(c.id)) lockedReason = `Reach ${c.rankReward}-Rank`;
    else if (!rankAtLeast(rank, c.rankLock)) lockedReason = `Requires ${c.rankLock}-Rank`;
    else if (c.classLock && c.classLock !== heroClass) lockedReason = `Requires ${c.classLock} class`;
    return {
      id: c.id, slot: c.slot, name: c.name, rarity: c.rarity, price: c.price, free: c.free,
      tint: c.tint, shape: c.shape, rankLock: c.rankLock, classLock: c.classLock,
      owned: have.has(c.id), equipped: equipped.has(c.id), lockedReason,
      unlock: c.unlock ?? null, style: c.style ?? null, colors: c.colors ?? null,
    };
  });

  return { essence, loadout, catalog };
}

/** Rank / class gates, for wearing and for buying. */
function assertAllowed(inv: Inventory, item: (typeof cosmetics)[number]) {
  if (!rankAtLeast(inv.rank, item.rankLock)) throw new AvatarError(403, `Requires ${item.rankLock}-Rank`);
  if (item.classLock && item.classLock !== inv.heroClass) throw new AvatarError(403, `Requires ${item.classLock} class`);
}

export async function equipCosmetic(prisma: PrismaClient, userId: string, input: EquipCosmeticInput) {
  const inv = await loadInventory(prisma, userId);
  if (input.cosmeticId) {
    const item = cosmeticById.get(input.cosmeticId);
    if (!item) throw new AvatarError(404, 'cosmetic not found');
    if (item.slot !== input.slot) throw new AvatarError(400, 'cosmetic does not fit that slot');
    if (!inv.have.has(item.id)) throw new AvatarError(403, 'you do not own this cosmetic');
    assertAllowed(inv, item);
  }
  const data = { [input.slot]: input.cosmeticId } as Record<string, string | null>;
  await prisma.avatarLoadout.upsert({
    where: { userId },
    create: { userId, ...emptyLoadout(), ...data },
    update: data,
  });
  return avatarResponse({ ...inv, loadout: { ...inv.loadout, ...data } });
}

export async function buyCosmetic(prisma: PrismaClient, userId: string, input: BuyCosmeticInput, timezone: string) {
  const item = cosmeticById.get(input.cosmeticId);
  if (!item) throw new AvatarError(404, 'cosmetic not found');
  const inv = await loadInventory(prisma, userId);
  if (inv.have.has(item.id)) return avatarResponse(inv);
  if (item.unlock) throw new AvatarError(403, unlockText(item) ?? 'earned from an achievement');
  if (item.rankReward) throw new AvatarError(403, `Reach ${item.rankReward}-Rank`);

  // Preview is free in the app; claiming still needs the rank / class.
  assertAllowed(inv, item);
  if (item.price > 0 && inv.essence < item.price) throw new AvatarError(400, 'not enough Essence');

  const localDate = gameDate(new Date(), timezone || 'UTC');
  try {
    await prisma.$transaction(async (tx) => {
      if (item.price > 0) {
        await grantEssence(tx, {
          userId, eventId: input.spendId, localDate, amount: -item.price, reason: `buy:${item.id}`,
        });
      }
      await tx.cosmeticOwned.create({ data: { userId, cosmeticId: item.id } });
    });
  } catch (e) {
    if (e instanceof EssenceError) throw new AvatarError(e.status === 409 ? 409 : 400, e.message);
    // unique ownership race: treat as success
    const again = await prisma.cosmeticOwned.findUnique({ where: { userId_cosmeticId: { userId, cosmeticId: item.id } } });
    if (!again) throw e;
  }
  return getAvatarMe(prisma, userId);
}
