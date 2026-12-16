import { expect, test } from '@playwright/test';
import { updatedDay, updatedMeals, usesOf } from '../src/lib/past';
import type { Entry, SavedMeal } from '../src/lib/types';

/* Editing a saved meal and updating what already used it (lib/past.ts).
   Plain functions: no page is opened. */

const per = (kcal: number) => ({ kcal, p: 0, c: 0, f: 0 });

const chili: SavedMeal = {
  id: 'chili',
  name: 'Chili',
  makes: 1000,
  items: [
    { name: 'Beans', key: 'kidney_beans_cooked', grams: 800, per100: per(100) },
    { name: 'Oil', key: 'olive_oil', grams: 20, per100: per(884) },
  ],
};
const burrito: SavedMeal = {
  id: 'burrito',
  name: 'Burrito',
  makes: 400,
  items: [
    { name: 'Tortilla', key: 'tortilla_flour', grams: 70, per100: per(300) },
    { name: 'Chili', key: null, grams: 250, per100: per(98), src: 'meal', mealId: 'chili' },
  ],
};
const plate: SavedMeal = {
  id: 'plate',
  name: 'Burrito plate',
  items: [
    { name: 'Burrito', key: null, grams: 400, per100: per(100), src: 'meal', mealId: 'burrito' },
  ],
};
const other: SavedMeal = { id: 'salad', name: 'Salad', items: [] };
const meals = [chili, burrito, plate, other];

const loggedChili: Entry = {
  id: 'e1',
  t: '2026-12-10T12:00',
  meal: 'lunch',
  title: 'Chili',
  source: 'meal',
  mealId: 'chili',
  items: [
    { name: 'Beans', key: 'kidney_beans_cooked', grams: 400, per100: per(100) },
    { name: 'Oil', key: 'olive_oil', grams: 10, per100: per(884) },
    { name: 'Rice', key: 'rice_white_cooked', grams: 150, per100: per(130) },
  ],
};
const loggedBurrito: Entry = {
  id: 'e2',
  t: '2026-12-11T19:00',
  meal: 'dinner',
  title: 'Burrito',
  source: 'meal',
  mealId: 'burrito',
  items: burrito.items,
};
const unrelated: Entry = { ...loggedChili, id: 'e3', mealId: undefined };

test('past: counts the days and the meals that use a meal', () => {
  const days = [
    { date: '2026-12-10', entries: [loggedChili] },
    { date: '2026-12-11', entries: [loggedBurrito] },
    { date: '2026-12-12', entries: [unrelated] },
  ];
  expect(usesOf('chili', days, meals)).toEqual({ days: 2, meals: ['Burrito', 'Burrito plate'] });
  expect(usesOf('salad', days, meals)).toEqual({ days: 0, meals: [] });
});

test('past: a fixed value reaches meals inside meals and logged days, grams kept', () => {
  const fixed: SavedMeal = {
    ...chili,
    items: [{ ...chili.items[0], per100: per(120) }, chili.items[1]],
  };
  const changed = updatedMeals(fixed, meals);
  expect([...changed.keys()].sort()).toEqual(['burrito', 'chili', 'plate']);
  /* chili: 800 g × 1.2 + 20 g × 8.84 = 1136.8 kcal in 1000 g */
  const nested = changed.get('burrito')!.items[1];
  expect(nested).toMatchObject({ grams: 250, mealId: 'chili', per100: { kcal: 113.7 } });
  expect(changed.get('plate')!.items[0].per100.kcal).not.toBe(100);

  const day = updatedDay([loggedChili, unrelated], fixed, changed)!;
  expect(day[0].items[0]).toMatchObject({ grams: 400, per100: { kcal: 120 } });
  expect(day[0].items[2].per100.kcal).toBe(130);
  expect(day[1]).toBe(unrelated);
  expect(updatedDay([loggedBurrito], fixed, changed)![0].items[1].per100.kcal).toBe(113.7);
  expect(updatedDay([unrelated], fixed, changed)).toBeNull();
});

test('past: a food changed for another in the meal is followed in logged days', () => {
  const swapped: SavedMeal = {
    ...chili,
    items: [
      { name: 'Black beans', key: 'black_beans_cooked', grams: 800, per100: per(132) },
      chili.items[1],
    ],
  };
  const day = updatedDay([loggedChili], swapped, updatedMeals(swapped, meals), chili)!;
  expect(day[0].items[0]).toMatchObject({
    name: 'Black beans',
    key: 'black_beans_cooked',
    grams: 400,
    per100: { kcal: 132 },
  });
  expect(day[0].items[2].name).toBe('Rice');
});
