import { FOODS, MEAT } from '../data/foods';
import { UNITS, type Unit } from '../data/units';
import type { CustomFood, Item, Per100, SavedMeal } from './types';

/* Food numbers: the built-in table, your own foods, and adding things up. */

export const r0 = (n: number): number => Math.round(n || 0);
export const r1 = (n: number): number => Math.round((n || 0) * 10) / 10;
/** "1,234" */
export const fmt = (n: number): string => r0(n).toLocaleString('en-US');

export interface Food {
  key: string;
  name: string;
  per100: Per100;
  src: 'usda' | 'custom';
}

export const BASE_FOODS: Food[] = FOODS.map(([key, name, kcal, p, c, f]) => ({
  key,
  name,
  per100: { kcal, p, c, f },
  src: 'usda',
}));
const BASE_BY_KEY = new Map(BASE_FOODS.map((food) => [food.key, food]));

export const CUSTOM_PREFIX = 'custom:';

/** Every food search can offer: the table (without meat and fish for
    vegetarians) and your own foods. */
export function allFoods(custom: CustomFood[], vegetarian: boolean): Food[] {
  return BASE_FOODS.filter((food) => !vegetarian || !MEAT.has(food.key)).concat(
    custom.map((food) => ({
      key: CUSTOM_PREFIX + food.id,
      name: food.name,
      per100: food.per100,
      src: 'custom' as const,
    })),
  );
}

export function findFood(
  key: string | null | undefined,
  custom: CustomFood[],
  vegetarian: boolean,
): Food | null {
  if (!key) {
    return null;
  }
  return (
    BASE_BY_KEY.get(key) ?? allFoods(custom, vegetarian).find((food) => food.key === key) ?? null
  );
}

const MAX_RESULTS = 30;

/** Those whose name contains every word typed; all of them for an empty search. */
function named<T extends { name: string }>(query: string, list: T[]): T[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((one) => words.every((word) => one.name.toLowerCase().includes(word)));
}

/** Foods whose name contains every word typed. */
export const searchFoods = (query: string, foods: Food[]): Food[] =>
  query.trim() ? named(query, foods).slice(0, MAX_RESULTS) : [];

/** Saved meals whose name contains every word typed (all, before anything is),
    without the meal being edited and those that contain it. */
export const searchMeals = (
  query: string,
  meals: SavedMeal[],
  editing?: string,
  limit = MAX_RESULTS,
): SavedMeal[] =>
  named(query, meals)
    .filter((meal) => !mealContains(meals, meal.id, editing))
    .slice(0, limit);

/** Foods logged lately, newest first, each once: what Search shows before
    anything is typed. A product from a barcode or label is found in My foods
    by its name. */
export function recentFoods(
  days: Array<{ date: string; entries: Array<{ t: string; items: Item[] }> }>,
  foods: Food[],
  limit = 8,
): Array<{ food: Food; date: string }> {
  const byKey = new Map(foods.map((food) => [food.key, food]));
  const custom = foods.filter((food) => food.src === 'custom');
  const seen = new Set<string>();
  const found: Array<{ food: Food; date: string }> = [];
  const entries = days
    .flatMap((day) => (day.entries ?? []).map((entry) => ({ date: day.date, entry })))
    .sort(
      (a, b) => b.date.localeCompare(a.date) || (b.entry.t || '').localeCompare(a.entry.t || ''),
    );
  for (const { date, entry } of entries) {
    for (const item of entry.items ?? []) {
      const food = item.key ? byKey.get(item.key) : custom.find((own) => own.name === item.name);
      if (food && !seen.has(food.key)) {
        seen.add(food.key);
        found.push({ food, date });
        if (found.length >= limit) {
          return found;
        }
      }
    }
  }
  return found;
}

/* ---------------- saved meals inside other meals ---------------- */

/** The weight a saved meal makes: its total weight, else its foods' grams. */
export function mealWeight(meal: Pick<SavedMeal, 'items' | 'makes'>): number {
  return meal.makes && meal.makes > 0
    ? meal.makes
    : (meal.items ?? []).reduce((sum, item) => sum + (Number(item.grams) || 0), 0);
}

/** A saved meal's values per 100 g of what it makes. */
export function mealPer100(meal: SavedMeal): Per100 {
  const weight = mealWeight(meal);
  const total = sumItems(meal.items);
  const per = (n: number): number => (weight > 0 ? Math.round((n * 1000) / weight) / 10 : 0);
  return { kcal: per(total.kcal), p: per(total.p), c: per(total.c), f: per(total.f) };
}

/** A saved meal as one food in another: "Chili · 250 g" (a portion, when it
    has portions). */
