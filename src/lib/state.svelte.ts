import { addRecord, setOutcome } from './ailog';
import { dayCount, type DayCount } from './counts';
import { addDays, MEAL_NAME, mealByHour, mondayOf, nowISO, today, uid } from './dates';
import { database, DbError, local, onDatabase } from './db';
import { account } from './account.svelte';
import { currentEstimator, errorMessage, EstimateError, type Estimator } from './estimate';
import { labelPrompt, mealPrompt } from './estimate/prompts';
import { cleanCode, lookupBarcode } from './barcode';
import { prepareImage } from './image';
import { updatedDay, updatedMeals, usesOf } from './past';
import {
  allFoods,
  clampNumber,
  cleanPer100,
  CUSTOM_PREFIX,
  findFood,
  fmt,
  mealAsItem,
  mealContains,
  mealWeight,
  r0,
  r1,
  sumItems,
  type Food,
} from './nutrition';
import { DEFAULT_PROFILE } from './targets';
import type {
  CustomFood,
  Day,
  Entry,
  Item,
  MealSlot,
  Per100,
  Profile,
  SavedMeal,
  Settings,
} from './types';
import { toast } from './ui/toast.svelte';

/* Everything the screens show, kept live from the database, and every action
   that changes it. Svelte re-draws whatever reads a $state value when it
   changes — like a spreadsheet recalculating. */

export type View = 'today' | 'meals' | 'add' | 'week' | 'settings';
export type CaptureMode = 'photo' | 'label' | 'text' | 'search' | 'barcode' | 'meal';
/** Which capture widget a request belongs to: the Add screen, "+ Add food",
    or "Change food" on one item. */
export type CaptureTarget = 'new' | 'append' | 'swap';

/** A meal being reviewed before it is saved — logged, edited or built. */
export interface Draft {
  mode: 'log' | 'editEntry' | 'editMeal' | 'newMeal';
  date: string;
  meal: MealSlot;
  title: string;
  /** Claude's note about anything uncertain */
  comment: string;
  items: Item[];
  /** how it started: photo, label, text, search, meal */
  source?: string;
  /** log mode: also keep it as a saved meal */
  saveMeal: boolean;
  mealName: string;
  /** a food read from a label or found by barcode, offered for "My foods" */
  labelFood?: { name: string; per100: Per100; from?: 'off'; ref?: string; serving?: number };
  saveFood?: boolean;
  /** editMeal: which saved meal */
  mealId?: string;
  /** editMeal, newMeal: what it makes (total grams, portions); null when not set */
  makes?: number | null;
  portions?: number | null;
  /** log: the saved meal it was started from */
  fromMealId?: string;
  /** log: what that whole meal weighs, and what its foods weigh together
      (they differ once cooked): for logging some grams of it */
  whole?: { grams: number; foods: number };
  /** editEntry: the entry as it was, and its day */
  orig?: Entry;
  origDate?: string;
  /** where Cancel goes back to */
  returnTo?: View;
  /** the AI log's records for the estimates in this draft */
  logIds?: string[];
  /** the name was filled in for you (a product's name), so it may follow the
      meal: "Breakfast" once there are two foods or more */
  autoTitle?: boolean;
}

const DEFAULT_SETTINGS: Settings = { kcal: 2000, p: 150, c: 200, f: 65, isSet: false };
const MAX_ITEMS = 25;
const MAX_GRAMS = 3000;
const MAX_NAME = 80;
/** How many days of log the app listens to. */
const DAYS_LOADED = 400;
const ARM_MS = 3500;

export const data = $state({
  settings: { ...DEFAULT_SETTINGS } as Settings,
  days: {} as Record<string, Day>,
  meals: [] as SavedMeal[],
  foods: [] as CustomFood[],
});

/** Where the data lives now: this device, the signed-in account, or still
    opening the account (see db/index.ts). */
export const storage = $state({ where: 'device' as 'device' | 'account' | 'waiting' });

