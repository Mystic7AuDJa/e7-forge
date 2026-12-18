import { describe, expect, it } from "vitest";
import herodata from "../data/herodata.json";
import tags from "../data/hero-tags.json";
import sample from "../data/sample-fribbels-export.json";
import { buildHeroDb, findHeroData } from "../src/engine/data";
import { importFribbels } from "../src/engine/importer";
import { optimizeAccount } from "../src/engine/account";

describe("Account-Wide Optimizer bounds (Min Atk/HP/Def/ER/CD, Max CR/Eff)", () => {
  const acc = importFribbels(sample as any).account;
  const db = buildHeroDb(herodata as any, tags as any);
  const hd = (h: any) => findHeroData(db, h.dataKey || h.name);
  const hero = acc.heroes.find((h) => hd(h))!;
  it("every bound is respected by the assigned build", () => {
    const bounds = { min: { atk: 1000, hp: 9000, def: 700, res: 30, cd: 150 }, max: { cr: 70, eff: 40 } };
    const r = optimizeAccount(acc.heroes, hd, acc.items, { heroes: [{ request: { heroId: hero.id, weights: { cp: 1 }, allowEquipped: true, limit: 20, ...bounds } }], buildsPerHero: 20 }, { timeLimitMs: 15000 });
    const s = r.assignments[0].build!.stats;
    expect(s.hp).toBeGreaterThanOrEqual(9000);
    expect(s.def).toBeGreaterThanOrEqual(700);
    expect(s.res).toBeGreaterThanOrEqual(30);
    expect(s.cd).toBeGreaterThanOrEqual(150);
    expect(s.cr).toBeLessThanOrEqual(70);
    expect(s.atk).toBeGreaterThanOrEqual(1000);
    expect(s.eff).toBeLessThanOrEqual(40);
  });
});