export function mealAsItem(meal: SavedMeal): Item {
  const weight = mealWeight(meal);
  const portion = meal.portions && meal.portions > 0 ? r1(weight / meal.portions) : 0;
  return {
    name: meal.name,
    key: null,
    grams: portion || Math.min(100, r0(weight)),
    per100: mealPer100(meal),
    src: 'meal',
    mealId: meal.id,
    ...(portion ? { serving: portion, unit: 'portion' } : {}),
  };
}

/** Does `outer` use `inner`, directly or through meals inside it? A meal
    can't be put inside one that it contains, or inside itself. */
export function mealContains(
  meals: SavedMeal[],
  outerId: string | undefined,
  innerId: string | undefined,
  seen = new Set<string>(),
): boolean {
  if (!outerId || !innerId) {
    return false;
  }
  if (outerId === innerId) {
    return true;
  }
  if (seen.has(outerId)) {
    return false;
  }
  seen.add(outerId);
  const outer = meals.find((meal) => meal.id === outerId);
  return (outer?.items ?? []).some(
    (item) => item.mealId && mealContains(meals, item.mealId, innerId, seen),
  );
}

/** The ways an item's amount can be typed: grams first, then the table's
    spoons, slices or pieces, then a serving from its label or barcode. */
export function unitsFor(item: Item, custom: CustomFood[]): Unit[] {
  const units: Unit[] = [['g', 1], ...(item.key ? (UNITS[item.key] ?? []) : [])];
  const own = item.key?.startsWith(CUSTOM_PREFIX)
    ? custom.find((food) => CUSTOM_PREFIX + food.id === item.key)?.serving
    : undefined;
  const serving = item.serving || own;
  if (serving && serving > 0) {
    units.push([item.mealId ? 'portion' : 'serving', serving]);
  }
  return units;
}

/** The unit an item's amount is shown in, and its grams. */
export function unitOf(item: Item, custom: CustomFood[]): Unit {
  return unitsFor(item, custom).find(([name]) => name === item.unit) ?? ['g', 1];
}

export function itemValues(item: Pick<Item, 'grams' | 'per100'>): Per100 {
  const grams = Number(item.grams) || 0;
  const per100 = item.per100 ?? ({} as Per100);
  return {
    kcal: ((per100.kcal || 0) * grams) / 100,
    p: ((per100.p || 0) * grams) / 100,
    c: ((per100.c || 0) * grams) / 100,
    f: ((per100.f || 0) * grams) / 100,
  };
}

export function sumItems(items: Array<Pick<Item, 'grams' | 'per100'>> | undefined): Per100 {
  return (items ?? []).reduce(
    (total, item) => {
      const values = itemValues(item);
      total.kcal += values.kcal;
      total.p += values.p;
      total.c += values.c;
      total.f += values.f;
      return total;
    },
    { kcal: 0, p: 0, c: 0, f: 0 },
  );
}

/** A number from anything, at least 0 and at most max (0 if not a number). */
export function clampNumber(value: unknown, max = Infinity): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0;
}

const MAX_KCAL_PER_100 = 950;
const MAX_GRAMS_PER_100 = 100;

/** Sanity-check per-100 g values that came from Claude. */
export function cleanPer100(value: unknown): Per100 | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const raw = value as Record<string, unknown>;
  return {
    kcal: clampNumber(raw.kcal, MAX_KCAL_PER_100),
    p: clampNumber(raw.p, MAX_GRAMS_PER_100),
    c: clampNumber(raw.c, MAX_GRAMS_PER_100),
    f: clampNumber(raw.f, MAX_GRAMS_PER_100),
  };
}

/* "Fits what's left": saved meals that fit the calories left today. */
const MIN_LEFT_FOR_SUGGESTIONS = 150;
const MIN_MEAL_KCAL = 80;
const PROTEIN_WORTH_CHASING = 10;
const SUGGESTIONS_SHOWN = 6;

export function mealsThatFit(
  meals: SavedMeal[],
  kcalLeft: number,
  proteinLeft: number,
): Array<{ meal: SavedMeal; values: Per100 }> {
  if (kcalLeft < MIN_LEFT_FOR_SUGGESTIONS || !meals.length) {
    return [];
  }
  return meals
    .map((meal) => ({ meal, values: sumItems(meal.items) }))
    .filter((entry) => entry.values.kcal >= MIN_MEAL_KCAL && entry.values.kcal <= kcalLeft)
    .map((entry) => {
      /* prefer protein-dense meals while protein is short, then bigger meals */
      const proteinScore =
        proteinLeft > PROTEIN_WORTH_CHASING
          ? (Math.min(entry.values.p, proteinLeft) / Math.max(entry.values.kcal, 1)) * 1000
          : 0;
      return { ...entry, score: proteinScore + (entry.values.kcal / kcalLeft) * 20 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, SUGGESTIONS_SHOWN);
}
