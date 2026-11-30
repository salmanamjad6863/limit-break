/**
 * Daily maintenance, run by a scheduler (GitHub Actions cron, the host's cron, or Supabase pg_cron)
 * calling POST /internal/jobs/daily with the CRON_SECRET. Every step is idempotent: running twice,
 * or late, is safe.
 */
import type { PrismaClient } from '@lb/db';
import { addDays } from '@lb/engine';
import type { Deps } from '../../lib/types';
import { BUCKET as TRIAL_BUCKET } from '../progression/verification';
import { settleLeagueWeek } from '../social/service';
import { sweepPendingImages } from '../community/imageReview';

/** Trial videos are deleted this many days after a moderator reviews them (PRIVACY.md retention). */
export const TRIAL_VIDEO_RETENTION_DAYS = 90;
const PENDING_DUEL_DAYS = 3;
const DAY = 86_400_000;

const mondayUtc = (now: Date) => {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const back = (d.getUTCDay() + 6) % 7;
  return addDays(d.toISOString().slice(0, 10), -back);
};

export interface JobReport {
  leagueWeeksSettled: { weekStart: string; groups: number }[];
  duelsExpired: number;
  trialVideosDeleted: number;
  imagesRechecked: { posts: number; photos: number };
}

export async function runDailyJobs(prisma: PrismaClient, storage: Deps['storage'], now = new Date(), imageClassifier?: Deps['imageClassifier']): Promise<JobReport> {
  // 1. league weeks that are over: last week, plus the one before in case a run was missed.
  //    (Players in time zones ahead of UTC finish the week first; settling the UTC-previous week is always safe.)
  const thisWeek = mondayUtc(now);
  const leagueWeeksSettled = [];
  for (const weekStart of [addDays(thisWeek, -14), addDays(thisWeek, -7)]) {
    leagueWeeksSettled.push({ weekStart, groups: await settleLeagueWeek(prisma, weekStart, now) });
  }

  // 2. unanswered duel challenges lapse (the app also does this lazily for the people involved)
  const { count: duelsExpired } = await prisma.duel.updateMany({
    where: { status: 'pending', createdAt: { lt: new Date(now.getTime() - PENDING_DUEL_DAYS * DAY) } },
    data: { status: 'cancelled' },
  });

  // 3. reviewed trial videos are deleted after the retention window; the attempt and its verdict stay
  let trialVideosDeleted = 0;
  if (storage?.remove) {
    const old = await prisma.trialAttempt.findMany({
      where: { videoKey: { not: null }, reviewedAt: { lt: new Date(now.getTime() - TRIAL_VIDEO_RETENTION_DAYS * DAY) } },
      select: { id: true, videoKey: true },
      take: 500,
    });
    for (const a of old) {
      try {
        await storage.remove(TRIAL_BUCKET, a.videoKey!);
        await prisma.trialAttempt.update({ where: { id: a.id }, data: { videoKey: null } });
        trialVideosDeleted++;
      } catch {
        // left for the next run
      }
    }
  }

  // 4. photos whose background check never finished (restart, API hiccup) are checked again
  const imagesRechecked = await sweepPendingImages({ prisma, storage, imageClassifier }, now);

  return { leagueWeeksSettled, duelsExpired, trialVideosDeleted, imagesRechecked };
}
