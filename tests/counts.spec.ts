import { expect, test } from '@playwright/test';
import { dayCount, looksComplete } from '../src/lib/counts';
import { addDays, mondayOf, today } from '../src/lib/dates';
import { mergeDoc } from '../src/lib/merge-docs';
import type { Day, Entry, MealSlot } from '../src/lib/types';
import { expectNoErrors, openWithDays, saved, tap } from './helpers';

/* Which days Week's averages use: the guess, the person's choice, the screen. */

const entry = (meal: MealSlot, kcal: number): Entry => ({
  id: `${meal}-${kcal}`,
  t: '2026-12-01T12:00:00Z',
  meal,
  title: meal,
  source: 'text',
  items: [{ name: meal, key: null, grams: 100, per100: { kcal, p: 10, c: 10, f: 10 } }],
});

test('counts: the guess goes by calories, then by dinner', () => {
  const lunch = [entry('lunch', 1)];
  const dinner = [entry('dinner', 1)];
  expect(looksComplete([], 0, 2000)).toBe(false);
  expect(looksComplete(dinner, 999, 2000)).toBe(false);
  expect(looksComplete(lunch, 1000, 2000)).toBe(false);
  expect(looksComplete(dinner, 1000, 2000)).toBe(true);
  expect(looksComplete(lunch, 1599, 2000)).toBe(false);
  expect(looksComplete(lunch, 1600, 2000)).toBe(true);
});

test('counts: the person’s choice beats the guess, except on an empty day', () => {
  const day: Day = { date: '2026-12-01', entries: [entry('lunch', 400)] };
  expect(dayCount(day, 400, 2000, true).counts).toBe(false);
  expect(dayCount({ ...day, counts: true }, 400, 2000, true).counts).toBe(true);
  expect(dayCount({ ...day, counts: false }, 2000, 2000, true).counts).toBe(false);
  expect(dayCount({ ...day, entries: [], counts: true }, 0, 2000, true).counts).toBe(false);
  /* today waits until it is over */
  expect(dayCount(day, 2000, 2000, false).counts).toBe(false);
  expect(dayCount({ ...day, counts: true }, 2000, 2000, false).counts).toBe(true);
});

test('counts: merging a day keeps the choice, the account’s first', () => {
  const day = { date: '2026-12-01', entries: [] };
  expect(mergeDoc('days', day, { ...day, counts: true })).toEqual({ ...day, counts: true });
  expect(mergeDoc('days', { ...day, counts: false }, { ...day, counts: true })).toEqual({
    ...day,
    counts: false,
  });
  expect(mergeDoc('days', day, day)).toEqual(day);
});

test('Week leaves out an unfinished day until it is counted by hand', async ({ page }) => {
  const monday = addDays(mondayOf(today()), -7);
  const tuesday = addDays(monday, 1);
  const errors = await openWithDays(page, [
    { date: monday, entries: [entry('lunch', 800), entry('dinner', 1200)] },
    { date: tuesday, entries: [entry('breakfast', 400)] },
  ]);
  const stat = (index: number) => page.locator('.stat').nth(index);

  await tap(page, '[data-tab="week"]');
  await tap(page, '[data-act="prevweek"]');
  await expect(stat(0)).toContainText('2,000 kcal (1 × 2,000)');
  await expect(stat(1)).toContainText('1 of 7 days count');
  await expect(stat(2).locator('.v')).toHaveText('2,000');
  await expect(stat(2)).toContainText('rough, only 1 day');
  await expect(page.locator('tr.out')).toHaveCount(6);

  await tap(page, `[data-day="${tuesday}"]`);
  await expect(page.locator('.daycount')).toContainText('Looks unfinished');
  await tap(page, '[data-act="daycount"]');
  await expect(page.locator('.daycount')).toContainText('Counts in Week');
  expect((await saved(page)).days[tuesday]).toMatchObject({ counts: true });

  /* the choice survives another change to the day */
  await tap(page, '.erow summary');
  await tap(page, '[data-act="editentry"]');
  await tap(page, '[data-act="commit"]');
  await expect(page.locator('.daycount')).toContainText('Counts in Week');
  expect((await saved(page)).days[tuesday]).toMatchObject({ counts: true });

  await tap(page, '[data-tab="week"]');
  await expect(stat(1)).toContainText('2 of 7 days count');
  await expect(stat(2).locator('.v')).toHaveText('1,200');

  /* back to the guess: nothing is kept on the day */
  await tap(page, `[data-day="${tuesday}"]`);
  await tap(page, '[data-act="daycount"]');
  await expect(page.locator('.daycount')).toContainText('Looks unfinished');
  expect((await saved(page)).days[tuesday]).not.toHaveProperty('counts');
  await expectNoErrors(errors);
});

test('today stays out of the averages until it is counted', async ({ page }) => {
  await openWithDays(page, [{ date: today(), entries: [entry('dinner', 1900)] }]);
  await expect(page.locator('.daycount')).toContainText('until the day is over');
  await tap(page, '[data-tab="week"]');
  await expect(page.locator('.stat').nth(2).locator('.v')).toHaveText('—');
  await tap(page, '[data-tab="today"]');
  await tap(page, '[data-act="daycount"]');
  await tap(page, '[data-tab="week"]');
  await expect(page.locator('.stat').nth(2).locator('.v')).toHaveText('1,900');
});
