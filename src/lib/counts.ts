import type { Day, Entry } from './types';

/* Which days Week's averages can use. A day where the logging stopped halfway
   looks like a day of eating very little, so it is left out. The app guesses
   from the calories and the meals; the person's own choice, saved on the day
   as `counts`, beats the guess. */

/** Below this share of the target, a day looks unfinished. */
export const UNFINISHED_BELOW = 0.5;
/** From this share of the target, a day looks complete whatever its meals. */
export const COMPLETE_FROM = 0.8;

/** The guess for a day that is over. Between the two limits it takes a logged
    dinner: breakfast and lunch alone are what stopping midday looks like. */
export function looksComplete(entries: Entry[], kcal: number, target: number): boolean {
  if (!entries.length || kcal < target * UNFINISHED_BELOW) {
    return false;
  }
  return kcal >= target * COMPLETE_FROM || entries.some((entry) => entry.meal === 'dinner');
}

export interface DayCount {
  /** in Week's averages */
  counts: boolean;
  /** what it would be without the person's choice */
  guess: boolean;
  /** the person's choice decided it */
  chosen: boolean;
}

/** Whether a day counts. A day with nothing logged never does; today doesn't
    until it is over, unless the person says so. */
export function dayCount(
  day: Day | undefined,
  kcal: number,
  target: number,
  over: boolean,
): DayCount {
  const entries = day?.entries ?? [];
  const guess = over && looksComplete(entries, kcal, target);
  if (!entries.length || day?.counts === undefined) {
    return { counts: guess, guess, chosen: false };
  }
  return { counts: day.counts, guess, chosen: true };
}