export const ui = $state({
  view: 'today' as View,
  /** the day shown on Today */
  date: today(),
  /** the Monday shown on Week */
  weekStart: mondayOf(today()),
  /** the Add screen's capture mode */
  mode: 'photo' as CaptureMode,
  /** the review screen's "+ Add food" panel, and its mode */
  addOpen: false,
  addMode: null as CaptureMode | null,
  /** "Change food": how the replacement is found */
  swapMode: 'search' as CaptureMode,
  file: null as Blob | null,
  fileUrl: null as string | null,
  fileNote: '',
  notes: '',
  text: '',
  /** a request in flight: which kind, and for which widget */
  busy: null as 'photo' | 'label' | 'text' | 'barcode' | null,
  busyTarget: null as CaptureTarget | null,
  error: '',
  errorTarget: null as CaptureTarget | null,
  draft: null as Draft | null,
  /** the food search box, and what a picked result is for */
  search: '',
  searchFor: null as { type: 'new' | 'add' | 'meal' } | { type: 'swap'; index: number } | null,
  /** a delete button waiting for its second tap, e.g. 'e:<entryId>' */
  armed: null as string | null,
  /** the target calculator's inputs */
  profile: { ...DEFAULT_PROFILE } as Profile,
  /** the meal slot "+ Add lunch" was tapped for */
  pendingMeal: null as MealSlot | null,
  mealQuery: '',
  /** bumped when the AI settings change, so screens re-check them */
  estimatorVersion: 0,
  /** saving an edited meal that was already used: what used it, while asking */
  askPast: null as { days: number; meals: string[] } | null,
  /** saving a meal with no total weight: the sum of its foods, while asking */
  askWeight: null as number | null,
});

let abortController: AbortController | null = null;

export const isVegetarian = (): boolean => data.settings.diet === 'vegetarian';
export const foodList = (): Food[] => allFoods(data.foods, isVegetarian());

export function estimator(): Estimator | null {
  void ui.estimatorVersion;
  return currentEstimator(account.now.status === 'signed-in');
}

export function dayTotals(date: string): Per100 {
  return sumItems((data.days[date]?.entries ?? []).flatMap((entry) => entry.items));
}

/** Whether a day is in Week's averages (see counts.ts). */
export function countOf(date: string): DayCount {
  return dayCount(data.days[date], dayTotals(date).kcal, data.settings.kcal, date < today());
}

/* ---------------- loading ---------------- */

/** Listen to the database, and start over whenever it changes (signing in
    or out swaps this device's data for the account's). */
export function startState(): void {
  let stops: Array<() => void> = [];
  let first = true;
  onDatabase((db) => {
    for (const stop of stops) {
      stop();
    }
    stops = [];
    if (!first) {
      data.settings = { ...DEFAULT_SETTINGS };
      data.days = {};
      data.meals = [];
      data.foods = [];
    }
    first = false;
    if (!db) {
      storage.where = 'waiting';
      return;
    }
    storage.where = db === local ? 'device' : 'account';
    stops = [
      db
        .collection<Day>('days')
        .orderBy('date', 'desc')
        .limit(DAYS_LOADED)
        .onSnapshot((snap) => {
          data.days = Object.fromEntries(snap.docs.map((doc) => [doc.id, doc.data()]));
        }),
      db.collection<SavedMeal>('meals').onSnapshot((snap) => {
        data.meals = snap.docs
          .map((doc) => ({ ...doc.data(), id: doc.id }))
          .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      }),
      db.collection<CustomFood>('foods').onSnapshot((snap) => {
        data.foods = snap.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
      }),
      db.doc<Settings>('settings/targets').onSnapshot((snap) => {
        if (snap.exists) {
          const saved = snap.data()!;
          data.settings = { ...data.settings, ...saved, isSet: saved.isSet !== false };
        }
      }),
    ];
  });
}

/* ---------------- saving (one write at a time, in order) ---------------- */

let writeChain: Promise<void> = Promise.resolve();

function queue(write: () => Promise<void>): Promise<void> {
  writeChain = writeChain.then(write).catch((e) => {
    console.error(e);
    toast(
      e instanceof DbError && e.code === 'quota_exceeded'
        ? 'Storage is full — delete old saved meals.'
        : 'Couldn’t save. Try again.',
    );
  });
  return writeChain;
}

async function getDay(date: string): Promise<Day> {
  const snap = await (await database()).doc<Day>(`days/${date}`).get();
  return snap.exists ? snap.data()! : { date, entries: [] };
}

/** Save a day as it was read, with these entries: its other fields stay. */
async function putDay(day: Day, entries: Entry[]): Promise<void> {
  const next: Day = { ...day, entries };
  data.days[day.date] = next;
  await (await database()).doc<Day>(`days/${day.date}`).set(next);
}

/** Count a day in Week, or leave it out. Choosing what the app would guess
    anyway clears the choice. */
