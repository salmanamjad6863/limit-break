import { serve } from '@hono/node-server';
import * as Sentry from '@sentry/node';
import { fdcSearchUrl } from '@lb/content';
import { createPrisma } from '@lb/db';
import { createApp } from './app';
import { supabaseAdminDeleter, supabaseStorage, supabaseVerifier } from './lib/auth';
import { env, productionProblems } from './lib/env';
import { claudeClassifier, claudeImageClassifier } from './modules/community/moderation';
import { claudeDebriefWriter } from './modules/depth/debrief';

const e = env();
const problems = productionProblems(e);
for (const w of problems.warnings) console.warn(`[config] ${w}`);
if (problems.errors.length) {
  for (const err of problems.errors) console.error(`[config] ${err}`);
  process.exit(1);
}
if (e.SENTRY_DSN) {
  Sentry.init({
    dsn: e.SENTRY_DSN, tracesSampleRate: 0.1,
    // never ship request bodies (health data) or auth headers
    beforeSend: (event) => {
      if (event.request) {
        delete event.request.data;
        delete event.request.cookies;
        if (event.request.headers) delete event.request.headers.authorization;
      }
      return event;
    },
  });
}
const prisma = createPrisma(e.DATABASE_URL);
const app = createApp({
  prisma,
  verifyToken: supabaseVerifier(e.SUPABASE_URL),
  paywallEnabled: e.PAYWALL_ENABLED,
  allowedOrigins: e.ALLOWED_ORIGINS?.split(',').map((o) => o.trim()).filter(Boolean),
  reportError: e.SENTRY_DSN ? (err, context) => Sentry.captureException(err, { extra: context }) : undefined,
  storage: e.SUPABASE_SERVICE_ROLE_KEY ? supabaseStorage(e.SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY) : undefined,
  trustFloor: e.NODE_ENV === 'production' ? undefined : e.COMMUNITY_TRUST_FLOOR,
  moderatorIds: e.MODERATOR_IDS?.split(',').map((x) => x.trim()).filter(Boolean),
  classifier: e.ANTHROPIC_API_KEY ? claudeClassifier(e.ANTHROPIC_API_KEY) : undefined,
  imageClassifier: e.ANTHROPIC_API_KEY ? claudeImageClassifier(e.ANTHROPIC_API_KEY) : undefined,
  debriefWriter: e.ANTHROPIC_API_KEY ? claudeDebriefWriter(e.ANTHROPIC_API_KEY) : undefined,
  communityWordlist: e.COMMUNITY_WORDLIST?.split(',').map((w) => w.trim()).filter(Boolean),
  deleteAuthUser: e.SUPABASE_SERVICE_ROLE_KEY ? supabaseAdminDeleter(e.SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY) : undefined,
  cronSecret: e.CRON_SECRET,
  searchUsda: e.USDA_API_KEY
    ? async (q, dataType) => {
        const res = await fetch(fdcSearchUrl(q, e.USDA_API_KEY!, dataType), { signal: AbortSignal.timeout(3_000) });
        return res.ok ? res.json() : null;
      }
    : undefined,
});

const server = serve({ fetch: app.fetch, port: e.PORT, hostname: '0.0.0.0' }, (info) => {
  console.log(`LIMITBREAK API listening on :${info.port} (${e.NODE_ENV})`);
});

// Graceful shutdown: hosts send SIGTERM before replacing an instance; finish in-flight requests, then disconnect.
let closing = false;
const shutdown = (signal: string) => {
  if (closing) return;
  closing = true;
  console.log(`${signal} received, shutting down`);
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  server.close(async () => {
    await prisma.$disconnect().catch(() => {});
    if (e.SENTRY_DSN) await Sentry.close(2_000).catch(() => {});
    process.exit(0);
  });
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  console.error('unhandledRejection', reason);
  if (e.SENTRY_DSN) Sentry.captureException(reason);
});
