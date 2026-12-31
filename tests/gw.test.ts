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

import { artifactTraits, effectsOf, killCheck, landChance, speedRace } from "../src/engine/counters";

describe("counter planner, catalogue-aware", () => {
  const kits = JSON.parse(readFileSync("data/skill-catalog.json", "utf8")).heroes;
  const kdb = buildHeroDb(herodata, tags, undefined, kits);
  const khd = (n: string) => findHeroData(kdb, n)!;
  const band = { from: 1, to: 10, label: "" };

  it("floors resistance at 15% and lets resist-ignoring skills through", () => {
    expect(landChance(1, 200, 0)).toBeCloseTo(0.85);
    expect(landChance(1, 0, 100)).toBe(0);
    expect(landChance(0.5, 100, 150)).toBeCloseTo(0.25);
    expect(landChance(0.7, 0, 300, true)).toBe(0.7);
  });

  it("reads artifact threats from effect text", () => {
    const traits = artifactTraits({ A: { code: "x1" }, B: { code: "x2" } }, {
      A: { effect: "When the caster is attacked, has a 30% chance to counterattack." },
      B: { effect: "Increases Effectiveness. 20% chance to stun after using a basic skill. This effect is not activated by a counterattack." },
    });
    expect(traits.x1).toContain("counter");
    expect(traits.x2).toEqual(["stun"]);
  });

  it("adds set and artifact threats worn by enough of the band", () => {
    const builds = Array.from({ length: 20 }, (_, i) => ({ gs: 300 - i, spd: 200, atk: 3000, hp: 20000, def: 1200, chc: 50, chd: 150, eff: 0, efr: 100,
      sets: i < 12 ? { set_counter: "4", set_max_hp: "2" } : { set_max_hp: "4", set_speed: "2" }, artifactCode: "x1" })) as any;
    const e = estimateEnemy("Krau", khd("Krau"), builds, { from: 0, to: 100, label: "" }, { x1: ["immunity"] });
    expect(e.gearTags.map((g) => g.tag)).toEqual(expect.arrayContaining(["counter", "immunity"]));
  });

  it("times the opener from the catalogue", () => {
    // Tenebria's S2 cuts enemy Combat Readiness and is ready on her first turn.
    expect(effectsOf(khd("Tenebria")).some((x) => (x.cr ?? 0) < 0)).toBe(true);
    const flan = effectsOf(khd("Flan"));
    expect(flan.some((x) => (x.cr ?? 0) < 0 && x.target !== "self")).toBe(true);
  });

  it("reports how often an enabler moves before the damage dealer", () => {
    const enemy = [estimateEnemy("Krau", khd("Krau"), [], band)];
    const r = speedRace([{ name: "fast", spd: 250 }, { name: "slow", spd: 150 }], enemy, 0.05, 400, Math.random, [[0, 1], [1, 0]]);
    expect(r.order[0].p).toBeGreaterThan(0.95);
    expect(r.order[1].p).toBeLessThan(0.05);
  });

  it("kill check counts more damage against a broken defense", () => {
    const team = cands.slice(0, 3);
    const squish = [estimateEnemy("Krau", khd("Krau"), [], band)].map((e) => ({ ...e, stats: { ...e.stats, hp: 1000, def: 500 } }));
    const wall = squish.map((e) => ({ ...e, stats: { ...e.stats, hp: 10_000_000, def: 3000 } }));
    expect(killCheck(team, squish, 1).kills).toEqual(["Krau"]);
    expect(killCheck(team, wall, 1).share).toBeLessThan(0.05);
  });

  it("GW counters bring a kill check, gear ratio and use a 40-hero pool", () => {
    const enemies = ["Krau", "Achates", "Cermia"].map((n) => estimateEnemy(n, khd(n), [], band));
    const kc = candidatesFrom(account.heroes, (h) => findHeroData(kdb, h.name), account.items);
    const { teams } = counterTeams(kc, enemies, "gw", { top: 2, pairs: {} });
    expect(teams.length).toBeGreaterThan(0);
    expect(teams[0].kill.share).toBeGreaterThanOrEqual(0);
    expect(teams[0].gearRatio).toBeGreaterThan(0);
    const without = counterTeams(kc, enemies, "gw", { top: 3, exclude: teams[0].names });
    for (const t of without.teams) for (const n of t.names) expect(teams[0].names).not.toContain(n);
  });
});

import { bestFormation } from "../src/engine/imprint";

describe("formation for slot auras", () => {
  it("stands the DPS where an attack aura lands", () => {
    const dps = cands.find((c) => c.archetype === "crit_dps")!;
    const [giver, tank] = cands.filter((c) => c !== dps && c.archetype !== "crit_dps").slice(0, 2);
    // A made-up Release aura: +12% Attack to the left and bottom slots.
    const aura = { release: { stat: "atkPct", label: "Attack", grades: { SSS: 12 }, position: "lb" } };
    const g = { ...giver, hero: { ...giver.hero, imprint: { mode: "release", grade: "SSS" } } as any, hd: { ...giver.hd, imprints: aura } as any };
    const plain = (c: typeof dps) => ({ ...c, hero: { ...c.hero, imprint: undefined } });
    const f = bestFormation([g, { ...plain(dps), archetype: "crit_dps" }, plain(tank)]);
    expect(f.placed).toHaveLength(1);
    expect(["l", "b"]).toContain(f.slots[1]);
    expect(f.bonuses[1].atkPct).toBe(12);
  });
});