export function setCounts(date: string, counts: boolean): Promise<void> {
  const { guess } = countOf(date);
  return queue(async () => {
    const day = { ...(await getDay(date)) };
    delete day.counts;
    if (counts !== guess) {
      day.counts = counts;
    }
    await putDay(day, day.entries ?? []);
  });
}

export function addEntry(date: string, entry: Entry): Promise<void> {
  return queue(async () => {
    const day = await getDay(date);
    await putDay(day, [...(day.entries ?? []), entry]);
  });
}

export function removeEntry(date: string, id: string): Promise<void> {
  return queue(async () => {
    const day = await getDay(date);
    await putDay(
      day,
      (day.entries ?? []).filter((entry) => entry.id !== id),
    );
  });
}

export function saveMeal(meal: SavedMeal): Promise<void> {
  return queue(async () => (await database()).doc<SavedMeal>(`meals/${meal.id}`).set(meal));
}

export function deleteMeal(id: string): Promise<void> {
  return queue(async () => (await database()).doc(`meals/${id}`).delete());
}

export function saveFood(food: CustomFood): Promise<void> {
  return queue(async () => (await database()).doc<CustomFood>(`foods/${food.id}`).set(food));
}

export function deleteFood(id: string): Promise<void> {
  return queue(async () => (await database()).doc(`foods/${id}`).delete());
}

export function saveSettings(settings: Omit<Settings, 'isSet' | 'diet'>): Promise<void> {
  data.settings = { ...settings, diet: data.settings.diet || '', isSet: true };
  const snapshot = { ...data.settings };
  return queue(async () => (await database()).doc<Settings>('settings/targets').set(snapshot));
}

export function setDiet(diet: '' | 'vegetarian'): void {
  data.settings.diet = diet;
  const snapshot = { ...data.settings };
  void queue(async () => (await database()).doc<Settings>('settings/targets').set(snapshot));
  toast(diet ? 'Vegetarian mode on' : 'Vegetarian mode off');
}

/* ---------------- navigation ---------------- */

export function go(view: View): void {
  ui.view = view;
  ui.armed = null;
  if (view === 'settings') {
    ui.profile = { ...DEFAULT_PROFILE, ...(data.settings.profile ?? {}) } as Profile;
  }
  window.scrollTo(0, 0);
}

/** Show one day's log. */
export function openDay(date: string): void {
  ui.date = date;
  go('today');
}

/** Delete buttons need two taps; true on the second. */
export function arm(key: string): boolean {
  if (ui.armed === key) {
    ui.armed = null;
    return true;
  }
  ui.armed = key;
  setTimeout(() => {
    if (ui.armed === key) {
      ui.armed = null;
    }
  }, ARM_MS);
  return false;
}

/* ---------------- capture: photos, text, search ---------------- */

export function clearFile(): void {
  if (ui.fileUrl) {
    URL.revokeObjectURL(ui.fileUrl);
  }
  ui.file = null;
  ui.fileUrl = null;
}

export async function takeFile(file: File): Promise<void> {
  clearFile();
  ui.error = '';
  ui.fileNote = 'Preparing photo…';
  const { blob, note } = await prepareImage(file);
  takePhoto(blob, note);
}

/** A photo ready to send: from the gallery (above) or Tina's own camera. */
export function takePhoto(blob: Blob, note = ''): void {
  clearFile();
  ui.error = '';
  ui.file = blob;
  ui.fileUrl = URL.createObjectURL(blob);
  ui.fileNote = note;
}

function newDraft(fields: Partial<Draft>): Draft {
  const meal = ui.pendingMeal ?? mealByHour();
  ui.pendingMeal = null;
  return {
    mode: 'log',
    date: ui.date,
    meal,
    title: '',
    comment: '',
    items: [],
    saveMeal: false,
    mealName: '',
    ...fields,
  };
}

/** "+ Add food" in the review: opens on Search, which shows recent foods. */
export function openAdd(): void {
  ui.addOpen = true;
  ui.addMode = 'search';
  ui.searchFor = { type: 'add' };
  ui.search = '';
  ui.error = '';
}

export function closeAdd(): void {
  ui.addOpen = false;
  ui.addMode = null;
  if (ui.searchFor?.type === 'add' || ui.searchFor?.type === 'meal') {
    ui.searchFor = null;
  }
  ui.search = '';
}

