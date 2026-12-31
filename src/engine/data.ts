import type { HeroData, Stats } from "./types";
import type { ImprintData } from "./imprint";
import { catalogTags, type Kit } from "./skills";

export type HeroDb = Map<string, HeroData>;

interface RawHero {
  name: string; code: string; rarity: number; attribute: string; role: string;
  calculatedStatus?: { lv60SixStarFullyAwakened?: Record<string, number>; lv50FiveStarFullyAwakened?: Record<string, number> };
  self_devotion?: { type: string; grades: Record<string, number> };
  ex_equip?: { stat: { type: string; value: number } }[];
  skills?: Record<string, Record<string, unknown>>;
}

export function toStats(raw: Record<string, number> | undefined): Stats {
  const r = raw ?? {};
  return {
    atk: r.atk ?? 0, hp: r.hp ?? 0, def: r.def ?? 0, spd: r.spd ?? 0,
    cr: Math.round((r.chc ?? 0.15) * 100), cd: Math.round((r.chd ?? 1.5) * 100),
    eff: Math.round((r.eff ?? 0) * 100), res: Math.round((r.efr ?? 0) * 100), dac: Math.round((r.dac ?? 0) * 100),
  };
}

export function buildHeroDb(herodata: Record<string, RawHero>, tags: Record<string, string[]> = {}, imprints: Record<string, ImprintData> = {}, kits: Record<string, Kit> = {}): HeroDb {
  const db: HeroDb = new Map();
  for (const [key, h] of Object.entries(herodata)) {
    if (!h || !h.calculatedStatus) continue;
    db.set(key, {
      name: h.name ?? key,
      code: h.code,
      rarity: h.rarity,
      attribute: h.attribute,
      role: h.role,
      base: toStats(h.calculatedStatus.lv60SixStarFullyAwakened ?? h.calculatedStatus.lv50FiveStarFullyAwakened),
      imprint: h.self_devotion,
      imprints: imprints[key],
      exEquip: (h.ex_equip ?? []).map((e) => ({ type: e.stat.type, value: e.stat.value })),
      skills: (h.skills ?? {}) as HeroData["skills"],
      tags: tags[key] ?? [],
      kit: kits[key],
    });
    const hd = db.get(key)!;
    // The text-scraped "aoe" tag also fired on skills that only mention all enemies
    // (buffs, passives). Damage that hits all enemies is what the counter rules mean.
    if (hd.kit || Object.keys(hd.skills).length) {
      const merged = new Set([...hd.tags.filter((t) => t !== "aoe"), ...catalogTags(hd)]);
      hd.tags = [...merged];
    }
  }
  return db;
}

/** Case/punctuation-insensitive hero lookup (exports occasionally differ in apostrophes). */
export function findHeroData(db: HeroDb, name: string): HeroData | undefined {
  const direct = db.get(name);
  if (direct) return direct;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const n = norm(name);
  for (const [k, v] of db) if (norm(k) === n) return v;
  return undefined;
}

/** Of several downloaded hero data sets, the one that knows the most heroes (at least 300, to reject a broken download). */
export function pickGameData<T extends { herodata: Record<string, unknown> | null }>(results: T[]): (T & { herodata: Record<string, unknown> }) | null {
  const valid = results.filter((r): r is T & { herodata: Record<string, unknown> } => !!r.herodata && Object.keys(r.herodata).length >= 300);
  return valid.sort((a, b) => Object.keys(b.herodata).length - Object.keys(a.herodata).length)[0] ?? null;
}

/**
 * Combines a downloaded data file with the bundled one. The set that knows more
 * entries is the base (the download on a tie), and entries only the other one
 * has are added, so an older download never hides heroes a newer app bundles.
 */
export function mergeGameData<T>(downloaded: Record<string, T> | null, bundled: Record<string, T>): Record<string, T> {
  if (!downloaded) return bundled;
  const [base, extra] = Object.keys(downloaded).length >= Object.keys(bundled).length ? [downloaded, bundled] : [bundled, downloaded];
  const out = { ...base };
  for (const [k, v] of Object.entries(extra)) if (!(k in out)) out[k] = v;
  return out;
}
