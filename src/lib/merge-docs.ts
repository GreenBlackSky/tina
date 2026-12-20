import type { DocData } from './db/types';
import type { Day } from './types';

/* How Tina combines the same document from this device and from the
   account, when this device's data moves into the account (db/merge.ts).

   A day logged in both places keeps every meal from both (matched by the
   entry's id; the account's copy of an entry wins), in the order they were
   logged; whether it counts in Week is the account's choice, else the
   device's. Everything else — a saved meal, a food, the targets — keeps the
   account's copy. */

export function mergeDoc(collection: string, cloud: DocData, device: DocData): DocData {
  if (collection !== 'days') {
    return cloud;
  }
  const cloudDay = cloud as unknown as Day;
  const deviceDay = device as unknown as Day;
  const entries = [...(cloudDay.entries ?? [])];
  const ids = new Set(entries.map((entry) => entry.id));
  for (const entry of deviceDay.entries ?? []) {
    if (!ids.has(entry.id)) {
      entries.push(entry);
      ids.add(entry.id);
    }
  }
  entries.sort((a, b) => (a.t ?? '').localeCompare(b.t ?? ''));
  const counts = cloudDay.counts ?? deviceDay.counts;
  return {
    ...cloudDay,
    entries,
    ...(counts === undefined ? {} : { counts }),
  } as unknown as DocData;
}
