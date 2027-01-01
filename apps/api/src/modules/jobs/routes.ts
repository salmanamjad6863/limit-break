import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import type { AppEnv } from '../../lib/types';
import { runDailyJobs } from './service';

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Scheduler-only routes: `x-cron-secret: <CRON_SECRET>`. Disabled (503) when no secret is configured. */
export const jobRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    const secret = c.get('deps').cronSecret;
    if (!secret) return c.json({ error: 'jobs disabled' }, 503);
    const given = c.req.header('x-cron-secret') ?? '';
    if (!same(given, secret)) return c.json({ error: 'forbidden' }, 403);
    await next();
  })
  .post('/daily', async (c) => c.json(await runDailyJobs(c.get('deps').prisma, c.get('deps').storage, new Date(), c.get('deps').imageClassifier)));
