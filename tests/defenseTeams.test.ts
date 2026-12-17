import { describe, expect, it } from "vitest";
import { dissolveDefenseTeam, lockedHeroIds, removeDefenseHero, setDefenseTeam } from "../src/engine/defenseTeams";
import { buildMeta, suggestPvp } from "../src/engine/meta";
import { buildHeroDb, findHeroData } from "../src/engine/data";
import herodata from "../data/herodata.json";
import tags from "../data/hero-tags.json";
import sample from "../data/sample-fribbels-export.json";
import { importFribbels } from "../src/engine/importer";
import { candidatesFrom } from "../src/engine/teams";

describe("Guild War defense teams", () => {
  it("lock heroes, and free them on removal or dissolve", () => {
    let teams = setDefenseTeam(undefined, ["a", "b", "c"]);
    expect([...lockedHeroIds(teams)]).toEqual(["a", "b", "c"]);
    teams = removeDefenseHero(teams, teams[0].id, "b");
    expect(lockedHeroIds(teams).has("b")).toBe(false);
    teams = dissolveDefenseTeam(teams, teams[0].id);
    expect(lockedHeroIds(teams).size).toBe(0);
  });
  it("never puts a hero on two teams", () => {
    const one = setDefenseTeam(undefined, ["a", "b", "c"]);
    const two = setDefenseTeam(one, ["c", "d", "e"]);
    expect(two[1].heroIds).toEqual(["d", "e"]);
    expect(setDefenseTeam(two, ["a", "d"])).toBe(two);
  });
  it("dissolves a team when its last hero is removed", () => {
    const t = setDefenseTeam(undefined, ["a"]);
    expect(removeDefenseHero(t, t[0].id, "a")).toEqual([]);
  });

  it("keep set heroes out of the next suggestions", () => {
    const db = buildHeroDb(herodata as any, tags as any);
    const acc = importFribbels(sample as any).account;
    const cands = candidatesFrom(acc.heroes, (h) => findHeroData(db, h.dataKey || h.name), acc.items);
    const meta = buildMeta(null, "rta", null, db);
    const first = suggestPvp(cands, meta, "gw_def", { top: 3 }).teams[0];
    const teams = setDefenseTeam(undefined, first.heroIds);
    const next = suggestPvp(cands, meta, "gw_def", { top: 6, exclude: [...lockedHeroIds(teams)] }).teams;
    expect(next.length).toBeGreaterThan(0);
    for (const t of next) for (const id of first.heroIds) expect(t.heroIds).not.toContain(id);
  });
  it("suggest nothing, rather than reuse heroes, when everyone is on defense", () => {
    const db = buildHeroDb(herodata as any, tags as any);
    const acc = importFribbels(sample as any).account;
    const cands = candidatesFrom(acc.heroes, (h) => findHeroData(db, h.dataKey || h.name), acc.items);
    const meta = buildMeta(null, "rta", null, db);
    expect(suggestPvp(cands, meta, "gw_def", { exclude: cands.map((c) => c.hero.id) }).teams).toEqual([]);
  });
});
