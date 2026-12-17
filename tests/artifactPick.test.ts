import { describe, expect, it } from "vitest";
import artifactdata from "../data/artifactdata.json";
import herodata from "../data/herodata.json";
import tags from "../data/hero-tags.json";
import sample from "../data/sample-fribbels-export.json";
import { pickArtifacts, recommendedArtifacts, type OwnedArtifact } from "../src/engine/artifactPick";
import { applyBuildArtifact } from "../src/engine/artifact";
import { optimizeHero } from "../src/engine/optimizer";
import { convertDecoderResponse, mergeScan } from "../src/engine/scan";
import { buildHeroDb, findHeroData } from "../src/engine/data";
import { importFribbels } from "../src/engine/importer";
import { planArtifacts } from "../src/ui/artifactPlan";
import type { Hero } from "../src/engine/types";

const byCode: Record<string, any> = Object.fromEntries(Object.values(artifactdata as Record<string, any>).map((a) => [a.code, a]));
const warrior = { id: "h1", name: "Test Warrior", role: "warrior" } as unknown as Hero;
const heroes = new Map([[warrior.id, warrior]]);
const own = (code: string, id = code, exp = 100000, wearerId: string | null = null): OwnedArtifact => ({ id, code, stars: 5, exp, wearerId });

describe("recommended artifacts", () => {
  it("rank this hero's RTA pairs first, then community builds, top 5, no repeats", () => {
    const rta = [{ code: "c9999+efw22", pct: 10 }, { code: "c9999+efw21", pct: 30 }, { code: "c1111+efw07", pct: 80 }];
    const community = [...Array(6).fill({ artifactCode: "efw21" }), ...Array(5).fill({ artifactCode: "efw16" }), ...Array(4).fill({ artifactCode: "efw18" }),
      ...Array(3).fill({ artifactCode: "efw13" }), ...Array(2).fill({ artifactCode: "efw17" }), { artifactCode: "efw30" }];
    const recs = recommendedArtifacts("c9999", rta, community, byCode);
    expect(recs.map((r) => r.code)).toEqual(["efw21", "efw22", "efw16", "efw18", "efw13"]);
    expect(recs[0]).toMatchObject({ source: "rta", share: 0.75 });
    expect(recs[2].source).toBe("community");
  });
  it("skip codes the game data doesn't know", () => {
    expect(recommendedArtifacts(undefined, [], [{ artifactCode: "nope" }, { artifactCode: "efw21" }], byCode).map((r) => r.code)).toEqual(["efw21"]);
  });
});

