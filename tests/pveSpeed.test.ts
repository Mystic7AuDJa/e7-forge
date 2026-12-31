import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildHeroDb, findHeroData, importFribbels, optimizeAccount } from "../src/engine";
import { pveSpeedPlan, pveTurnRank, type PveMember } from "../src/engine/speedtune";

const m = (id: string, tags: string[], extra: Partial<PveMember> = {}): PveMember => ({ id, name: id, tags, ...extra });

describe("PvE turn order", () => {
  it("puts pushers first, then debuffers, buffers / sustain, damage last", () => {
    const plan = pveSpeedPlan([
      m("dps", [], { archetype: "crit_dps" }),
      m("healer", ["heal"]),
      m("breaker", ["def_break"]),
      m("pusher", ["cr_push", "atk_buff"]),
    ]);
    expect(plan.groups.map((g) => g.map((x) => x.id))).toEqual([["pusher"], ["breaker"], ["healer"], ["dps"]]);
    expect(plan.rules).toEqual([
      { faster: "pusher", slower: "breaker", margin: 0.15 },
      { faster: "breaker", slower: "healer", margin: 0.15 },
      { faster: "healer", slower: "dps", margin: 0.15 },
    ]);
  });

  it("links every unit of a group to every unit of the next and skips empty steps", () => {
    const plan = pveSpeedPlan([m("a", ["speed_buff"]), m("d1", [], { archetype: "crit_dps" }), m("d2", [], { archetype: "speed_dps" })], 0.2);
    expect(plan.groups).toHaveLength(2);
    expect(plan.rules).toEqual([
      { faster: "a", slower: "d1", margin: 0.2 },
      { faster: "a", slower: "d2", margin: 0.2 },
    ]);
  });

  it("follows a guide's numbered speed order over the kit", () => {
    const plan = pveSpeedPlan([
      m("x", [], { role: "speed order 2 (forces Dual Attacks)", archetype: "crit_dps" }),
      m("y", ["heal"], { role: "speed order 1" }),
      m("z", ["cr_push"], { role: "speed order 3" }),
    ]);
    expect(plan.groups.map((g) => g[0].id)).toEqual(["y", "x", "z"]);
  });

  it("reads the guide's slot role when the kit has no tags", () => {
    expect(pveTurnRank(m("a", [], { role: "def breaker" }))).toBe(1);
    expect(pveTurnRank(m("b", [], { role: "atk buffer" }))).toBe(2);
    expect(pveTurnRank(m("c", [], { role: "single-target nuker" }))).toBe(3);
  });

  it("makes no rules when turned off or for a single unit", () => {
    expect(pveSpeedPlan([m("a", ["cr_push"]), m("b", [])], 0).rules).toEqual([]);
    expect(pveSpeedPlan([m("a", ["cr_push"])]).rules).toEqual([]);
  });
});

describe("PvE speed gap in the account optimizer", () => {
  const db = buildHeroDb(JSON.parse(readFileSync("data/herodata.json", "utf8")), JSON.parse(readFileSync("data/hero-tags.json", "utf8")));
  const { account } = importFribbels(JSON.parse(readFileSync("data/sample-fribbels-export.json", "utf8")));

  it("keeps the faster unit at least 15% ahead with real gear", () => {
    const [a, b] = ["Achates", "Cermia"].map((n) => account.heroes.find((h) => h.name === n)!);
    const plan = pveSpeedPlan([m(a.id, ["heal"]), m(b.id, [], { archetype: "crit_dps" })]);
    const res = optimizeAccount(account.heroes, (h) => findHeroData(db, h.name), account.items, {
      heroes: [a, b].map((h, i) => ({ request: { heroId: h.id, weights: { cp: 1, spd: 1 }, topPerSlot: 18, limit: 20 }, priority: 2 - i })),
      speedOrder: plan.rules, buildsPerHero: 30,
    }, { timeLimitMs: 8000 });
    const spd = Object.fromEntries(res.assignments.map((x) => [x.heroId, x.build?.stats.spd ?? 0]));
    expect(spd[a.id]).toBeGreaterThan(0);
    expect(spd[a.id]).toBeGreaterThanOrEqual(spd[b.id] * 1.15);
  }, 60000);
});
