import { addDays, gameDate } from '@lb/engine';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { fakeDb, USER, uuid } from './fakeDb';
import { updateQuest } from '../src/modules/quests/service';

const app = (prisma: any) => createApp({ prisma, paywallEnabled: false, verifyToken: async () => ({ userId: USER }) });
const req = (prisma: any, path: string, body?: unknown) =>
  app(prisma).request(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const today = () => gameDate(new Date(), 'UTC');

describe('Quests API', () => {
  it("creates today's Daily Quest from baselines, idempotently", async () => {
    const { db, prisma } = fakeDb();
    const a = (await (await req(prisma, '/quests/today')).json()) as any;
    expect(a.daily.slots.map((s: any) => s.exerciseId)).toEqual(['push-up', 'bodyweight-squat', 'plank']);
    expect(a.date).toBe(today());
    await req(prisma, '/quests/today');
    expect(db.quests.filter((q) => q.templateId === 'daily')).toHaveLength(1);
  });

  it('answers from plain reads once the day is set up, in any timezone', async () => {
    for (const tz of ['UTC', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      const { db, prisma } = fakeDb();
      db.profile.timezone = tz;
      const first = (await (await req(prisma, '/quests/today')).json()) as any;
      expect(first.date).toBe(gameDate(new Date(), tz));
      const tx = prisma.$transaction;
      prisma.$transaction = () => { throw new Error('no transaction expected'); };
      const again = await (await req(prisma, '/quests/today')).json();
      prisma.$transaction = tx;
      expect(again).toEqual(first);
    }
  });

  it('completing the daily grants 50 XP + streak bonus once and bumps the displayed streak', async () => {
    const { db, prisma } = fakeDb({ streak: { streak: 4, longest: 4, lastResolved: '2099-01-01' } });
    const t = (await (await req(prisma, '/quests/today')).json()) as any;
    const progress = Object.fromEntries(t.daily.slots.map((s: any, i: number) => [String(i), s.target]));
    const r = (await (await req(prisma, `/quests/${t.daily.id}/progress`, { progress })).json()) as any;
    expect(r.quest.status).toBe('COMPLETED');
    expect(r.rewards).toEqual(expect.arrayContaining([{ type: 'xp', amount: 54, reason: 'quest:daily' }]));
    const again = (await (await req(prisma, `/quests/${t.daily.id}/progress`, { progress })).json()) as any;
    expect(again.rewards).toEqual([]);
    expect(db.ledger).toHaveLength(1);
    const after = (await (await req(prisma, '/quests/today')).json()) as any;
    expect(after.streak.current).toBe(5);
  });

  it('a missed day with no shields opens the Penalty Zone with a penalty quest today', async () => {
    // game days reset at 04:00 in the user's zone (UTC here), so derive them the same way the server does
    const today = gameDate(new Date(), 'UTC');
    const yesterday = addDays(today, -1);
    const dayBefore = addDays(today, -2);
    const { prisma } = fakeDb({ streak: { streak: 6, longest: 6, shields: 0, shieldsMonth: yesterday.slice(0, 7), lastResolved: dayBefore } });
    const t = (await (await req(prisma, '/quests/today')).json()) as any;
    expect(t.streak.penaltyDate).toBe(yesterday);
    expect(t.penalty.options.length).toBeGreaterThan(0);
    expect(t.streak.current).toBe(6);
  });

  it('side quests: pick up to 3, 15 XP each', async () => {
    const { prisma } = fakeDb();
    expect((await req(prisma, '/quests/sides', { ids: ['water-2l', 'sleep-7h', 'protein', 'steps-8k'] })).status).toBe(400); // max 3
    const sides = (await (await req(prisma, '/quests/sides', { ids: ['water-2l', 'sleep-7h', 'protein'] })).json()) as any[];
    expect(sides).toHaveLength(3);
    const r = (await (await req(prisma, `/quests/${sides[0].id}/progress`, { progress: { done: 1 } })).json()) as any;
    expect(r.rewards).toEqual(expect.arrayContaining([{ type: 'xp', amount: 15, reason: 'quest:water-2l' }]));
    expect((await req(prisma, '/quests/sides', { ids: ['protein'] })).status).toBe(409); // locked after a completion
  });

  it('sick mode toggles for today', async () => {
    const { db, prisma } = fakeDb();
    await req(prisma, '/quests/sick', { on: true });
    expect(db.quests.some((q) => q.templateId === 'sick')).toBe(true);
    const t = (await (await req(prisma, '/quests/today')).json()) as any;
    expect(t.streak.sickToday).toBe(true);
    await req(prisma, '/quests/sick', { on: false });
    expect(db.quests.some((q) => q.templateId === 'sick')).toBe(false);
  });

  it('boss: prophecy from the plan, cannot claim until defeated', async () => {
    const { prisma } = fakeDb();
    const b = (await (await req(prisma, '/quests/boss')).json()) as any;
    expect(b.prophecy).toBe(true);
    expect(b.won).toBe(false);
    expect((await req(prisma, '/quests/boss/claim', {})).status).toBe(409);
  });

  it("progress queued offline across the rollover still counts for yesterday's quest until midday, while unresolved", async () => {
    const D = '2026-11-17';
    const quest = () => ({ id: uuid(300), userId: USER, templateId: 'side-x', kind: 'SIDE', localDate: D, targets: {}, progress: {}, status: 'ACTIVE', completedAt: null });
    const nextDay = (hhmm: string) => new Date(`2026-11-18T${hhmm}:00Z`);
    // 08:00 the next day, yesterday not resolved yet → accepted, XP on the quest's own day
    const a = fakeDb({ streak: { lastResolved: '2026-11-16' } });
    a.db.quests.push(quest());
    const r = await updateQuest(a.prisma, USER, uuid(300), { done: 1 }, nextDay('08:00'));
    expect(r.quest.status).toBe('COMPLETED');
    expect(a.db.ledger[0]).toMatchObject({ localDate: D, amount: 15 });
    // after midday → expired
    const b = fakeDb({ streak: { lastResolved: '2026-11-16' } });
    b.db.quests.push(quest());
    await expect(updateQuest(b.prisma, USER, uuid(300), { done: 1 }, nextDay('12:30'))).rejects.toMatchObject({ status: 409 });
    // the day was already resolved into the streak → expired
    const c = fakeDb({ streak: { lastResolved: D } });
    c.db.quests.push(quest());
    await expect(updateQuest(c.prisma, USER, uuid(300), { done: 1 }, nextDay('08:00'))).rejects.toMatchObject({ status: 409 });
  });
});
