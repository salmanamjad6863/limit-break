/**
 * Account deletion and data export — required by the App Store (5.1.1(v)) and Google Play,
 * and GDPR (erasure + portability). Deletion is permanent and complete.
 */
import type { PrismaClient } from '@lb/db';
import type { Deps } from '../../lib/types';
import { MEDIA_BUCKET } from '../community/imageReview';
import { PHOTO_BUCKET } from '../depth/service';
import { BUCKET as TRIAL_BUCKET } from '../progression/verification';

/**
 * Everything the user owns, in one JSON document (portability). Excludes shared reference data
 * (exercise catalogue, Open Food Facts cache).
 */
export async function exportData(prisma: PrismaClient, userId: string) {
  const [profile, state, workouts, records, quests, foodLogs, customFoods, nutritionDays, body, tdee, targets, trials, notes, ledger] = await Promise.all([
    prisma.profile.findUnique({ where: { id: userId } }),
    prisma.hunterState.findUnique({ where: { userId } }),
    prisma.workoutSession.findMany({ where: { userId }, include: { sets: true } }),
    prisma.personalRecord.findMany({ where: { userId } }),
    prisma.questInstance.findMany({ where: { userId } }),
    prisma.foodLog.findMany({ where: { userId } }),
    prisma.food.findMany({ where: { ownerId: userId } }),
    prisma.nutritionDay.findMany({ where: { userId } }),
    prisma.bodyMetric.findMany({ where: { userId } }),
    prisma.tdeeEstimate.findMany({ where: { userId } }),
    prisma.nutritionTarget.findMany({ where: { userId } }),
    prisma.trialAttempt.findMany({ where: { userId } }),
    prisma.exerciseNote.findMany({ where: { userId } }),
    prisma.xpLedger.findMany({ where: { userId } }),
  ]);
  // community (SYSTEMS.md §5): what this hunter published and who they follow/block
  const community = prisma.publicProfile
    ? await Promise.all([
        prisma.publicProfile.findUnique({ where: { userId } }),
        prisma.post.findMany({ where: { authorId: userId } }),
        prisma.comment.findMany({ where: { authorId: userId } }),
        prisma.reaction.findMany({ where: { userId } }),
        prisma.follow.findMany({ where: { followerId: userId } }),
        prisma.block.findMany({ where: { blockerId: userId } }),
        prisma.report.findMany({ where: { reporterId: userId } }),
      ]).then(([publicProfile, posts, comments, reactions, following, blocks, reports]) => ({ publicProfile, posts, comments, reactions, following, blocks, reports }))
    : null;
  return {
    exportedAt: new Date().toISOString(),
    format: 'limitbreak-export/1',
    profile, state, workouts, records, quests, foodLogs, customFoods, nutritionDays, body, tdee, targets, trials, notes, xpLedger: ledger, community,
  };
}

export class AccountError extends Error {
  constructor(public status: 400 | 502, message: string) {
    super(message);
  }
}

/** Every stored file of this account: private progress photos, post and profile photos, trial videos. */
async function accountFiles(prisma: PrismaClient, userId: string): Promise<[bucket: string, path: string][]> {
  const [progress, media, profile, trials] = await Promise.all([
    prisma.progressPhoto.findMany({ where: { userId }, select: { storageKey: true } }),
    prisma.postMedia.findMany({ where: { post: { authorId: userId } }, select: { storageKey: true } }),
    prisma.publicProfile.findUnique({ where: { userId }, select: { photoKey: true } }),
    prisma.trialAttempt.findMany({ where: { userId, videoKey: { not: null } }, select: { videoKey: true } }),
  ]);
  return [
    ...progress.map((p): [string, string] => [PHOTO_BUCKET, p.storageKey]),
    ...media.map((m): [string, string] => [MEDIA_BUCKET, m.storageKey]),
    ...(profile?.photoKey ? [[MEDIA_BUCKET, profile.photoKey] as [string, string]] : []),
    ...trials.map((t): [string, string] => [TRIAL_BUCKET, t.videoKey!]),
  ];
}

/**
 * Files go first, while the rows still say where they are: if storage is down nothing is deleted yet and the
 * user can retry (files already gone count as removed).
 */
async function deleteFiles(prisma: PrismaClient, userId: string, storage: Deps['storage']) {
  const remove = storage?.remove;
  if (!remove) return;
  const files = await accountFiles(prisma, userId);
  for (let i = 0; i < files.length; i += 10) {
    const done = await Promise.allSettled(files.slice(i, i + 10).map(([bucket, path]) => remove(bucket, path)));
    if (done.some((r) => r.status === 'rejected')) throw new AccountError(502, 'some photos could not be deleted; try again');
  }
}

/**
 * Deletes all of the user's files and data, then the auth user. Safe to retry: a second call with the
 * data already gone still removes the auth user.
 */
export async function deleteAccount(prisma: PrismaClient, userId: string, deleteAuthUser?: (userId: string) => Promise<void>, storage?: Deps['storage']) {
  await deleteFiles(prisma, userId, storage);
  await prisma.$transaction(async (tx) => {
    // rows that don't cascade from Profile
    await tx.nutritionDay.deleteMany({ where: { userId } });
    await tx.food.deleteMany({ where: { ownerId: userId } });
    // everything else cascades: sessions/sets, quests, events → XP ledger, nutrition, body, trials, notes, entitlements…
    await tx.profile.deleteMany({ where: { id: userId } });
  });
  if (deleteAuthUser) {
    try {
      await deleteAuthUser(userId);
    } catch {
      throw new AccountError(502, 'your data is deleted, but signing out of the account failed; try again');
    }
  }
  return { deleted: true, authUserDeleted: !!deleteAuthUser };
}
