import { estimateRolls, gearScore } from "./gear";
import type { Account, GearSlot, Item } from "./types";

/** Removes an item from the account and from the hero wearing it. Returns false if it wasn't there. */
export function removeItem(acc: Account, itemId: string): boolean {
  const i = acc.items.findIndex((x) => x.id === itemId);
  if (i < 0) return false;
  acc.items.splice(i, 1);
  for (const h of acc.heroes) for (const s of Object.keys(h.equipment) as GearSlot[]) if (h.equipment[s] === itemId) delete h.equipment[s];
  return true;
}

/**
 * Keeps a gear level or main value entered by hand when fresh data (a scan or
 * re-import) still can't read it. Matches items by id. Returns how many were kept.
 */
export function keepManualFixes(oldItems: Item[], newItems: Item[]): number {
  const oldById = new Map(oldItems.map((i) => [i.id, i]));
  let n = 0;
  for (const it of newItems) {
    const old = oldById.get(it.id);
    if (!old) continue;
    if (!it.level && old.level) { it.level = old.level; estimateRolls(it); it.gs = gearScore(it.substats); n++; }
    if (!it.main.value && old.main.value && old.main.type === it.main.type) { it.main = { ...old.main }; n++; }
  }
  return n;
}

/**
 * One hero per id. The database keys heroes by id, so a payload that repeats an
 * id (a capture that carries the same unit twice, or a hand-edited file) would
 * otherwise fail to save. The copy wearing more gear wins; on a tie the first.
 * Returns the kept list and how many duplicates were dropped.
 */
export function dedupeHeroes<H extends { id: string; equipment: Record<string, unknown> }>(heroes: H[]): { heroes: H[]; dropped: number } {
  const kept = new Map<string, H>();
  let dropped = 0;
  const worn = (h: H) => Object.values(h.equipment ?? {}).filter(Boolean).length;
  for (const h of heroes) {
    const prev = kept.get(h.id);
    if (!prev) { kept.set(h.id, h); continue; }
    dropped++;
    if (worn(h) > worn(prev)) kept.set(h.id, h);
  }
  return { heroes: dropped ? [...kept.values()] : heroes, dropped };
}

/** Same idea for gear: one item per id, the last copy wins (it is the freshest read). */
export function dedupeItems<I extends { id: string }>(items: I[]): { items: I[]; dropped: number } {
  const kept = new Map<string, I>();
  for (const it of items) kept.set(it.id, it);
  const dropped = items.length - kept.size;
  return { items: dropped ? [...kept.values()] : items, dropped };
}
