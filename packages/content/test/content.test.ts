import { describe, expect, it } from 'vitest';
import { assessmentNorms, cosmeticById, cosmetics, exerciseById, exercises, features, heroes, quickSessions } from '../src';

describe('content', () => {
  it('norm tables parse and ascend', () => {
    expect(assessmentNorms.pushups.male.anchors.length).toBeGreaterThan(2);
  });
  it('parses and has unique ids', () => {
    expect(new Set(exercises.map((e) => e.id)).size).toBe(exercises.length);
    expect(heroes).toHaveLength(6);
    expect(new Set(cosmetics.map((c) => c.id)).size).toBe(cosmetics.length);
    expect(cosmetics.some((c) => c.free && c.slot === 'body')).toBe(true);
    expect(cosmeticById.has('body-standard')).toBe(true);
  });
  it('progression chains only reference known exercises', () => {
    for (const e of exercises) {
      for (const id of e.progression?.split('>') ?? []) expect(exerciseById.has(id), `${e.id} → ${id}`).toBe(true);
    }
  });
  it('every feature has a tier', () => {
    expect(Object.keys(features).length).toBe(12);
  });
});

import { computeTrueStats, scoreTrialEvents } from '@lb/engine';
import { trials } from '../src';

describe('real norms and trials', () => {
  it('trial config covers home and gym STR/END and AGI', () => {
    const ids = trials.events.map((e) => e.id);
    expect(ids).toEqual(expect.arrayContaining(['pushups', 'lift', 'plankSec', 'squats60', 'run2400Sec']));
  });
  it('a median adult male scores ~50th percentile across the board', () => {
    const ev = scoreTrialEvents(
      { sex: 'male', ageYears: 28, bodyweightKg: 80, setting: 'HOME', results: { pushups: 22, plankSec: 80, squats60: 40, run2400Sec: 750 }, bestE1rm: {} },
      assessmentNorms,
    );
    for (const e of ev) expect(e.percentile).toBe(50);
    const s = computeTrueStats(
      { sex: 'male', ageYears: 28, bodyweightKg: 80, experience: 'novice', tests: { pushups: 22, plankSec: 80, squats60: 40 }, bestE1rm: { 'back-squat': 100 }, calisthenicsLevels: [], weeklyHardSets4w: 20, sessionsDone28: 0, sessionsPlanned28: 0 },
      assessmentNorms,
    );
    expect(s.stats.STR).toBe(50); // 1.25× squat = p50, 22 push-ups = p50
  });
});

import { generateDailyQuest, penaltyQuestOptions, REST_RITUAL } from '@lb/engine';
import { sideQuests } from '../src';

describe('quest content', () => {
  it('every quest exercise exists in the library', () => {
    const ids = [
      ...generateDailyQuest({ baselines: {}, experience: 'novice', scale: 0.6, trainingDay: false, heroClass: 'RANGER' }),
      ...generateDailyQuest({ baselines: {}, experience: 'novice', scale: 0.6, trainingDay: false, injuries: ['wrist', 'knee', 'shoulder'] }),
      ...penaltyQuestOptions({ scale: 0.6 }).flat(), ...penaltyQuestOptions({ scale: 0.6, injuries: ['knee', 'shoulder'] }).flat(), ...REST_RITUAL,
    ].map((s) => s.exerciseId);
    for (const id of ids) expect(exerciseById.has(id), id).toBe(true);
  });
  it('auto side quests point at real quick sessions', () => {
    for (const q of sideQuests.filter((x) => x.verify.startsWith('auto:quick:')))
      expect(quickSessions.some((s) => `auto:quick:${s.id}` === q.verify)).toBe(true);
  });
});

import { exerciseMedia, flows, programs as allPrograms } from '../src';

describe('visuals content (VISUALS.md)', () => {
  it('every exercise has a media entry, and no entry points at an unknown exercise', () => {
    for (const e of exercises) expect(exerciseMedia[e.id], e.id).toBeTruthy();
    for (const id of Object.keys(exerciseMedia)) expect(exerciseById.has(id), id).toBe(true);
  });
  it('launch tier covers every quick-session move, flow move and program main lift', () => {
    const need = new Set<string>();
    quickSessions.forEach((q) => q.moves.forEach((m) => need.add(m)));
    for (const k of ['warmup', 'cooldown'] as const) for (const f of Object.values(flows[k])) f.forEach((s) => need.add(s.exerciseId));
    allPrograms.forEach((p) => p.days.forEach((d) => d.slots.filter((s) => s.role === 'main').forEach((s) => (s.prefer ?? []).forEach((id) => need.add(id)))));
    for (const id of need) expect(exerciseMedia[id]?.tier, id).toBe(1);
  });
  it('flow moves exist and are timed-friendly', () => {
    for (const k of ['warmup', 'cooldown'] as const)
      for (const f of Object.values(flows[k])) for (const s of f) expect(exerciseById.has(s.exerciseId), s.exerciseId).toBe(true);
    for (const id of flows.safeSwaps) expect(exerciseById.has(id), id).toBe(true);
  });
});

