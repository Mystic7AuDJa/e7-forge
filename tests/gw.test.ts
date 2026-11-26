import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildHeroDb, findHeroData } from "../src/engine/data";
import { importFribbels } from "../src/engine/importer";
import { candidatesFrom } from "../src/engine/teams";
import { counterTeams, estimateEnemy } from "../src/engine/counters";

const herodata = JSON.parse(readFileSync("data/herodata.json", "utf8"));
const tags = JSON.parse(readFileSync("data/hero-tags.json", "utf8"));
const db = buildHeroDb(herodata, tags);
const { account } = importFribbels(JSON.parse(readFileSync("data/sample-fribbels-export.json", "utf8")));
const hd = (name: string) => findHeroData(db, name)!;
const cands = candidatesFrom(account.heroes, (h) => findHeroData(db, h.name), account.items);

describe("guild war counters", () => {
  it("counts Fire heroes as advantaged against Earth defenders", () => {
    const fire = cands.find((c) => c.hd.attribute === "fire")!;
    const earth = Object.values(herodata as Record<string, any>).filter((h) => h.attribute === "wind").slice(0, 3).map((h) => h.name as string);
    const enemies = earth.map((n) => estimateEnemy(n, hd(n), [], { from: 10, to: 30, label: "" }));
    const { teams } = counterTeams(cands, enemies, "gw", { top: 1, mustInclude: [fire.hero.id] });
    expect(teams[0].elementAdv).toBeGreaterThanOrEqual(3);
  });
});

import { teamRequests, teamSpeedRules, planTeam } from "../src/engine/teams";
import { DEFAULT_PVE_SPEED_GAP } from "../src/engine/speedtune";

describe("PvP gear plans", () => {
  // 1000 builds; the best 1% by gear score all run 260 speed and 320 crit damage.
  const community = Array.from({ length: 1000 }, (_, i) => ({
    gs: i < 10 ? 400 : 200 + (i % 50), spd: i < 10 ? 260 : 180, atk: 3500, hp: 15000, def: 900,
    chc: 100, chd: i < 10 ? 320 : 220, eff: 0, efr: 0, sets: { set_cri_dmg: "4", set_speed: "2" },
  })) as any;

  it("aim each hero at the community top 1% stat line", () => {
    const team = cands.slice(0, 3);
    const reqs = teamRequests(team, true, {}, Object.fromEntries(team.map((m) => [m.hero.id, community])));
    for (const r of reqs) {
      expect(r.request.targets?.stats.spd).toBe(260);
      expect(r.request.targets?.stats.cd).toBe(320);
    }
  });

  it("never carry the PvE turn-order gap", () => {
    const team = cands.slice(0, 3);
    for (const rule of teamSpeedRules(team)) expect(rule.margin).toBe(0);
    expect(DEFAULT_PVE_SPEED_GAP).toBeGreaterThan(0);
    const plan = planTeam(team, account.items, (h) => findHeroData(db, h.name), { timeLimitMs: 1500 }, true, {}, Object.fromEntries(team.map((m) => [m.hero.id, community])));
    expect(plan.account.assignments).toHaveLength(3);
  }, 30000);
});
