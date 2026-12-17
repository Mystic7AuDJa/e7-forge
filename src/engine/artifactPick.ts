// Recommended artifacts for a build: the top 5 from Champion+ RTA hero/artifact
// pairs and the community's top builds, narrowed to artifacts the player owns.
// When none of the five is owned, the closest owned artifact is used instead.
// Only an artifact's Attack/Health/Defense is modelled, not its effect; the
// effect is why players pick it, which the ranking already reflects.
import { ARTIFACT_MAX_LEVEL, artifactStats, type ArtifactBase, type HeroArtifact } from "./artifact";
import type { Hero } from "./types";

export interface OwnedArtifact { id: string; code: string; stars?: number; exp?: number; wearerId: string | null }
export interface ArtifactRec { code: string; name: string; share: number; source: "rta" | "community" }
export interface ArtifactChoice { artifact: HeroArtifact; note: string }

export const RECOMMENDED_ARTIFACTS = 5;

/** RTA pairs ("c2019+efw03") for this hero first, then the community's most used; deduplicated, top 5. */
export function recommendedArtifacts(heroCode: string | undefined, rtaPairs: { code: string; pct: number }[] | undefined,
  communityBuilds: { artifactCode?: string }[] | undefined, byCode: Record<string, ArtifactBase>): ArtifactRec[] {
  const out: ArtifactRec[] = [];
  const add = (code: string, share: number, source: ArtifactRec["source"]) => {
    if (!byCode[code] || out.some((r) => r.code === code)) return;
    out.push({ code, name: byCode[code].name, share, source });
  };
  if (heroCode) {
    const mine = (rtaPairs ?? []).filter((p) => p.code.split("+")[0] === heroCode).sort((a, b) => b.pct - a.pct);
    const total = mine.reduce((a, p) => a + p.pct, 0) || 1;
    for (const p of mine) add(p.code.split("+")[1], p.pct / total, "rta");
  }
  const counts = new Map<string, number>();
  for (const b of communityBuilds ?? []) if (b.artifactCode) counts.set(b.artifactCode, (counts.get(b.artifactCode) ?? 0) + 1);
  const n = communityBuilds?.length || 1;
  for (const [code, c] of [...counts.entries()].sort((a, b) => b[1] - a[1])) add(code, c / n, "community");
  return out.slice(0, RECOMMENDED_ARTIFACTS);
}

/** The level an owned artifact is taken at: the level set on its wearer, +0 when never enhanced, else +30 (assumed). */
function ownedLevel(a: OwnedArtifact, base: ArtifactBase, heroById: Map<string, Hero>): { level: number; assumed: boolean } {
  const wearer = a.wearerId ? heroById.get(a.wearerId) : undefined;
  if (wearer?.artifact?.name === base.name) return { level: wearer.artifact.level, assumed: !!wearer.artifact.levelAssumed };
  if (!a.exp) return { level: 0, assumed: false };
  return { level: ARTIFACT_MAX_LEVEL, assumed: true };
}

/** Same class (or any class) and a similar Attack/Health balance; more stars win ties. */
function nearness(a: ArtifactBase, target: ArtifactBase) {
  const v = (x: ArtifactBase) => [x.stats.attack / 21, x.stats.health / 76, x.stats.defense / 10];
  const p = v(a), q = v(target);
  const dot = p.reduce((s, x, i) => s + x * q[i], 0), len = (w: number[]) => Math.hypot(...w) || 1;
  return dot / (len(p) * len(q)) + a.rarity * 0.01;
}

/**
 * Up to `count` artifact choices for a hero: recommended ones the player owns,
 * in rank order, else the owned artifacts nearest the top recommendation.
 * `available` says whether an owned artifact may be used (not taken by another
 * hero, not worn by a hero outside the selection unless that's allowed).
 */
export function pickArtifacts(hero: Hero, role: string | undefined, recs: ArtifactRec[], owned: OwnedArtifact[], byCode: Record<string, ArtifactBase>,
  heroById: Map<string, Hero>, available: (a: OwnedArtifact) => boolean, count = 1): (ArtifactChoice & { ownedId: string })[] {
  if (!recs.length) return [];
  const usable = owned.filter((a) => byCode[a.code] && available(a) && (!byCode[a.code].role || byCode[a.code].role === role || a.wearerId === hero.id));
  const best = (list: OwnedArtifact[]) => {
    // Several copies: prefer the one this hero wears, then the highest level.
    const scored = list.map((a) => ({ a, ...ownedLevel(a, byCode[a.code], heroById) }));
    return scored.sort((x, y) => Number(y.a.wearerId === hero.id) - Number(x.a.wearerId === hero.id) || y.level - x.level)[0];
  };
  const make = (a: OwnedArtifact, level: number, assumed: boolean, note: string) =>
    ({ ownedId: a.id, artifact: { ...artifactStats(byCode[a.code], level), ...(assumed ? { levelAssumed: true } : {}), ownedId: a.id }, note });
  const out: (ArtifactChoice & { ownedId: string })[] = [];
  recs.forEach((r, i) => {
    if (out.length >= count) return;
    const copy = best(usable.filter((a) => a.code === r.code));
    if (copy) out.push(make(copy.a, copy.level, copy.assumed, `Recommended #${i + 1}: ${r.source === "rta" ? "Champion+ RTA pick" : "community top builds"}, ${Math.round(r.share * 100)}%.`));
  });
  if (out.length) return out;
  const target = byCode[recs[0].code];
  const near = usable.filter((a) => !out.some((o) => o.ownedId === a.id)).sort((x, y) => nearness(byCode[y.code], target) - nearness(byCode[x.code], target) || (y.exp ?? 0) - (x.exp ?? 0));
  for (const a of near.slice(0, count)) { const l = ownedLevel(a, byCode[a.code], heroById); out.push(make(a, l.level, l.assumed, `Nearest to ${target.name}, which you don't own.`)); }
  return out;
}