/** Foods added to the open review; a name filled in for you follows the meal. */
function addToDraft(items: Item[]): void {
  const draft = ui.draft;
  if (!draft) {
    return;
  }
  draft.items.push(...(draft.whole ? items.map((item) => ({ ...item, extra: true })) : items));
  followMeal();
  closeAdd();
}

/** "Change food": the item being changed becomes this food, keeping its grams. */
function replaceSwapped(item: Item): void {
  const purpose = ui.searchFor;
  if (ui.draft && purpose?.type === 'swap' && ui.draft.items[purpose.index]) {
    const old = ui.draft.items[purpose.index];
    ui.draft.items[purpose.index] = {
      ...item,
      grams: old.grams,
      ...(old.extra ? { extra: true } : {}),
    };
  }
  ui.searchFor = null;
  ui.search = '';
  ui.swapMode = 'search';
}

/** With two foods or more, a name that was filled in for you becomes the
    meal's: "Breakfast". */
export function followMeal(): void {
  const draft = ui.draft;
  if (draft?.mode === 'log' && draft.autoTitle && draft.items.length >= 2) {
    draft.title = MEAL_NAME[draft.meal];
  }
}

function resetCapture(): void {
  clearFile();
  ui.notes = '';
  ui.text = '';
  ui.fileNote = '';
}

/** The last answer from the AI, for the AI log. */
let lastReply: unknown;

async function ask(
  prompt: string,
  images: Blob[] | undefined,
  signal: AbortSignal,
): Promise<Record<string, unknown> | null> {
  const reply = await estimator()!.json(prompt, { images, signal });
  lastReply = reply;
  return reply as Record<string, unknown> | null;
}

async function readLabel(target: CaptureTarget, signal: AbortSignal): Promise<Item[] | null> {
  const result = await ask(labelPrompt(ui.notes), [ui.file!], signal);
  const per100 = cleanPer100(result?.per100);
  if (!per100) {
    ui.error = String(result?.comment || '') || 'Couldn’t read a nutrition label in that photo.';
    return null;
  }
  const name = String(result?.name || 'Packaged food').slice(0, MAX_NAME);
  const serving = r1(clampNumber(result?.servingGrams, MAX_GRAMS));
  const grams = clampNumber(result?.gramsEaten, MAX_GRAMS) || serving || 100;
  const item: Item = {
    name,
    key: null,
    grams: r0(grams),
    per100,
    src: 'label',
    ...(serving ? { serving } : {}),
  };
  if (target === 'new') {
    ui.draft = newDraft({
      title: name,
      source: 'label',
      comment: String(result?.comment || ''),
      items: [item],
      labelFood: { name, per100, ...(serving ? { serving } : {}) },
      saveFood: true,
      autoTitle: true,
    });
    return [];
  }
  if (!data.foods.some((food) => food.name === name)) {
    void saveFood({
      id: uid(),
      name,
      per100,
      createdAt: nowISO(),
      ...(serving ? { serving } : {}),
    });
    toast(`${target === 'swap' ? 'Changed to' : 'Added'} “${name}” and saved it to My foods`);
  }
  return [item];
}

async function estimateMeal(
  kind: 'photo' | 'text',
  target: CaptureTarget,
  signal: AbortSignal,
): Promise<Item[] | null> {
  const prompt = mealPrompt({
    kind,
    text: ui.text,
    notes: ui.notes,
    vegetarian: isVegetarian(),
    foods: foodList(),
  });
  const result = await ask(prompt, kind === 'photo' ? [ui.file!] : undefined, signal);
  const raw = Array.isArray(result?.items) ? (result.items as unknown[]).slice(0, MAX_ITEMS) : [];
  const items = raw
    .map((value): Item | null => {
      const found = value as Record<string, unknown> | null;
      const food = findFood(found?.key as string, data.foods, isVegetarian());
      const grams = r0(clampNumber(found?.grams, MAX_GRAMS));
      if (food) {
        return {
          name: food.name,
          key: food.key,
          grams,
          per100: { ...food.per100 },
          src: food.src,
          guess: String(found?.name || ''),
        };
      }
      const per100 = cleanPer100(found?.per100);
      return per100
        ? {
            name: String(found?.name || 'Food').slice(0, MAX_NAME),
            key: null,
            grams,
            per100,
            src: 'est',
          }
        : null;
    })
    .filter((item): item is Item => item !== null);
  if (!items.length) {
    ui.error =
      String(result?.comment || '') || 'No food found. Try another photo or describe it in text.';
    return null;
  }
  if (target === 'new') {
    ui.draft = newDraft({
      title: String(result?.title || '').slice(0, MAX_NAME),
      source: kind,
      comment: String(result?.comment || ''),
      items,
    });
    return [];
  }
  if (result?.comment && ui.draft) {
    ui.draft.comment = String(result.comment);
  }
  return items;
}

