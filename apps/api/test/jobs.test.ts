import type { PrismaClient } from '@lb/db';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { runDailyJobs, TRIAL_VIDEO_RETENTION_DAYS } from '../src/modules/jobs/service';

const SECRET = 's'.repeat(32);
const DAY = 86_400_000;

function fake() {
  const calls: any = { duelWhere: null, groupsAsked: [] as string[], removed: [] as string[], cleared: [] as string[] };
  const prisma: any = {
    leagueGroup: { findMany: async ({ where }: any) => (calls.groupsAsked.push(where.weekStart), []) },
    duel: { updateMany: async ({ where }: any) => ((calls.duelWhere = where), { count: 2 }) },
    trialAttempt: {
      findMany: async () => [{ id: 'a1', videoKey: 'u/a1.mp4' }],
      update: async ({ where }: any) => calls.cleared.push(where.id),
    },
    entitlement: { findFirst: async () => null },
  };
  const storage = { signUpload: async () => '', signRead: async () => '', remove: async (_b: string, p: string) => void calls.removed.push(p) };
  return { prisma: prisma as PrismaClient, storage, calls };
}

describe('daily jobs', () => {
  it('needs the cron secret; disabled without one', async () => {
    const { prisma, storage } = fake();
    const off = createApp({ prisma, paywallEnabled: false, verifyToken: async () => ({ userId: 'x' }), storage });
    expect((await off.request('/internal/jobs/daily', { method: 'POST' })).status).toBe(503);
    const on = createApp({ prisma, paywallEnabled: false, verifyToken: async () => ({ userId: 'x' }), storage, cronSecret: SECRET });
    expect((await on.request('/internal/jobs/daily', { method: 'POST', headers: { 'x-cron-secret': 'wrong' } })).status).toBe(403);
    const ok = await on.request('/internal/jobs/daily', { method: 'POST', headers: { 'x-cron-secret': SECRET } });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ duelsExpired: 2, trialVideosDeleted: 1 });
  });

  it('settles the last two finished weeks, expires 3-day-old duels, deletes reviewed videos after retention', async () => {
    const { prisma, storage, calls } = fake();
    const now = new Date('2026-12-02T10:00:00Z'); // a Wednesday; this week started Monday 2026-11-30
    const r = await runDailyJobs(prisma, storage, now);
    expect(calls.groupsAsked).toEqual(['2026-11-16', '2026-11-23']);
    expect(r.leagueWeeksSettled.map((w) => w.weekStart)).toEqual(['2026-11-16', '2026-11-23']);
    expect(calls.duelWhere).toMatchObject({ status: 'pending', createdAt: { lt: new Date(now.getTime() - 3 * DAY) } });
    expect(calls.removed).toEqual(['u/a1.mp4']);
    expect(calls.cleared).toEqual(['a1']);
    expect(TRIAL_VIDEO_RETENTION_DAYS).toBe(90);
  });
});
