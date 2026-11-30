import type { FoodItem } from './schemas';

/**
 * USDA FoodData Central search (public domain) → FoodItem, for foods the built-in catalog doesn't have.
 * Generic datasets (Foundation, SR Legacy, FNDDS) are verified reference data; branded entries are
 * manufacturer labels, so they're marked unverified like Open Food Facts.
 */
export const FDC_GENERIC = 'Foundation,SR Legacy,Survey (FNDDS)';
export const fdcSearchUrl = (q: string, key: string, dataType: string, pageSize = 12) =>
  `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(q)}` +
  `&dataType=${encodeURIComponent(dataType)}&pageSize=${pageSize}`;

interface FdcNutrient { nutrientNumber?: string; nutrientId?: number; value?: number; unitName?: string }
interface FdcMeasure { disseminationText?: string; gramWeight?: number }
interface FdcFood {
  fdcId?: number;
  description?: string;
  dataType?: string;
  brandOwner?: string;
  brandName?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  householdServingFullText?: string;
  foodNutrients?: FdcNutrient[];
  foodMeasures?: FdcMeasure[];
}

// legacy nutrient numbers: energy kcal (Atwater specific / general as fallbacks), protein, carbs, fat, fiber, alcohol
const ENERGY = ['208', '958', '957'];
const PICK: Record<string, string> = { protein: '203', carbs: '205', fat: '204', fiber: '291', alcohol: '221' };

const value = (list: FdcNutrient[], numbers: string[]): number | null => {
  for (const n of numbers) {
    const hit = list.find((x) => x.nutrientNumber === n && (n !== '208' || (x.unitName ?? 'KCAL').toUpperCase() === 'KCAL'));
    if (hit && typeof hit.value === 'number' && Number.isFinite(hit.value) && hit.value >= 0) return hit.value;
  }
  return null;
};

/** "CHICKEN, BROILERS OR FRYERS, BREAST" → "Chicken, broilers or fryers, breast" */
function tidy(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ');
  if (t !== t.toUpperCase()) return t;
  const lower = t.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

const round = (n: number) => Math.round(n * 100) / 100;

export function normalizeFdcFood(raw: unknown): FoodItem | null {
  const f = raw as FdcFood | null;
  if (!f?.fdcId || !f.description) return null;
  const list = f.foodNutrients ?? [];
  const kcal = value(list, ENERGY);
  const protein = value(list, [PICK.protein!]);
  const carbs = value(list, [PICK.carbs!]);
  const fat = value(list, [PICK.fat!]);
  if (kcal == null || protein == null || carbs == null || fat == null || kcal > 902 || protein + carbs + fat > 101) return null;
  const fiber = value(list, [PICK.fiber!]);
  const alcohol = value(list, [PICK.alcohol!]);
  const branded = f.dataType === 'Branded';

  const servings: FoodItem['servings'] = [];
  for (const m of f.foodMeasures ?? []) {
    if (!m.disseminationText || !m.gramWeight || m.gramWeight <= 0 || m.gramWeight >= 1000) continue;
    if (/quantity not specified|guideline/i.test(m.disseminationText)) continue;
    const label = /^\d/.test(m.disseminationText) ? m.disseminationText : `1 ${m.disseminationText}`;
    if (!servings.some((s) => s.label === label)) servings.push({ label, grams: round(m.gramWeight) });
    if (servings.length >= 3) break;
  }
  if (branded && f.servingSize && /^(g|grm|gm|ml|mlt)$/i.test(f.servingSizeUnit ?? '') && f.servingSize < 1000) {
    servings.unshift({ label: f.householdServingFullText ? `${f.householdServingFullText} (${round(f.servingSize)} g)` : `1 serving (${round(f.servingSize)} g)`, grams: round(f.servingSize) });
  }
  if (!servings.length) servings.push({ label: '100 g', grams: 100 });

  return {
    id: `usda:${f.fdcId}`,
    name: tidy(f.description).slice(0, 120),
    brand: branded ? (f.brandName || f.brandOwner || null) : null,
    per100: { kcal: round(kcal), protein: round(protein), carbs: round(carbs), fat: round(fat), ...(fiber != null ? { fiber: round(fiber) } : {}), ...(alcohol ? { alcohol: round(alcohol) } : {}) },
    servings,
    source: 'usda',
    verified: !branded,
    popularity: branded ? 0.2 : 0.4,
  };
}

/** Parse a /foods/search response into FoodItems (bad entries skipped). */
export const normalizeFdcSearch = (json: unknown): FoodItem[] =>
  ((json as { foods?: unknown[] } | null)?.foods ?? []).map(normalizeFdcFood).filter((x): x is FoodItem => !!x);