/** Ask Claude about the photo, label or text in the capture widget. */
export async function runEstimate(
  kind: 'photo' | 'label' | 'text',
  target: CaptureTarget,
): Promise<void> {
  if (!estimator() || ui.busy) {
    return;
  }
  ui.error = '';
  ui.errorTarget = target;
  ui.busy = kind;
  ui.busyTarget = target;
  abortController = new AbortController();
  /* what the AI log needs, taken before the capture is cleared */
  const sent = {
    t: nowISO(),
    ai: estimator()!.name,
    kind,
    target,
    text: kind === 'text' ? ui.text : undefined,
    notes: kind === 'text' ? undefined : ui.notes,
    vegetarian: isVegetarian(),
    image: kind === 'text' ? undefined : (ui.file ?? undefined),
  };
  const started = performance.now();
  lastReply = undefined;
  let added: Item[] | null = null;
  let failed = '';
  try {
    added =
      kind === 'label'
        ? await readLabel(target, abortController.signal)
        : await estimateMeal(kind, target, abortController.signal);
  } catch (e) {
    const code = e instanceof EstimateError ? e.code : '';
    failed = code || 'unknown';
    if (code !== 'cancelled') {
      console.warn('Estimate failed:', e); // the service's own words, for debugging
    }
    ui.error = errorMessage(e) + (code && code !== 'cancelled' ? ` (${code})` : '');
  } finally {
    /* a new review shows the draft's items; "add to this meal" returns them */
    let proposed: Item[] | undefined;
    if (added?.length) {
      proposed = added;
    } else if (added && ui.draft) {
      proposed = ui.draft.items;
    }
    const logId = addRecord({
      ...sent,
      ms: Math.round(performance.now() - started),
      reply: lastReply,
      error: failed || undefined,
      proposed,
    });
    if (logId && added && ui.draft) {
      ui.draft.logIds = [...(ui.draft.logIds ?? []), logId];
    }
    if (added) {
      if (added.length && ui.draft && target === 'swap') {
        replaceSwapped(added[0]);
      } else if (added.length && ui.draft) {
        addToDraft(added);
        toast(`Added ${added.length} item${added.length > 1 ? 's' : ''}`);
      }
      resetCapture();
    }
    ui.busy = null;
    abortController = null;
  }
}

export function stopEstimate(): void {
  abortController?.abort();
}

/** Show a found food: open it for review, or add it to the open one. */
function useBarcodeItem(item: Item, target: CaptureTarget, labelFood?: Draft['labelFood']): void {
  if (target === 'new') {
    ui.draft = newDraft({
      title: item.name,
      source: 'barcode',
      items: [item],
      labelFood,
      saveFood: Boolean(labelFood),
      autoTitle: true,
    });
    return;
  }
  const verb = target === 'swap' ? 'Changed to' : 'Added';
  if (labelFood) {
    void saveFood({ id: uid(), createdAt: nowISO(), ...labelFood });
    toast(`${verb} “${item.name}” and saved it to My foods`);
  } else {
    toast(`${verb} ${item.name}`);
  }
  if (target === 'swap') {
    replaceSwapped(item);
  } else {
    addToDraft([item]);
  }
}

/** A barcode, scanned or typed: a product already in My foods is used at
    once; otherwise it is looked up in Open Food Facts. */
