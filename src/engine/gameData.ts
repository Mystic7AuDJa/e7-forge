// Picking and checking game-data updates (herodata.json / artifactdata.json).
// Used by "Update hero data" in the app and by scripts/refresh-game-data.mts.
//
// The RexQian fork tags every data refresh (v1.12.10-offline, ...) but doesn't
// always mark it as GitHub's "Latest" release: in Nov 2026 "Latest" was still
// v1.12.5 from August, five heroes behind the bundled data. So the newest tag
// is chosen by its version number, never by the release flag.

export const DATA_REPO = "RexQian/Fribbels-Epic-7-Optimizer";
export const dataFileUrl = (tag: string, file: string) => `https://raw.githubusercontent.com/${DATA_REPO}/${tag}/data/cache/${file}`;
export const S3_DATA_URL = "https://e7-optimizer-game-data.s3-accelerate.amazonaws.com/";

/** "v1.12.10-offline" -> [1, 12, 10]. Pre-release suffixes other than -offline are skipped. */
export function tagVersion(tag: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-offline)?$/.exec(tag.trim());
  return m ? [+m[1], +m[2], +m[3]] : null;
}

export function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Version tags, newest first. */
export function newestTags(tags: string[], limit = 3): string[] {
  return tags
    .map((name) => ({ name, v: tagVersion(name) }))
    .filter((t): t is { name: string; v: number[] } => !!t.v)
    .sort((a, b) => compareVersions(b.v, a.v))
    .slice(0, limit)
    .map((t) => t.name);
}

/** Rough shape check, so an error page or a renamed file never replaces good data. */
export function looksLikeHerodata(data: unknown): data is Record<string, any> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const heroes = Object.values(data as Record<string, any>);
  if (heroes.length < 300) return false;
  const usable = heroes.filter((h) => h && typeof h === "object" && h.code && h.calculatedStatus).length;
  return usable / heroes.length > 0.9;
}

export type DataCheck =
  | { ok: true; added: string[]; removed: string[]; changed: number }
  | { ok: false; same?: boolean; message: string; missing: string[] };

/**
 * Whether `next` should replace `current`. Refuses anything with fewer heroes
 * (an older release would quietly drop new ones) and data identical to what's loaded.
 */
export function checkUpdate(current: Record<string, unknown>, next: Record<string, unknown>, label = "The update"): DataCheck {
  const missing = Object.keys(current).filter((k) => !(k in next));
  const added = Object.keys(next).filter((k) => !(k in current));
  const have = Object.keys(current).length, got = Object.keys(next).length;
  if (got < have) {
    const names = missing.slice(0, 5).join(", ") + (missing.length > 5 ? ` and ${missing.length - 5} more` : "");
    return {
      ok: false, missing,
      message: `${label} has ${got} heroes, fewer than the ${have} you have now${names ? ` (it's missing ${names})` : ""}. It looks older than your data, so nothing was changed.`,
    };
  }
  const changed = Object.keys(next).filter((k) => k in current && JSON.stringify(current[k]) !== JSON.stringify(next[k])).length;
  if (!added.length && !missing.length && !changed) return { ok: false, same: true, missing: [], message: `Already up to date (${have} heroes).` };
  return { ok: true, added, removed: missing, changed };
}

/**
 * Keeps the herodata fields E7 Forge reads (stats, skills, imprint, EE, icon)
 * and drops the rest (internal ids, zodiac, large portrait links). Applied to
 * the bundled file and to every update, so both have the same shape.
 */
export function slimHerodata(raw: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const name of Object.keys(raw).sort((a, b) => a.localeCompare(b))) {
    const h = raw[name];
    if (!h || typeof h !== "object") continue;
    const cs = h.calculatedStatus ?? {};
    out[name] = {
      name: h.name ?? name, code: h.code, rarity: h.rarity, attribute: h.attribute, role: h.role,
      calculatedStatus: { lv50FiveStarFullyAwakened: cs.lv50FiveStarFullyAwakened, lv60SixStarFullyAwakened: cs.lv60SixStarFullyAwakened },
      ...(h.self_devotion ? { self_devotion: h.self_devotion } : {}),
      ...(h.ex_equip?.length ? { ex_equip: h.ex_equip } : {}),
      skills: h.skills ?? {},
      ...(h.assets?.icon ? { assets: { icon: h.assets.icon } } : {}),
    };
  }
  return out;
}

/** Artifacts keep name, class and the stat curve E7 Forge adds to heroes. */
export function slimArtifacts(raw: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const name of Object.keys(raw).sort((a, b) => a.localeCompare(b))) {
    const a = raw[name];
    if (!a?.stats) continue;
    out[name] = { code: a.code, name: a.name ?? name, rarity: a.rarity, role: a.role, stats: { attack: a.stats.attack, health: a.stats.health, defense: a.stats.defense } };
  }
  return out;
}
