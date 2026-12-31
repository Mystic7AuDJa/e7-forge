import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildHeroDb, findHeroData } from "../src/engine/data";
import { importFribbels } from "../src/engine/importer";
import { candidatesFrom, planWarGear } from "../src/engine/teams";
import { estimateEnemy } from "../src/engine/counters";
import { planWar } from "../src/engine/warPlanner";
import { calibrate, MIN_RESULTS, winChance } from "../src/engine/gwLog";

const herodata = JSON.parse(readFileSync("data/herodata.json", "utf8"));
const tags = JSON.parse(readFileSync("data/hero-tags.json", "utf8"));
const kits = JSON.parse(readFileSync("data/skill-catalog.json", "utf8")).heroes;
const db = buildHeroDb(herodata, tags, undefined, kits);
const { account } = importFribbels(JSON.parse(readFileSync("data/sample-fribbels-export.json", "utf8")));
const hdOf = (h: any) => findHeroData(db, h.dataKey || h.name);
const cands = candidatesFrom(account.heroes, hdOf, account.items);
const band = { from: 10, to: 30, label: "" };
const def = (label: string, names: string[]) => ({ label, enemies: names.map((n) => estimateEnemy(n, findHeroData(db, n), [], band)) });

describe("guild war planner", () => {
  const defenses = [def("A", ["Krau", "Achates", "Cermia"]), def("B", ["Ruele of Light", "Tamarinne", "Sez"]), def("C", ["Lilias", "Charlotte", "Ken"])];

  it("never uses a hero twice across defenses", () => {
    const plan = planWar(cands, defenses);
    const names = plan.rows.flatMap((r) => r.team?.names ?? []);
    expect(new Set(names).size).toBe(names.length);
    expect(plan.rows.filter((r) => r.team).length).toBe(3);
    expect(plan.total).toBe(plan.rows.reduce((a, r) => a + (r.team?.outlook ?? 0), 0));
  });

  it("keeps a locked hero on its defense and off the others", () => {
    const hero = cands[5].hero;
    const plan = planWar(cands, defenses, { locked: { 1: [hero.id] } });
    expect(plan.rows[1].team?.heroIds).toContain(hero.id);
    expect(plan.rows[0].team?.names).not.toContain(hero.name);
    expect(plan.rows[2].team?.names).not.toContain(hero.name);
  });

  it("solves gear for all teams from one pool", () => {
    const plan = planWar(cands, defenses.slice(0, 2));
    const teams = plan.rows.map((r) => r.team!.heroIds.map((id) => cands.find((c) => c.hero.id === id)!));
    const { account: res } = planWarGear(teams, account.items, hdOf, { timeLimitMs: 3000 });
    const used = res.assignments.flatMap((a) => Object.values(a.build?.items ?? {}));
    expect(used.length).toBeGreaterThan(0);
    expect(new Set(used).size).toBe(used.length);
  });
});

describe("result calibration", () => {
  it("waits for enough results, then tracks the real win rate", () => {
    const fake = (n: number) => Array.from({ length: n }, (_, i) => ({ at: "", team: [], enemies: [], outlook: i % 2 ? 80 : 40, won: i % 2 === 1 ? i % 10 !== 1 : i % 10 === 0 }));
    expect(winChance(calibrate(fake(MIN_RESULTS - 1)), 80)).toBeNull();
    const cal = calibrate(fake(100));
    expect(cal.ok).toBe(true);
    expect(winChance(cal, 80)!).toBeGreaterThan(0.7);
    expect(winChance(cal, 40)!).toBeLessThan(0.3);
  });
});