export async function findBarcode(text: string, target: CaptureTarget): Promise<void> {
  if (ui.busy) {
    return;
  }
  ui.error = '';
  ui.errorTarget = target;
  const code = cleanCode(text);
  if (!code) {
    ui.error = 'That doesn’t look like a barcode: it should be 8, 12 or 13 digits.';
    return;
  }
  const mine = data.foods.find((food) => food.ref === code);
  if (mine) {
    const item: Item = {
      name: mine.name,
      key: CUSTOM_PREFIX + mine.id,
      grams: mine.serving || 100,
      per100: { ...mine.per100 },
      src: 'custom',
    };
    useBarcodeItem(item, target);
    return;
  }
  ui.busy = 'barcode';
  ui.busyTarget = target;
  abortController = new AbortController();
  try {
    const found = await lookupBarcode(code, abortController.signal);
    if (found.status === 'not_found') {
      ui.error = `Barcode ${code} isn’t in Open Food Facts. Take a Label photo instead.`;
    } else if (found.status === 'no_values') {
      ui.error = `Found “${found.name}”, but Open Food Facts has no nutrition values for it. Take a Label photo instead.`;
    } else {
      const name = found.name.slice(0, MAX_NAME);
      const serving = r1(clampNumber(found.servingGrams, MAX_GRAMS));
      const item: Item = {
        name,
        key: null,
        grams: r0(serving || 100),
        per100: found.per100,
        src: 'barcode',
        ...(serving ? { serving } : {}),
      };
      useBarcodeItem(item, target, {
        name,
        per100: { ...found.per100 },
        from: 'off',
        ref: code,
        ...(serving ? { serving } : {}),
      });
    }
  } catch (e) {
    if (!abortController?.signal.aborted) {
      console.warn('Barcode lookup failed:', e);
      ui.error = 'Couldn’t reach Open Food Facts. Check your connection and try again.';
    }
  } finally {
    ui.busy = null;
    abortController = null;
  }
}

/** A food picked from search: start a draft, add it, or swap an item for it. */
export function pickFood(key: string): void {
  const food = findFood(key, data.foods, isVegetarian());
  if (!food) {
    return;
  }
  const item: Item = {
    name: food.name,
    key: food.key,
    grams: 100,
    per100: { ...food.per100 },
    src: food.src,
  };
  const purpose = ui.searchFor ?? { type: 'new' as const };
  if (purpose.type === 'swap' && ui.draft) {
    replaceSwapped(item);
  } else if (purpose.type === 'add' && ui.draft) {
    addToDraft([item]);
  } else {
    ui.draft = newDraft({ source: 'search', items: [item], autoTitle: true });
  }
  ui.searchFor = null;
  ui.search = '';
}

/** A saved meal picked as one food: start a draft with it, or add it. */
export function pickMeal(id: string): void {
  const meal = data.meals.find((other) => other.id === id);
  if (meal && !ui.draft) {
    ui.draft = newDraft({ source: 'meal', items: [mealAsItem(meal)], autoTitle: true });
  } else if (meal && !mealContains(data.meals, meal.id, ui.draft?.mealId)) {
    addToDraft([mealAsItem(meal)]);
    toast(`Added ${meal.name}`);
  }
  closeAdd();
}

/* ---------------- drafts ---------------- */

const copyItems = (items: Item[]): Item[] =>
  items.map((item) => ({ ...item, per100: { ...item.per100 } }));

function openDraft(draft: Draft): void {
  closeAdd();
  ui.draft = draft;
  ui.searchFor = null;
  ui.search = '';
  ui.error = '';
  ui.view = 'add';
  window.scrollTo(0, 0);
}

/** "Log it" on a saved meal: open it for review first. */
export function startDraftFromMeal(meal: SavedMeal): void {
  const foods = mealWeight({ items: meal.items });
  ui.draft = newDraft({
    date: ui.date,
    title: meal.name,
    source: 'meal',
    items: copyItems(meal.items),
    fromMealId: meal.id,
    ...(foods > 0 ? { whole: { grams: mealWeight(meal), foods } } : {}),
  });
  ui.view = 'add';
  window.scrollTo(0, 0);
}

export function newSavedMeal(): void {
  openDraft({
    mode: 'newMeal',
    title: '',
    items: [],
    returnTo: 'meals',
    date: today(),
    meal: 'snack',
    comment: '',
    saveMeal: false,
    mealName: '',
  });
}

export function editSavedMeal(meal: SavedMeal): void {
  openDraft({
    mode: 'editMeal',
    mealId: meal.id,
    title: meal.name,
    items: copyItems(meal.items),
    makes: meal.makes || null,
    portions: meal.portions || null,
    returnTo: 'meals',
    date: today(),
    meal: 'snack',
    comment: '',
    saveMeal: false,
    mealName: '',
  });
}

export function editEntry(entry: Entry): void {
  openDraft({
    mode: 'editEntry',
    orig: entry,
    origDate: ui.date,
    date: ui.date,
    meal: entry.meal || 'snack',
    title: entry.title,
    items: copyItems(entry.items),
    returnTo: 'today',
    comment: '',
    saveMeal: false,
    mealName: '',
  });
}