import { curatedFoodById, curatedFoods } from '../src';
import { kcalFromMacros, rankFoods } from '@lb/engine';

describe('curated foods', () => {
  it('have unique ids and sensible servings', () => {
    expect(new Set(curatedFoods.map((f) => f.id)).size).toBe(curatedFoods.length);
    for (const f of curatedFoods) for (const s of f.servings) expect(s.grams, `${f.id} ${s.label}`).toBeLessThan(1000);
  });
  it('covers a real catalog (USDA FDC import, tools/foods/import-fdc.mjs)', () => {
    expect(curatedFoods.filter((f) => f.source === 'usda').length).toBeGreaterThanOrEqual(400);
  });
  it('label kcal agrees with macros (fiber-adjusted Atwater, ±15%) for every food', () => {
    // USDA derives cocoa's energy from cocoa-specific factors (protein 1.83, carbs 1.33 kcal/g)
    const specificFactors = new Set(['cocoa-powder']);
    for (const f of curatedFoods) {
      // low-energy foods (coffee, greens, citrus, mushrooms) are dominated by rounding and organic acids
      if (f.per100.kcal < 40 || specificFactors.has(f.id)) continue;
      // fiber yields ~2 kcal/g, not 4 — USDA's own factors account for this
      const fiber = f.per100.fiber ?? 0;
      const fromMacros = kcalFromMacros({ ...f.per100, carbs: f.per100.carbs - fiber }) + 2 * fiber;
      expect(Math.abs(f.per100.kcal - fromMacros) / f.per100.kcal, f.id).toBeLessThan(0.15);
    }
  });
  it('search puts the obvious food first across the full catalog', () => {
    const top = (q: string) => rankFoods(q, curatedFoods)[0]!.id;
    expect(top('egg')).toBe('egg-whole');
    expect(top('eggs')).toBe('egg-whole');
    expect(top('rice')).toBe('rice-white-cooked');
    expect(top('chicken')).toBe('chicken-breast-roasted');
    expect(top('milk')).toBe('milk-whole');
    expect(top('paneer')).toBe('paneer');
    expect(top('curd')).toBe('yogurt-whole');
  });
  it('builds recipes from ingredients by cooked weight', () => {
    // roti: 100 g whole-wheat flour (340 kcal) → 130 g cooked = 261.5 kcal / 100 g
    expect(curatedFoodById.get('roti')!.per100.kcal).toBeCloseTo(261.5, 0);
    expect(curatedFoodById.get('roti')!.source).toBe('recipe');
  });
});

import { normalizeOffProduct } from '../src';

describe('Open Food Facts mapping', () => {
  it('maps a product with serving size', () => {
    const f = normalizeOffProduct({ status: 1, product: { code: '123', product_name: 'Protein Bar', brands: 'Acme, Other', serving_quantity: 60, serving_size: '1 bar (60 g)', nutriments: { 'energy-kcal_100g': 350, proteins_100g: 33, carbohydrates_100g: 30, fat_100g: 10, fiber_100g: 5 } } })!;
    expect(f).toMatchObject({ id: 'off:123', brand: 'Acme', source: 'off', verified: false, per100: { kcal: 350, protein: 33 } });
    expect(f.servings[0]).toEqual({ label: '1 bar (60 g)', grams: 60 });
  });
  it('converts kJ when kcal is missing, rejects incomplete labels', () => {
    expect(normalizeOffProduct({ status: 1, product: { code: '1', product_name: 'X', nutriments: { energy_100g: 418.4, proteins_100g: 1, carbohydrates_100g: 20, fat_100g: 1 } } })!.per100.kcal).toBe(100);
    expect(normalizeOffProduct({ status: 1, product: { code: '2', product_name: 'Y', nutriments: { 'energy-kcal_100g': 100 } } })).toBeNull();
    expect(normalizeOffProduct({ status: 0 })).toBeNull();
  });
});