describe("picking an owned artifact", () => {
  const recs = recommendedArtifacts(undefined, [], [{ artifactCode: "efw21" }, { artifactCode: "efw21" }, { artifactCode: "efw16" }], byCode);
  it("uses the highest-ranked one owned", () => {
    const p = pickArtifacts(warrior, "warrior", recs, [own("efw16"), own("efw21")], byCode, heroes, () => true, 1);
    expect(p[0].artifact.name).toBe(byCode.efw21.name);
    expect(p[0].note).toMatch(/^Recommended #1/);
  });
  it("gives several in rank order when asked", () => {
    const p = pickArtifacts(warrior, "warrior", recs, [own("efw16"), own("efw21")], byCode, heroes, () => true, 3);
    expect(p.map((x) => x.artifact.name)).toEqual([byCode.efw21.name, byCode.efw16.name]);
  });
  it("falls back to the nearest owned artifact of the right class", () => {
    // Crown is 21 Atk/32 HP; Border Coin has the same profile, Circus Fantasia is HP-heavy, a mage artifact can't be used.
    const mage = Object.values(byCode).find((a: any) => a.role === "mage")!;
    const p = pickArtifacts(warrior, "warrior", recs.slice(0, 1), [own("efw17"), own("efw07"), own(mage.code)], byCode, heroes, () => true, 1);
    expect(p[0].artifact.name).toBe(byCode.efw07.name);
    expect(p[0].note).toMatch(/^Nearest to/);
  });
  it("skips artifacts that aren't available (taken by another hero)", () => {
    const p = pickArtifacts(warrior, "warrior", recs, [own("efw21", "a"), own("efw16", "b")], byCode, heroes, (a) => a.id !== "a", 1);
    expect(p[0].artifact.name).toBe(byCode.efw16.name);
  });
  it("takes a never-enhanced artifact at +0 and an enhanced one at +30 (flagged)", () => {
    expect(pickArtifacts(warrior, "warrior", recs, [own("efw21", "x", 0)], byCode, heroes, () => true)[0].artifact).toMatchObject({ level: 0 });
    expect(pickArtifacts(warrior, "warrior", recs, [own("efw21")], byCode, heroes, () => true)[0].artifact).toMatchObject({ level: 30, levelAssumed: true });
  });
  it("returns nothing when there are no recommendations", () => {
    expect(pickArtifacts(warrior, "warrior", [], [own("efw21")], byCode, heroes, () => true)).toEqual([]);
  });
});

describe("artifact inventory from Live Sync", () => {
  const units = [[{ id: 945280, name: "Arbiter Vildred", g: 6, z: 6 }]];
  const raw = { status: "SUCCESS", units, data: [
    { code: "efa17", g: 5, id: 2112942, e: 180608, p: 945280, op: [] },
    { code: "efw21", g: 5, id: 777, e: 0, op: [] },
  ] };
  it("keeps worn and unworn artifacts, with wearers as local hero ids", () => {
    const first = mergeScan(null, convertDecoderResponse(raw as any), byCode).account;
    expect(first.artifacts).toHaveLength(2);
    const again = mergeScan(first, convertDecoderResponse(raw as any), byCode).account;
    const vildred = again.heroes.find((h) => h.name === "Arbiter Vildred")!;
    expect(again.artifacts!.find((a) => a.code === "efa17")!.wearerId).toBe(vildred.id);
    expect(again.artifacts!.find((a) => a.code === "efw21")!.wearerId).toBeNull();
  });
});

describe("planning across heroes", () => {
  const acc = importFribbels(sample as any).account;
  const db = buildHeroDb(herodata as any, tags as any);
  const hd = (h: Hero) => findHeroData(db, h.dataKey || h.name)!;
  const two = acc.heroes.filter((h) => hd(h)).slice(0, 2).map((h) => ({ hero: h, hd: hd(h) }));
  it("never gives one owned artifact to two heroes", () => {
    const shared = Object.values(byCode).find((a: any) => !a.role && a.rarity === 5)!;
    const recs = new Map(two.map((t) => [t.hero.id, [{ code: shared.code, name: shared.name, share: 1, source: "community" as const }]]));
    const plan = planArtifacts(two, recs, { ...acc, artifacts: [own(shared.code, "only")] }, byCode, 1, true);
    expect(plan.get(two[0].hero.id)?.[0].name).toBe(shared.name);
    expect(plan.get(two[1].hero.id)).toBeUndefined();
  });
  it("uses the top picks (flagged) before any artifact is known", () => {
    const shared = Object.values(byCode).find((a: any) => !a.role && a.rarity === 5)!;
    const recs = new Map([[two[0].hero.id, [{ code: shared.code, name: shared.name, share: 0.4, source: "rta" as const }]]]);
    const plan = planArtifacts(two.slice(0, 1), recs, { ...acc, heroes: acc.heroes.map((h) => ({ ...h, artifact: undefined })), artifacts: [] }, byCode, 3, true);
    expect(plan.get(two[0].hero.id)![0]).toMatchObject({ name: shared.name, level: 30, levelAssumed: true });
    expect(plan.get(two[0].hero.id)![0].note).toMatch(/Live Sync/);
  });
});

describe("optimizing with artifact candidates", () => {
  const acc = importFribbels(sample as any).account;
  const db = buildHeroDb(herodata as any, tags as any);
  const hero = acc.heroes.find((h) => findHeroData(db, h.dataKey || h.name))!;
  const d = findHeroData(db, hero.dataKey || hero.name)!;
  const atkArt = { name: "Atk", level: 30, atk: 273, hp: 416, def: 0 }, hpArt = { name: "Hp", level: 30, atk: 117, hp: 988, def: 0 };
  it("solves each artifact, tags every build, and counts the artifact's stats", () => {
    const req = { heroId: hero.id, weights: { atk: 1 }, allowEquipped: true, limit: 10 } as any;
    const r = optimizeHero({ ...hero, artifact: undefined }, d, acc.items, { ...req, artifactCandidates: [atkArt, hpArt] }, { timeLimitMs: 15000 });
    expect(r.builds.length).toBeGreaterThan(0);
    expect(r.builds[0].artifact!.name).toBe("Atk");
    const none = optimizeHero({ ...hero, artifact: undefined }, d, acc.items, req, { timeLimitMs: 15000 });
    expect(r.builds[0].stats.atk).toBeGreaterThan(none.builds[0].stats.atk);
  });
  it("Save moves an owned artifact to the hero and off its old wearer", () => {
    const a = { heroes: [{ id: "x", name: "X", artifact: { name: "Crown", level: 30, atk: 1, hp: 1, def: 0, ownedId: "7" }, artifactName: "Crown" }, { id: "y", name: "Y" }] as any[], artifacts: [{ id: "7", code: "efw21", wearerId: "x" }] };
    applyBuildArtifact(a, "y", { name: "Crown", level: 30, atk: 1, hp: 1, def: 0, ownedId: "7", note: "Recommended #1" });
    expect(a.heroes[0].artifact).toBeUndefined();
    expect(a.heroes[1]).toMatchObject({ artifactName: "Crown", artifact: { name: "Crown", ownedId: "7" } });
    expect(a.heroes[1].artifact.note).toBeUndefined();
    expect(a.artifacts[0].wearerId).toBe("y");
  });
});
