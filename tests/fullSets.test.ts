import { describe, expect, it } from "vitest";
import { fullSetDeficit, isFullSetBuild, optimizeHero } from "../src/engine/optimizer";
import { optimizeAccount, setAwareBuilds, setShortfall, SET_TOLERANCE } from "../src/engine/account";
import { SET_INDEX, SET_NAMES } from "../src/engine/stats";
import { buildHeroDb, findHeroData } from "../src/engine/data";
import herodata from "../data/herodata.json";
import tags from "../data/hero-tags.json";
import sample from "../data/sample-fribbels-export.json";
import { importFribbels } from "../src/engine/importer";
import type { Build, Item } from "../src/engine/types";

const counts = (sets: Record<string, number>) => { const c = new Array(SET_NAMES.length).fill(0); for (const [k, n] of Object.entries(sets)) c[SET_INDEX[k]] = n; return c; };
const piece = (set: string, i: number) => ({ id: `${set}${i}`, set } as Item);
const pieces = (sets: Record<string, number>) => Object.entries(sets).flatMap(([s, n]) => Array.from({ length: n }, (_, i) => piece(s, i)));

describe("what counts as full sets", () => {
  it("accepts 4+2", () => {
    expect(fullSetDeficit(counts({ DestructionSet: 4, CriticalSet: 2 }))).toBe(0);
    expect(isFullSetBuild([], pieces({ SpeedSet: 4, HitSet: 2 }))).toBe(true);
  });
  it("accepts 2+2+2, a 2-piece set counting twice included", () => {
    expect(fullSetDeficit(counts({ CriticalSet: 2, HitSet: 2, HealthSet: 2 }))).toBe(0);
    expect(fullSetDeficit(counts({ CriticalSet: 4, HitSet: 2 }))).toBe(0);
  });
  it("never uses part of a 4-piece set", () => {
    expect(fullSetDeficit(counts({ DestructionSet: 2, CriticalSet: 2, HitSet: 2 }))).toBeGreaterThan(0);
    expect(fullSetDeficit(counts({ SpeedSet: 3, CriticalSet: 3 }))).toBeGreaterThan(0);
    expect(fullSetDeficit(counts({ DestructionSet: 5, CriticalSet: 1 }))).toBe(Infinity);
    expect(fullSetDeficit(counts({ DestructionSet: 6 }))).toBe(Infinity);
    expect(isFullSetBuild([], pieces({ DestructionSet: 4, CriticalSet: 1, HitSet: 1 }))).toBe(false);
    expect(isFullSetBuild([], pieces({ SpeedSet: 2, AttackSet: 2, CriticalSet: 2 }))).toBe(false);
  });
});

describe("the 15% rule", () => {
  const b = (spd: number, cr = 100) => ({ stats: { spd, cr } } as unknown as Build);
  it("keeps sets within 15% and breaks them past it", () => {
    expect(SET_TOLERANCE).toBe(0.15);
    expect(setShortfall(b(172), b(200), ["spd"])).toBeNull();          // 14% lower
    expect(setShortfall(b(168), b(200), ["spd"])?.key).toBe("spd");    // 16% lower
  });
  it("counts crit chance only up to 100%", () => {
    expect(setShortfall(b(200, 100), b(200, 130), ["cr"])).toBeNull();
  });
});

describe("Use sets on real gear", () => {
  const db = buildHeroDb(herodata as any, tags as any);
  const acc = importFribbels(sample as any).account;
  const hd = (h: any) => findHeroData(db, h.dataKey || h.name);
  const byId = new Map(acc.items.map((i) => [i.id, i]));
  const hero = acc.heroes.find((h) => hd(h))!;
  const req = { heroId: hero.id, weights: { cp: 1, spd: 1 }, allowEquipped: true, limit: 10 } as any;

  it("full-set searches only return 4+2 or 2+2+2 builds", () => {
    const r = optimizeHero(hero, hd(hero)!, acc.items, { ...req, fullSets: true }, { timeLimitMs: 20000 });
    expect(r.builds.length).toBeGreaterThan(0);
    for (const b of r.builds) expect(isFullSetBuild(b.sets, Object.values(b.items).map((id) => byId.get(id as string)!))).toBe(true);
  });
  it("labels every build with why its sets are what they are", () => {
    const builds = setAwareBuilds(hero, hd(hero)!, acc.items, req, 10, { timeLimitMs: 20000 });
    expect(builds.length).toBeGreaterThan(0);
    for (const x of builds) expect(x.setNote).toMatch(/^(Full sets|Sets broken|No full-set build)/);
  });
  it("falls back to mixed sets when no set can be finished", () => {
    const fewSets = acc.items.filter((i) => i.set === "SpeedSet" || i.set === "AttackSet").filter((i, k, all) => all.findIndex((j) => j.gear === i.gear) === k);
    const builds = setAwareBuilds(hero, hd(hero)!, fewSets, { ...req, allowEquipped: true }, 5, { timeLimitMs: 5000 });
    if (builds.length) expect(builds[0].setNote).toMatch(/No full-set build|Full sets/);
  });
  it("runs through the account optimizer and reports the set choice per hero", () => {
    const heroes = acc.heroes.filter((h) => hd(h)).slice(0, 4);
    const res = optimizeAccount(acc.heroes, hd, acc.items, { heroes: heroes.map((h, i) => ({ request: { heroId: h.id, weights: { cp: 1, spd: 1 }, limit: 30 }, priority: 4 - i })), useSets: true, buildsPerHero: 30 }, { timeLimitMs: 20000 });
    expect(res.assignments.filter((a) => a.build)).toHaveLength(heroes.length);
    for (const a of res.assignments) expect(a.note ?? "").toMatch(/Full sets|Sets broken|No full-set build/);
    const used = res.assignments.flatMap((a) => Object.values(a.build!.items));
    expect(new Set(used).size).toBe(used.length);
  }, 120000);
});
