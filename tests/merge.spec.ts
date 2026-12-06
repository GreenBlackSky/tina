import { expect, test } from '@playwright/test';
import {
  changedSince,
  countDocs,
  fingerprints,
  mergeInto,
  type Collections,
} from '../src/lib/db/merge';
import { mergeDoc } from '../src/lib/merge-docs';

/* Moving this device's data into the account on sign-in (db/merge.ts and
   Tina's merge-docs.ts). Plain functions: no page is opened. */

const entry = (id: string, t: string, title = id) => ({
  id,
  t,
  meal: 'lunch',
  title,
  source: 'text',
  items: [],
});

test('merge: an empty account gets everything from the device', () => {
  const device: Collections = {
    days: { '2026-12-01': { date: '2026-12-01', entries: [entry('a', '2026-12-01T12:00')] } },
    settings: { targets: { kcal: 1800, p: 120, c: 180, f: 60, isSet: true } },
  };
  expect(mergeInto({}, device, mergeDoc)).toEqual(device);
});

test('merge: a day logged in both places keeps every meal, in time order', () => {
  const cloud: Collections = {
    days: {
      '2026-12-01': {
        date: '2026-12-01',
        entries: [entry('b', '2026-12-01T13:00', 'from phone'), entry('a', '2026-12-01T08:00')],
      },
    },
  };
  const device: Collections = {
    days: {
      '2026-12-01': {
        date: '2026-12-01',
        entries: [entry('a', '2026-12-01T08:00', 'old copy'), entry('c', '2026-12-01T10:00')],
      },
    },
  };
  const writes = mergeInto(cloud, device, mergeDoc);
  const day = writes.days['2026-12-01'] as { entries: Array<{ id: string; title: string }> };
  expect(day.entries.map((e) => e.id)).toEqual(['a', 'c', 'b']);
  /* the account's copy of an entry wins */
  expect(day.entries[0].title).toBe('a');
});

test('merge: nothing is written when the account already has it all', () => {
  const day = { date: '2026-12-01', entries: [entry('a', '2026-12-01T08:00')] };
  const cloud: Collections = {
    days: { '2026-12-01': day },
    meals: { m1: { id: 'm1', name: 'X' } },
  };
  const device: Collections = {
    days: { '2026-12-01': { ...day, entries: [...day.entries] } },
    meals: { m1: { id: 'm1', name: 'Old name' } },
  };
  expect(countDocs(mergeInto(cloud, device, mergeDoc))).toBe(0);
});

test('merge: meals, foods and targets keep the account’s copy', () => {
  const cloud: Collections = { settings: { targets: { kcal: 2000 } } };
  const device: Collections = {
    settings: { targets: { kcal: 1500 } },
    foods: { f1: { id: 'f1', name: 'Oats' } },
  };
  expect(mergeInto(cloud, device, mergeDoc)).toEqual({ foods: { f1: { id: 'f1', name: 'Oats' } } });
});

test('merge: only documents changed since the last hand-over are merged again', () => {
  const device: Collections = {
    days: {
      '2026-12-01': { date: '2026-12-01', entries: [entry('a', '2026-12-01T08:00')] },
      '2026-12-02': { date: '2026-12-02', entries: [] },
    },
  };
  const seen = fingerprints(device);
  expect(countDocs(changedSince(device, seen))).toBe(0);

  device.days['2026-12-02'] = { date: '2026-12-02', entries: [entry('b', '2026-12-02T09:00')] };
  device.days['2026-12-03'] = { date: '2026-12-03', entries: [] };
  expect(Object.keys(changedSince(device, seen).days).sort()).toEqual(['2026-12-02', '2026-12-03']);
});