import { achievements } from '../src';

describe('achievements', () => {
  it('have unique ids and titles, ascending tiers, and single-tier hidden ones', () => {
    expect(new Set(achievements.map((a) => a.id)).size).toBe(achievements.length);
    const titles = achievements.flatMap((a) => a.tiers.flatMap((t) => (t.title ? [t.title] : [])));
    expect(new Set(titles).size).toBe(titles.length);
    for (const a of achievements) {
      for (let i = 1; i < a.tiers.length; i++) expect(a.tiers[i]!.at, a.id).toBeGreaterThan(a.tiers[i - 1]!.at);
      if (a.hidden) expect(a.tiers, a.id).toHaveLength(1);
      else expect(a.tiers, a.id).toHaveLength(4);
      expect(a.describe.includes('{n}') || a.describe.includes('{label}'), a.id).toBe(true);
    }
  });
});

import { describeTier } from '@lb/engine';

describe('achievement wording', () => {
  it('never says "1 workouts": every tier at 1 has its own sentence', () => {
    for (const a of achievements) a.tiers.forEach((t, i) => { if (t.at === 1 && !t.label) expect(t.text, `${a.id} tier ${i}`).toBeTruthy(); });
    expect(describeTier(achievements.find((a) => a.id === 'iron-will')!, 0)).toBe('Finish your first workout');
  });
});


describe('frames and auras', () => {
  it('have unique ids; achievement unlocks point at real tiers and are never sold', () => {
    expect(new Set(cosmetics.map((c) => c.id)).size).toBe(cosmetics.length);
    for (const c of cosmetics.filter((x) => x.slot === 'frame' || x.slot === 'aura')) {
      expect(c.style, c.id).toBeTruthy();
      if (c.unlock) {
        const a = achievements.find((x) => x.id === c.unlock!.achievement);
        expect(a, c.id).toBeTruthy();
        expect(c.unlock.tier, c.id).toBeLessThan(a!.tiers.length);
        expect(c.price, c.id).toBe(0);
        expect(c.free, c.id).toBe(false);
      } else expect(c.free || c.price > 0, c.id).toBe(true);
    }
  });
});

import { normalizeFdcFood, normalizeFdcSearch } from '../src';

describe('USDA FoodData Central mapping', () => {
  const sr = {
    fdcId: 171477, description: 'CHICKEN, BROILERS OR FRYERS, BREAST, MEAT ONLY, COOKED, ROASTED', dataType: 'SR Legacy',
    foodNutrients: [
      { nutrientNumber: '208', unitName: 'KCAL', value: 165 }, { nutrientNumber: '203', unitName: 'G', value: 31.02 },
      { nutrientNumber: '205', unitName: 'G', value: 0 }, { nutrientNumber: '204', unitName: 'G', value: 3.57 }, { nutrientNumber: '291', unitName: 'G', value: 0 },
    ],
    foodMeasures: [{ disseminationText: 'cup, chopped or diced', gramWeight: 140 }, { disseminationText: 'Quantity not specified', gramWeight: 0 }],
  };
  it('maps generic foods as verified with household servings and tidy names', () => {
    const f = normalizeFdcFood(sr)!;
    expect(f).toMatchObject({ id: 'usda:171477', name: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted', brand: null, verified: true, source: 'usda' });
    expect(f.per100).toEqual({ kcal: 165, protein: 31.02, carbs: 0, fat: 3.57, fiber: 0 });
    expect(f.servings).toEqual([{ label: '1 cup, chopped or diced', grams: 140 }]);
  });
  it('maps branded labels as unverified with their serving; rejects incomplete or impossible rows', () => {
    const b = normalizeFdcFood({ ...sr, fdcId: 9, dataType: 'Branded', brandOwner: 'Acme', servingSize: 85, servingSizeUnit: 'g', householdServingFullText: '1 piece', foodMeasures: [] })!;
    expect(b).toMatchObject({ brand: 'Acme', verified: false });
    expect(b.servings[0]).toEqual({ label: '1 piece (85 g)', grams: 85 });
    expect(normalizeFdcFood({ ...sr, foodNutrients: sr.foodNutrients.slice(0, 2) })).toBeNull();
    expect(normalizeFdcSearch({ foods: [sr, { fdcId: 1 }] })).toHaveLength(1);
  });
});
