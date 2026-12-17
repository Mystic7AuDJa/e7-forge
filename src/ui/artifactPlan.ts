// Gathers what the artifact recommendations need (community builds, the weekly
// RTA snapshot, the owned artifacts) and turns it into artifactCandidates.
import { pickArtifacts, recommendedArtifacts, type ArtifactRec, type OwnedArtifact } from "../engine/artifactPick";
import { ARTIFACT_MAX_LEVEL, artifactStats, type ArtifactBase, type HeroArtifact } from "../engine/artifact";
import type { Account, Hero, HeroData } from "../engine/types";
import type { ForgeApi, MetaBundle } from "./api";

export type Candidate = HeroArtifact & { note?: string };

export function artifactsByCode(gameArtifacts: Record<string, any> | undefined): Record<string, ArtifactBase> {
  return Object.fromEntries(Object.values(gameArtifacts ?? {}).map((x: any) => [x.code, x]));
}

/**
 * Owned artifacts: the Live Sync inventory, or, before a sync has stored one,
 * the artifacts set on heroes (all the app knows the player has).
 */
export function ownedArtifacts(account: Account, byCode: Record<string, ArtifactBase>): { list: OwnedArtifact[]; fromSync: boolean } {
  if (account.artifacts?.length) return { list: account.artifacts, fromSync: true };
  const byName = new Map(Object.values(byCode).map((a) => [a.name, a.code]));
  const list = account.heroes.filter((h) => h.artifact && byName.has(h.artifact.name))
    .map((h) => ({ id: h.artifact!.ownedId ?? "hero:" + h.id, code: byName.get(h.artifact!.name)!, wearerId: h.id }));
  return { list, fromSync: false };
}

/** Top 5 recommendations per hero, from the RTA snapshot and the hero's community builds (fetched, cached by the app). */
export async function loadRecs(api: ForgeApi, heroes: { hero: Hero; hd: HeroData }[], meta: MetaBundle | null, byCode: Record<string, ArtifactBase>): Promise<Map<string, ArtifactRec[]>> {
  const out = new Map<string, ArtifactRec[]>();
  for (const { hero, hd } of heroes) {
    let builds: any[] = [];
    try { builds = (await api.community({ hero: hero.dataKey || hero.name })).builds ?? []; } catch { /* offline: RTA pairs only */ }
    out.set(hero.id, recommendedArtifacts((hd as any).code, meta?.week?.heroArtifacts, builds, byCode));
  }
  return out;
}

/**
 * Candidates per hero. Heroes are handled in the given order (priority first),
 * and an owned artifact given to one hero isn't offered to the next.
 */
export function planArtifacts(order: { hero: Hero; hd: HeroData }[], recs: Map<string, ArtifactRec[]>, account: Account,
  byCode: Record<string, ArtifactBase>, perHero: number, allowOthers: boolean): Map<string, Candidate[]> {
  const { list, fromSync } = ownedArtifacts(account, byCode);
  const heroById = new Map(account.heroes.map((h) => [h.id, h]));
  const chosen = new Set(order.map((o) => o.hero.id));
  const taken = new Set<string>();
  const out = new Map<string, Candidate[]>();
  for (const { hero, hd } of order) {
    const r = recs.get(hero.id) ?? [];
    if (!r.length) continue;
    if (!list.length) {
      // Nothing known about the player's artifacts yet: use the top picks at +30 and say so.
      out.set(hero.id, r.slice(0, perHero).map((x, i) => {
        const b = byCode[x.code];
        return { ...artifactStats(b, ARTIFACT_MAX_LEVEL), levelAssumed: true,
          note: `Recommended #${i + 1} (${Math.round(x.share * 100)}%). Your artifacts aren't known yet; run Live Sync to use only ones you own.` };
      }));
      continue;
    }
    const avail = (a: OwnedArtifact) => !taken.has(a.id) && (!a.wearerId || a.wearerId === hero.id || chosen.has(a.wearerId) ? true : allowOthers);
    const picks = pickArtifacts(hero, hd.role, r, list, byCode, heroById, avail, perHero);
    for (const p of picks) taken.add(p.ownedId);
    if (picks.length) out.set(hero.id, picks.map((p) => ({ ...p.artifact, note: p.note + (fromSync ? "" : " Only artifacts set on heroes are known; Live Sync reads all of them.") })));
  }
  return out;
}