/** "+ Add to this" on Today: the entry opens for review with Add food open. */
export function addToEntry(entry: Entry): void {
  editEntry(entry);
  openAdd();
}

export function logEntryAgain(entry: Entry): void {
  ui.draft = newDraft({
    date: today(),
    meal: entry.meal,
    title: entry.title,
    source: 'meal',
    items: entry.items.map((item) => ({ ...item })),
    fromMealId: entry.mealId,
  });
  ui.view = 'add';
}

export function cancelDraft(): void {
  const back = ui.draft?.returnTo;
  ui.askPast = null;
  ui.askWeight = null;
  setOutcome(ui.draft?.logIds, { action: 'discarded', mode: ui.draft?.mode });
  abortController?.abort();
  ui.draft = null;
  closeAdd();
  clearFile();
  ui.fileNote = '';
  ui.searchFor = null;
  ui.search = '';
  ui.error = '';
  if (back) {
    ui.view = back;
  }
}

function finishDraft(view: View): void {
  ui.draft = null;
  ui.searchFor = null;
  ui.search = '';
  ui.error = '';
  ui.view = view;
  window.scrollTo(0, 0);
}

/** A title from the first three foods: "Rice, Tofu, Broccoli". */
const titleFrom = (items: Item[]): string =>
  items
    .map((item) => item.name.split(',')[0])
    .slice(0, 3)
    .join(', ');

/** Saving an edited meal: update the days and meals that used it, or keep
    them as they were. */
