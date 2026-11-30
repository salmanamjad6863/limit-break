import { afterEach, describe, expect, it, vi } from 'vitest';

describe('env', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('treats blank optional keys (KEY=) as unset instead of failing', async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://x@localhost/x');
    vi.stubEnv('SUPABASE_URL', 'https://abc.supabase.co');
    vi.stubEnv('SENTRY_DSN', '');
    vi.stubEnv('MODERATOR_IDS', '');
    vi.stubEnv('PAYWALL_ENABLED', '');
    vi.resetModules();
    const { env } = await import('../src/lib/env');
    const e = env();
    expect(e.SENTRY_DSN).toBeUndefined();
    expect(e.MODERATOR_IDS).toBeUndefined();
    expect(e.PAYWALL_ENABLED).toBe(false);
  });
  it('still rejects a malformed value that is actually set', async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://x@localhost/x');
    vi.stubEnv('SUPABASE_URL', 'https://abc.supabase.co');
    vi.stubEnv('SENTRY_DSN', 'not a url');
    vi.resetModules();
    const { env } = await import('../src/lib/env');
    expect(() => env()).toThrow();
  });
});

import { productionProblems } from '../src/lib/env';

describe('production checks', () => {
  const base = { NODE_ENV: 'production' as const, PORT: 8787, DATABASE_URL: 'postgres://x', SUPABASE_URL: 'https://x.supabase.co', PAYWALL_ENABLED: false };
  it('stops a production start without the account-deletion key or the cron secret', () => {
    expect(productionProblems(base).errors).toHaveLength(2);
    const ok = productionProblems({ ...base, SUPABASE_SERVICE_ROLE_KEY: 'k', CRON_SECRET: 'x'.repeat(32) });
    expect(ok.errors).toEqual([]);
    expect(ok.warnings.length).toBeGreaterThan(0);
  });
  it('never blocks development', () => {
    expect(productionProblems({ ...base, NODE_ENV: 'development' })).toEqual({ errors: [], warnings: [] });
  });
});
