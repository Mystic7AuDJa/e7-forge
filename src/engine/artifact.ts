// Artifact Attack / Health / Defense by enhancement level. artifactdata.json
// holds the +0 values; each stat grows linearly to 13x at +30 (the same rule
// Fribbels uses, which matches the game once tenths are kept).
import type { Hero } from "./types";

export interface ArtifactBase { code: string; name: string; rarity: number; role: string; stats: { attack: number; health: number; defense: number } }
export interface HeroArtifact {
  name: string; level: number; atk: number; hp: number; def: number;
  /** "sync" when Live Sync put it on the hero; absent when chosen by hand or imported from a file. */
  source?: "sync";
  /** The level wasn't known (Live Sync sends artifact experience, not level) and +30 was assumed. */
  levelAssumed?: boolean;
  /** The owned artifact's in-game id, when known (Live Sync or a recommendation). */
  ownedId?: string;
}

export const ARTIFACT_MAX_LEVEL = 30;
/** Levels offered in the picker: every limit break (+3). */
export const ARTIFACT_LEVELS = Array.from({ length: ARTIFACT_MAX_LEVEL / 3 + 1 }, (_, i) => i * 3);

const tenths = (x: number) => Math.round(x * 10) / 10;

export function artifactStats(a: ArtifactBase, level: number): HeroArtifact {
  const lv = Math.max(0, Math.min(ARTIFACT_MAX_LEVEL, Math.round(level)));
  const at = (base: number) => tenths(base + base * 12 * (lv / ARTIFACT_MAX_LEVEL));
  return { name: a.name, level: lv, atk: at(a.stats.attack), hp: at(a.stats.health), def: at(a.stats.defense) };
}

/** Flat stats the hero's artifact adds (0 when none is set). */
export function artifactBonus(hero: Pick<Hero, "artifact">) {
  return { atk: hero.artifact?.atk ?? 0, hp: hero.artifact?.hp ?? 0, def: hero.artifact?.def ?? 0 };
}

/** An artifact Live Sync saw on a hero: its code, stars and enhancement experience. */
export interface ScannedArtifact { code: string; stars?: number; exp?: number }

/**
 * Puts the artifact each hero wears in game on that hero. The level is kept when
 * the hero already has the same artifact (so a level set by hand stays). A new
 * artifact with no experience is +0; otherwise +30 is assumed and flagged, since
 * the sync carries experience, not level. A hand-picked artifact is only
 * replaced when the game shows a different one. Returns how many heroes changed.
 */
export function applyScannedArtifacts(heroes: Hero[], worn: Map<string, ScannedArtifact | null>, byCode: Record<string, ArtifactBase>): number {
  let changed = 0;
  for (const h of heroes) {
    if (!worn.has(h.name)) continue;
    const a = worn.get(h.name);
    if (!a) {
      // Wearing nothing in game: drop only an artifact Live Sync had put there.
      if (h.artifact?.source === "sync") { delete h.artifact; delete h.artifactName; changed++; }
      continue;
    }
    const base = byCode[a.code];
    if (!base) continue;
    if (h.artifact?.name === base.name) continue;
    const known = !a.exp;
    const next: HeroArtifact = { ...artifactStats(base, known ? 0 : ARTIFACT_MAX_LEVEL), source: "sync", ...(known ? {} : { levelAssumed: true }) };
    h.artifact = next;
    h.artifactName = base.name;
    changed++;
  }
  return changed;
}

/**
 * Put a planned build's artifact on its hero (E7 Forge's plan only). An owned
 * artifact moves: the hero that had it loses it, and the inventory's wearer follows.
 */
export function applyBuildArtifact(account: { heroes: Hero[]; artifacts?: { id: string; wearerId: string | null }[] }, heroId: string, art: HeroArtifact & { note?: string }) {
  const hero = account.heroes.find((h) => h.id === heroId);
  if (!hero) return;
  const { note: _note, ...keep } = art;
  if (art.ownedId) {
    for (const h of account.heroes) if (h !== hero && h.artifact?.ownedId === art.ownedId) { delete h.artifact; delete h.artifactName; }
    const inv = account.artifacts ?? [];
    for (const a of inv) if (a.wearerId === heroId && a.id !== art.ownedId) a.wearerId = null;
    const mine = inv.find((a) => a.id === art.ownedId);
    if (mine) {
      const prev = mine.wearerId && mine.wearerId !== heroId ? account.heroes.find((h) => h.id === mine.wearerId) : undefined;
      if (prev?.artifact?.name === art.name) { delete prev.artifact; delete prev.artifactName; }
      mine.wearerId = heroId;
    }
  }
  hero.artifact = { ...keep, source: undefined };
  delete hero.artifact.source;
  hero.artifactName = art.name;
}
