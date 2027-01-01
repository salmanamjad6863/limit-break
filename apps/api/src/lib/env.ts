import { z } from 'zod';

/** `KEY=` in a .env file means "not set": treat blank strings as undefined before validating. */
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema.optional());

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(8787),
  DATABASE_URL: z.string().min(1),
  SUPABASE_URL: z.url(),
  PAYWALL_ENABLED: z.preprocess((v) => (v === '' ? undefined : v), z.stringbool().default(false)),
  /** server-only; enables account deletion of the auth user (never ship to the app) */
  SUPABASE_SERVICE_ROLE_KEY: optional(z.string().min(1)),
  USDA_API_KEY: optional(z.string().min(1)),
  SENTRY_DSN: optional(z.url()),
  ALLOWED_ORIGINS: optional(z.string()),
  /** comma-separated user ids who may review A/S trial videos */
  MODERATOR_IDS: optional(z.string()),
  /** community pre-moderation classifier (Claude Haiku 5.5). Unset = wordlist only */
  ANTHROPIC_API_KEY: optional(z.string().min(1)),
  /** extra blocked words/phrases for the community, comma-separated */
  COMMUNITY_WORDLIST: optional(z.string()),
  /** shared secret for scheduled jobs (POST /internal/jobs/*, header `x-cron-secret`) */
  CRON_SECRET: optional(z.string().min(24)),
  /** DEV ONLY: give every hunter at least this trust level (0-3) so community features can be tested on new accounts */
  COMMUNITY_TRUST_FLOOR: optional(z.coerce.number().int().min(0).max(3)),
});
export type Env = z.infer<typeof Env>;

/**
 * What a production deploy must have. Missing required items stop the server at start-up instead of
 * failing later for a user (account deletion is an App Store / Play requirement); the rest are warnings.
 */
export function productionProblems(e: Env): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (e.NODE_ENV !== 'production') return { errors, warnings };
  if (e.COMMUNITY_TRUST_FLOOR) errors.push('COMMUNITY_TRUST_FLOOR is a development switch and must not be set in production');
  if (!e.SUPABASE_SERVICE_ROLE_KEY) errors.push('SUPABASE_SERVICE_ROLE_KEY is required (account deletion, signed media URLs)');
  if (!e.CRON_SECRET) errors.push('CRON_SECRET is required (league settle and cleanup jobs)');
  if (!e.ANTHROPIC_API_KEY) warnings.push('ANTHROPIC_API_KEY unset: community posts and photos wait for a moderator');
  if (!e.MODERATOR_IDS) warnings.push('MODERATOR_IDS unset: nobody can review held posts, photos or trial videos');
  if (!e.SENTRY_DSN) warnings.push('SENTRY_DSN unset: API errors are not reported');
  if (!e.USDA_API_KEY) warnings.push('USDA_API_KEY unset: food search uses the built-in catalog only');
  return { errors, warnings };
}

let cached: Env | undefined;
export const env = (): Env => (cached ??= Env.parse(process.env));