function updatePast(updated: SavedMeal, old?: SavedMeal): void {
  const changed = updatedMeals(updated, data.meals);
  for (const meal of changed.values()) {
    if (meal.id !== updated.id) {
      void saveMeal({ ...meal, updatedAt: nowISO() });
    }
  }
  const dates = Object.values(data.days)
    .filter((day) => updatedDay(day.entries ?? [], updated, changed, old))
    .map((day) => day.date);
  for (const date of dates) {
    /* each day read fresh, so nothing logged meanwhile is lost */
    void queue(async () => {
      const day = await getDay(date);
      const entries = updatedDay(day.entries ?? [], updated, changed, old);
      if (entries) {
        await putDay(day, entries);
      }
    });
  }
  const meals = changed.size - 1;
  const parts = [
    dates.length ? `${dates.length} day${dates.length === 1 ? '' : 's'}` : '',
    meals ? `${meals} meal${meals === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  toast(parts.length ? `Meal updated, and ${parts.join(' and ')}` : 'Meal updated');
}

/** Save the draft. A saved meal may ask first: about its missing total weight
    (`weightOk`: the sum is fine), then about what already used it (`past`). */
export async function commitDraft(past?: 'update' | 'keep', weightOk = false): Promise<void> {
  const draft = ui.draft;
  ui.askPast = null;
  ui.askWeight = null;
  if (!draft || !draft.items.length) {
    return;
  }
  const items: Item[] = draft.items
    .filter((item) => Number(item.grams) > 0)
    .map((item) => ({
      name: item.name,
      key: item.key || null,
      grams: r1(Number(item.grams)),
      per100: item.per100,
      src: item.src,
      ...(item.unit && item.unit !== 'g' ? { unit: item.unit } : {}),
      ...(item.serving ? { serving: item.serving } : {}),
      ...(item.mealId ? { mealId: item.mealId } : {}),
    }));
  if (!items.length) {
    toast('Set a weight for at least one item.');
    return;
  }
  const title = (draft.title || '').trim() || titleFrom(items);
  setOutcome(draft.logIds, {
    action: 'saved',
    mode: draft.mode,
    date: draft.mode === 'log' || draft.mode === 'editEntry' ? draft.date : undefined,
    meal: draft.mode === 'log' || draft.mode === 'editEntry' ? draft.meal : undefined,
    title,
    items,
  });

  if (draft.mode === 'editMeal' || draft.mode === 'newMeal') {
    const base: Partial<SavedMeal> =
      draft.mode === 'editMeal' ? (data.meals.find((meal) => meal.id === draft.mealId) ?? {}) : {};
    const rest = { ...base };
    delete rest.makes;
    delete rest.portions;
    const makes = r1(clampNumber(draft.makes, 100_000));
    const portions = r0(clampNumber(draft.portions, 1000));
    const meal: SavedMeal = {
      ...rest,
      id: draft.mealId || uid(),
      name: title,
      items,
      createdAt: base.createdAt || nowISO(),
      updatedAt: nowISO(),
      ...(makes ? { makes } : {}),
      ...(portions ? { portions } : {}),
    };
    /* with portions set, a portion is right whatever the meal weighs */
    if (!makes && !portions && !weightOk && !past) {
      ui.askWeight = mealWeight(meal);
      return;
    }
    if (draft.mode === 'editMeal' && !past) {
      const uses = usesOf(meal.id, Object.values(data.days), data.meals);
      if (uses.days || uses.meals.length) {
        ui.askPast = uses;
        return;
      }
    }
    const old = data.meals.find((other) => other.id === meal.id);
    void saveMeal(meal);
    finishDraft('meals');
    if (past === 'update') {
      updatePast(meal, old);
    } else {
      toast(draft.mode === 'editMeal' ? 'Meal updated' : 'Meal saved');
    }
    return;
  }

  if (draft.mode === 'editEntry' && draft.orig && draft.origDate) {
    const original = draft.orig;
    const fromDate = draft.origDate;
    const toDate = draft.date || fromDate;
    const updated: Entry = { ...original, meal: draft.meal, title, items, editedAt: nowISO() };
    void queue(async () => {
      const fromDay = await getDay(fromDate);
      if (toDate === fromDate) {
        await putDay(
          fromDay,
          (fromDay.entries ?? []).map((entry) => (entry.id === original.id ? updated : entry)),
        );
      } else {
        await putDay(
          fromDay,
          (fromDay.entries ?? []).filter((entry) => entry.id !== original.id),
        );
        const toDay = await getDay(toDate);
        await putDay(toDay, [...(toDay.entries ?? []), updated]);
      }
    });
    ui.date = toDate;
    finishDraft('today');
    toast('Changes saved');
    return;
  }

  const entry: Entry = {
    id: uid(),
    t: nowISO(),
    meal: draft.meal,
    title,
    source: draft.source || 'manual',
    items,
    ...(draft.fromMealId ? { mealId: draft.fromMealId } : {}),
  };
  const date = draft.date || today();
  void addEntry(date, entry);
  if (draft.saveMeal) {
    void saveMeal({
      id: uid(),
      name: (draft.mealName || title).trim(),
      items,
      createdAt: nowISO(),
    });
  }
  if (draft.labelFood && draft.saveFood) {
    const { from, ref, serving } = draft.labelFood;
    void saveFood({
      id: uid(),
      name: draft.labelFood.name,
      per100: { ...draft.labelFood.per100 },
      createdAt: nowISO(),
      ...(from && ref ? { from, ref } : {}),
      ...(serving ? { serving } : {}),
    });
  }
  closeAdd();
  resetCapture();
  ui.date = date;
  finishDraft('today');
  toast(`Logged ${fmt(sumItems(items).kcal)} kcal`);
}

/** How many grams of the saved meal being logged its foods now add up to. */
export function draftAmount(draft: Draft): number {
  const items = draft.items.filter((item) => !item.extra);
  return draft.whole ? (mealWeight({ items }) * draft.whole.grams) / draft.whole.foods : 0;
}

/** Log this many grams of the saved meal: its foods in the proportions of
    `from`, their grams before typing began (so "1", then "13" loses nothing). */
export function setDraftAmount(grams: number, from: { amount: number; grams: number[] }): void {
  if (!ui.draft || !(grams > 0) || !(from.amount > 0)) {
    return;
  }
  for (const [index, item] of ui.draft.items.entries()) {
    if (!item.extra) {
      item.grams = (from.grams[index] * Math.min(grams, 100_000)) / from.amount;
    }
  }
}

export function scaleDraft(factor: number): void {
  if (ui.draft && factor > 0) {
    for (const item of ui.draft.items) {
      item.grams = r1((Number(item.grams) || 0) * factor);
    }
  }
}

export function saveEntryAsMeal(entry: Entry): void {
  void saveMeal({ id: uid(), name: entry.title, items: entry.items, createdAt: nowISO() });
  toast('Saved to regular meals');
}

export function previousDay(): void {
  ui.date = addDays(ui.date, -1);
}

export function nextDay(): void {
  if (ui.date < today()) {
    ui.date = addDays(ui.date, 1);
  }
}
