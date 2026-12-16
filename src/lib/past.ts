import { mealContains, mealPer100 } from './nutrition';
import type { Entry, Item, SavedMeal } from './types';

/* Editing a saved meal, and what already used it: the days it was logged on
   (entries that remember it, `mealId`) and the meals it is part of (items
   that are the meal, `mealId`). A fixed mistake should reach them; a changed
   recipe should not, so the person is asked. Plain functions. */

/** Meals that would change with this one: itself and every meal containing it. */
function affectedIds(meals: SavedMeal[], id: string): Set<string> {
  return new Set([
    id,
    ...meals.filter((meal) => mealContains(meals, meal.id, id)).map((m) => m.id),
  ]);
}

/** How much already uses a meal: days logged, and other saved meals. */
export function usesOf(
  id: string,
  days: Array<{ date: string; entries: Entry[] }>,
  meals: SavedMeal[],
): { days: number; meals: string[] } {
  const ids = affectedIds(meals, id);
  const dayCount = days.filter((day) =>
    (day.entries ?? []).some(
      (entry) =>
        entry.mealId === id ||
        (entry.items ?? []).some((item) => item.mealId && ids.has(item.mealId)),
    ),
  ).length;
  return {
    days: dayCount,
    meals: meals.filter((meal) => meal.id !== id && ids.has(meal.id)).map((meal) => meal.name),
  };
}

/** Items that are one of these meals get its new name and values; grams stay. */
function updateNested(items: Item[], changed: Map<string, SavedMeal>): Item[] {
  return items.map((item) => {
    const meal = item.mealId ? changed.get(item.mealId) : undefined;
    return meal ? { ...item, name: meal.name, per100: mealPer100(meal) } : item;
  });
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The edited meal, and every saved meal that contains it, with new values. */
export function updatedMeals(updated: SavedMeal, meals: SavedMeal[]): Map<string, SavedMeal> {
  const changed = new Map<string, SavedMeal>([[updated.id, updated]]);
  const current = new Map(meals.map((meal) => [meal.id, meal]));
  current.set(updated.id, updated);
  /* outward, one layer at a time: a meal inside a meal inside a meal */
  for (let round = 0; round <= meals.length; round++) {
    let more = false;
    for (const meal of current.values()) {
      if (meal.id === updated.id) {
        continue;
      }
      const items = updateNested(meal.items ?? [], changed);
      if (!same(items, meal.items)) {
        const next = { ...meal, items };
        current.set(meal.id, next);
        changed.set(meal.id, next);
        more = true;
      }
    }
    if (!more) {
      break;
    }
  }
  return changed;
}

const sameFood = (a: Item, b: Item): boolean =>
  Boolean((a.key && a.key === b.key) || a.name === b.name);

/** The meal's food a logged food now stands for: in the same place as it was
    in the meal (so a food changed for another is followed), else the same food. */
function matchIn(item: Item, old: Item[], updated: Item[]): Item | undefined {
  const place = old.findIndex((own) => sameFood(item, own));
  if (place >= 0 && old.length === updated.length) {
    return updated[place];
  }
  return updated.find((own) => sameFood(item, own));
}

/** A day's entries with the new values, or null when nothing on it changes.
    Entries logged from the edited meal take each food from the meal (its
    name and values); their grams stay. */
export function updatedDay(
  entries: Entry[],
  updated: SavedMeal,
  changed: Map<string, SavedMeal>,
  old?: SavedMeal,
): Entry[] | null {
  let any = false;
  const next = entries.map((entry) => {
    let items = updateNested(entry.items ?? [], changed);
    if (entry.mealId === updated.id) {
      items = items.map((item) => {
        const match = item.mealId ? undefined : matchIn(item, old?.items ?? [], updated.items);
        if (!match) {
          return item;
        }
        const { unit, serving, ...rest } = item;
        const sameKey = match.key === item.key;
        return {
          ...rest,
          name: match.name,
          key: match.key,
          src: match.src,
          per100: { ...match.per100 },
          ...(sameKey && unit ? { unit } : {}),
          ...(sameKey && serving ? { serving } : {}),
        };
      });
    }
    if (same(items, entry.items)) {
      return entry;
    }
    any = true;
    return { ...entry, items };
  });
  return any ? next : null;
}
