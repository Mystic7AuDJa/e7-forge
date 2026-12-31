import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSkillText } from "../src/engine/skillText";
import { buildHeroDb } from "../src/engine/data";
import { aoeDamage, bestChance, kitEffects, openerCr } from "../src/engine/skills";

const catalog = JSON.parse(readFileSync("data/skill-catalog.json", "utf8"));
const herodata = JSON.parse(readFileSync("data/herodata.json", "utf8"));
const tags = JSON.parse(readFileSync("data/hero-tags.json", "utf8"));
const db = buildHeroDb(herodata, tags, {}, catalog.heroes);
const fx = (name: string, k: "S1" | "S2" | "S3") => catalog.heroes[name][k].effects.map((e: any) => [e.id, e.who, e.chance, e.turns ?? null]);

describe("skill text parser", () => {
  it("reads chance, duration and target off a plain debuff", () => {
    const p = parseSkillText("Attacks the enemy with a swordstorm, with a 75% chance to provoke for 1 turn.");
    expect(p.effects).toEqual([expect.objectContaining({ id: "provoke", who: "target", chance: 0.75, turns: 1, timing: "on_use" })]);
  });

  it("does not read 'unable to counterattack' as a counter buff", () => {
    const ids = parseSkillText("Attacks all enemies, with a 100% chance each to inflict unable to counterattack for 2 turns.").effects.map((e) => e.id);
    expect(ids).toEqual(["no_counter"]);
  });

  it("keeps a trigger condition off the effect it describes", () => {
    const p = parseSkillText("When an enemy is put to sleep, the caster's Combat Readiness increases by 25%.");
    expect(p.effects.map((e) => e.id)).toEqual(["cr_self"]);
    expect(p.effects[0].timing).toBe("trigger");
  });
});

// Each row was read against the in-game text by hand.
describe("skill catalogue, hand-checked heroes", () => {
  it("Tenebria", () => {
    expect(fx("Tenebria", "S1")).toEqual([["sleep", "two_enemies", 0.7, 1], ["cr_self", "self", 1, null]]);
    expect(fx("Tenebria", "S3")).toEqual([["def_break", "all_enemies", 1, 2], ["sleep", "all_enemies", 0.85, 1], ["atk_buff", "self", 1, 2]]);
  });
  it("Krau provoke and CR cut", () => {
    expect(fx("Krau", "S1")).toEqual([["provoke", "target", 0.75, 1]]);
    expect(fx("Krau", "S2")).toEqual([["cr_reduce", "target", 1, null], ["def_buff", "all_allies", 1, 2]]);
  });
  it("Ran: nullifier lasts until used, S3 crit-only def break", () => {
    const s2 = catalog.heroes.Ran.S2.effects.find((e: any) => e.id === "nullifier");
    expect(s2.turns).toBeUndefined();
    const db3 = catalog.heroes.Ran.S3.effects.find((e: any) => e.id === "def_break");
    expect(db3).toMatchObject({ chance: 0.85, when: "a critical hit" });
  });
  it("Belian random CR cut counts as its midpoint", () => {
    expect(catalog.heroes.Belian.S3.effects.find((e: any) => e.id === "cr_reduce")).toMatchObject({ who: "all_enemies", amount: 30 });
  });
  it("Flan buffs the ally, debuffs all enemies", () => {
    expect(fx("Flan", "S2").slice(0, 2)).toEqual([["atk_buff", "ally", 1, 2], ["crit_buff", "ally", 1, 2]]);
    expect(fx("Flan", "S3")[0]).toEqual(["def_break", "all_enemies", 1, 2]);
  });
  it("Lisette revives the ally, not herself", () => {
    expect(catalog.heroes.Lisette.S2.effects.find((e: any) => e.id === "revive").who).toBe("ally");
  });
  it("Senya counter stance and passive stat line", () => {
    expect(fx("Senya", "S3")).toContainEqual(["counter", "self", 1, 3]);
    expect(catalog.heroes.Senya.S2.passive).toBe(true);
    expect(fx("Senya", "S2").map((e: any) => e[0])).not.toContain("atk_buff");
  });
  it("Straze S3 is not a counter", () => {
    expect(fx("Straze", "S3").map((e: any) => e[0])).toEqual(["invincible"]);
  });
  it("Arbiter Vildred revives himself on death", () => {
    expect(catalog.heroes["Arbiter Vildred"].S2.effects.find((e: any) => e.id === "revive")).toMatchObject({ who: "self", timing: "trigger" });
  });
  it("Seaside Bellona targets at 75%", () => {
    expect(fx("Seaside Bellona", "S1")).toEqual([["target", "target", 0.75, 2]]);
  });
});

describe("catalogue helpers", () => {
  it("covers almost every hero and records what it can't read", () => {
    expect(catalog.meta.heroes).toBeGreaterThan(390);
    const [hit, total] = String(catalog.meta.effectCodesMatched).split("/").map(Number);
    expect(hit / total).toBeGreaterThan(0.9);
    expect(catalog.meta.missingText.length).toBeLessThan(20);
  });
  it("aoe tag needs real AoE damage", () => {
    expect(aoeDamage(db.get("Tenebria"))).toBe(true);
    expect(aoeDamage(db.get("Achates"))).toBe(false);
    expect(db.get("Achates")!.tags).not.toContain("aoe");
  });
  it("opener CR and chances", () => {
    expect(openerCr(db.get("Tenebria")).reduce).toBe(30);
    expect(openerCr(db.get("Krau")).reduce).toBe(50);
    expect(bestChance(db.get("Tenebria"), "sleep")).toBe(0.85);
    expect(kitEffects(db.get("Tenebria"), "sleep")).toHaveLength(2);
  });
});
