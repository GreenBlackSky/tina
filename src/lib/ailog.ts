import { nowISO, uid } from './dates';
import { thumbnail } from './image';
import type { Item } from './types';

/* The AI log: when switched on (Targets → AI), a record of every estimate on
   this device — what was sent, what came back, how long it took, and what was
   saved in the end — to be saved as a file and read through later. Kept in
   IndexedDB (a database inside the browser; photos would overflow
   localStorage), never in the app's database: it doesn't reach a backup or
   Firestore. Only the switch is in localStorage. */

const SWITCH_STORAGE = 'tina.ai-log';
const DB_NAME = 'tina-ai-log';
const STORE = 'records';
const KEEP_DAYS = 14;
const KEEP_RECORDS = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface LogOutcome {
  /** saved: logged, or saved into a meal; discarded: the review was closed */
  action: 'saved' | 'discarded';
  at: string;
  /** the review's kind: log, editEntry, editMeal, newMeal */
  mode?: string;
  date?: string;
  meal?: string;
  title?: string;
  /** the items as saved, after any changes */
  items?: Item[];
}

export interface LogRecord {
  id: string;
  /** when the request was sent */
  t: string;
  /** e.g. "Claude (claude-sonnet-5-5)" */
  ai: string;
  kind: 'photo' | 'label' | 'text';
  /** "new": opened a review; "append": added to one already open; "swap":
      replaced one of its foods ("Change food") */
  target: 'new' | 'append' | 'swap';
  text?: string;
  notes?: string;
  vegetarian: boolean;
  /** a small JPEG copy of the photo, as a data: URL */
  photo?: string;
  ms: number;
  /** the JSON the AI answered with, as parsed */
  reply?: unknown;
  /** the error code when it failed (cancelled included) */
  error?: string;
  /** the items the app made of the reply, as first shown */
  proposed?: Item[];
  /** what happened next; missing when no review followed (an error) */
  outcome?: LogOutcome;
}

export type NewRecord = Omit<LogRecord, 'id' | 't' | 'photo'> & { t: string; image?: Blob };

export function logOn(): boolean {
  try {
    return localStorage.getItem(SWITCH_STORAGE) === '1';
  } catch {
    return false;
  }
}

export function setLogOn(on: boolean): void {
  try {
    if (on) {
      localStorage.setItem(SWITCH_STORAGE, '1');
    } else {
      localStorage.removeItem(SWITCH_STORAGE);
    }
  } catch {
    /* private mode: not remembered */
  }
}

/* ---------------- IndexedDB ---------------- */

let opening: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return (await openDb()).transaction(STORE, mode).objectStore(STORE);
}

/* One change at a time, in order, so an outcome never arrives before its
   record (making the photo's copy takes a moment). */
let chain: Promise<unknown> = Promise.resolve();

function queue<T>(work: () => Promise<T>): Promise<T> {
  const next = chain.then(work);
  chain = next.catch((e: unknown) => console.warn('AI log:', e));
  return next;
}

/** Plain copies: the app's state objects can't be stored as they are. */
const plain = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

export async function allRecords(): Promise<LogRecord[]> {
  await chain;
  const records = await done((await store('readonly')).getAll() as IDBRequest<LogRecord[]>);
  return records.sort((a, b) => a.t.localeCompare(b.t));
}

export const countRecords = async (): Promise<number> => (await allRecords()).length;

async function prune(): Promise<void> {
  const records = await done((await store('readonly')).getAll() as IDBRequest<LogRecord[]>);
  records.sort((a, b) => b.t.localeCompare(a.t));
  const oldest = new Date(Date.now() - KEEP_DAYS * DAY_MS).toISOString();
  const drop = records.filter((record, index) => index >= KEEP_RECORDS || record.t < oldest);
  if (drop.length) {
    const writable = await store('readwrite');
    await Promise.all(drop.map((record) => done(writable.delete(record.id))));
  }
}

/** Keep a record of one estimate (when the log is on); returns its id. */
export function addRecord(entry: NewRecord): string | null {
  if (!logOn()) {
    return null;
  }
  const id = uid();
  const { image, ...rest } = entry;
  const record: LogRecord = plain({ ...rest, id }); // copied now, before the review changes it
  void queue(async () => {
    const photo = image ? await thumbnail(image) : '';
    if (photo) {
      record.photo = photo;
    }
    await done((await store('readwrite')).put(record));
    await prune();
  });
  return id;
}

/** Add what happened next to these records. */
export function setOutcome(ids: string[] | undefined, outcome: Omit<LogOutcome, 'at'>): void {
  if (!ids?.length) {
    return;
  }
  const full: LogOutcome = plain({ ...outcome, at: nowISO() });
  void queue(async () => {
    for (const id of ids) {
      const record = await done(
        (await store('readonly')).get(id) as IDBRequest<LogRecord | undefined>,
      );
      if (record) {
        await done((await store('readwrite')).put({ ...record, outcome: full }));
      }
    }
  });
}

export function clearRecords(): Promise<void> {
  return queue(async () => {
    await done((await store('readwrite')).clear());
  });
}

/** Download the whole log as tina-ai-log-YYYY-MM-DD.json. */
export async function downloadLog(): Promise<number> {
  const records = await allRecords();
  const file = {
    app: 'tina',
    format: 'ai-log',
    exportedAt: nowISO(),
    records,
  };
  const blob = new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `tina-ai-log-${file.exportedAt.slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return records.length;
}
