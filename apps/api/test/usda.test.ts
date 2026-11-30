import type { PrismaClient } from '@lb/db';
import { describe, expect, it } from 'vitest';
import { searchFoods } from '../src/modules/nutrition/service';

const USER = '00000000-0000-4000-8000-000000000001';
const row = (fdcId: number, description: string, dataType = 'SR Legacy') => ({
  fdcId, description, dataType,
  foodNutrients: [
    { nutrientNumber: '208', unitName: 'KCAL', value: 120 }, { nutrientNumber: '203', value: 20 },
    { nutrientNumber: '205', value: 2 }, { nutrientNumber: '204', value: 3 },
  ],
});

function fake() {
  const created: any[] = [];
  const prisma = {
    food: { findMany: async () => [], createMany: async ({ data }: any) => (created.push(...data), { count: data.length }) },
    foodLog: { findMany: async () => [] },
  } as unknown as PrismaClient;
  return { prisma, created };
}

describe('food search with USDA', () => {
  it('asks USDA only when the catalog has few matches, caches results so they can be logged', async () => {
    const { prisma, created } = fake();
    const asked: string[] = [];
    const usda = async (q: string, type: string) => (asked.push(`${q}|${type}`), { foods: [row(1001, 'BISON, GROUND, COOKED'), row(1002, 'Bison steak, grilled')] });
    const res = await searchFoods(prisma, USER, 'bison', usda);
    expect(res.map((f) => f.id)).toEqual(expect.arrayContaining(['usda:1001', 'usda:1002']));
    expect(res.find((f) => f.id === 'usda:1001')).toMatchObject({ name: 'Bison, ground, cooked', verified: true });
    // 2 generic results < 5 → branded asked too
    expect(asked).toEqual(['bison|Foundation,SR Legacy,Survey (FNDDS)', 'bison|Branded']);
    expect(created.map((c) => c.id)).toEqual(['usda:1001', 'usda:1002']);
    // a common food the catalog covers well never calls USDA
    const before = asked.length;
    await searchFoods(prisma, USER, 'chicken', usda);
    expect(asked.length).toBe(before);
  });

  it('a USDA outage just means no extra results', async () => {
    const { prisma } = fake();
    const res = await searchFoods(prisma, USER, 'quokka stew', async () => { throw new Error('timeout'); });
    expect(Array.isArray(res)).toBe(true);
  });
});
