import { describe, expect, it } from "vitest";
import { counterTeams, type EnemyEstimate } from "../src/engine/counters";
import { buildHeroDb, findHeroData } from "../src/engine/data";
import herodata from "../data/herodata.json";
import tags from "../data/hero-tags.json";
import sample from "../data/sample-fribbels-export.json";
import { importFribbels } from "../src/engine/importer";
import { candidatesFrom } from "../src/engine/teams";

const db = buildHeroDb(herodata as any, tags as any);
const acc = importFribbels(sample as any).account;
const cands = candidatesFrom(acc.heroes, (h) => findHeroData(db, h.dataKey || h.name), acc.items);
const enemy = (name: string): EnemyEstimate => ({ name, hd: findHeroData(db, name), sample: 1, bandSize: 1, stats: { spd: 200, atk: 3000, hp: 15000, def: 1000, cr: 50, cd: 200, eff: 0, res: 0, gs: 300 }, spdRange: [190, 210] } as EnemyEstimate);

describe("Counter Planner element match-ups", () => {
  // Game data spells Earth "wind"; the planner used to look for "earth" and never counted it.
  it("counts Fire heroes' advantage over Earth enemies", () => {
    // Two Fire heroes plus one neutral Light hero make up the only possible 3-hero team.
    const fire = [...cands.filter((c) => c.hd.attribute === "fire").slice(0, 2), cands.find((c) => c.hd.attribute === "light")!];
    expect(fire.filter((c) => c.hd.attribute === "fire")).toHaveLength(2);
    const earthEnemies = [enemy("Iseria"), enemy("Kise")].filter((e) => e.hd?.attribute === "wind");
    expect(earthEnemies.length).toBeGreaterThan(0);
    const r = counterTeams(fire, earthEnemies, "gw", { top: 1, pool: fire.length });
    expect(r.teams[0].elementAdv).toBe(2 * earthEnemies.length);
    expect(r.teams[0].elementDisadv).toBe(0);
  });
});
