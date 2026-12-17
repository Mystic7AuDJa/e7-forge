import { describe, expect, it } from "vitest";
import { convertDecoderResponse, convertRawItem, mergeScan } from "../src/engine/scan";
import { importFribbels } from "../src/engine/importer";
import sampleForPartial from "../data/sample-fribbels-export.json";

// Shapes match what the Fribbels decoder returns (fields used by scanner.js).
const rawSword = {
  id: 111, code: "ecw6w_1", f: "set_speed", g: 5, level: 85, name: "Speed Sword", mainStatValue: 515, p: 9001,
  op: [["att", 103], ["speed", 4], ["cri", 0.04], ["speed", 3], ["cri", 0.05, "c"], ["att_rate", 0.07], ["cri_dmg", 0.06], ["speed", 2], ["att_rate", 0.05], ["speed", 0, "u"]],
};
const rawRing = { id: 222, type: "ring", f: "set_cri", g: 4, level: 85, mainStatValue: 0.65, p: 0, op: [["att_rate", 0.13], ["cri", 0.05], ["speed", 4], ["max_hp", 180]] };

describe("live capture conversion", () => {
  it("converts decoder items like Fribbels' scanner.js", () => {
    const s = convertRawItem(rawSword)!;
    expect(s.gear).toBe("Weapon");
    expect(s.rank).toBe("Epic");
    expect(s.set).toBe("SpeedSet");
    expect(s.enhance).toBe(15);
    expect(s.main).toEqual({ type: "Attack", value: 515 });
    const spd = s.substats.find((x: any) => x.type === "Speed");
    expect(spd.value).toBe(9);
    expect(s.substats.find((x: any) => x.type === "CriticalHitChancePercent").modified).toBe(true);
    const r = convertRawItem(rawRing)!;
    expect(r.gear).toBe("Ring");
    expect(r.rank).toBe("Heroic");
    expect(r.enhance).toBe(0);
    expect(r.main.value).toBe(65);
  });

  it("links gear to captured heroes and dedupes units by name", () => {
    const scan = convertDecoderResponse({
      status: "SUCCESS", data: [rawSword, rawRing],
      units: [[{ id: 9001, name: "Krau", g: 6 }, { id: 9002, name: "Krau", g: 3 }, { id: 9003, name: "Fodder", g: 2 }]],
    });
    expect(scan.heroes.map((h) => h.name)).toEqual(["Krau"]);
    expect(scan.heroes[0].equipment.Weapon).toBe("111");
    const { account, report } = mergeScan(null, scan);
    expect(report.added).toBe(2);
    const krau = account.heroes[0];
    expect(krau.equipment.Weapon).toBe("111");
    expect(account.items.find((i) => i.id === "111")!.equippedById).toBe(krau.id);
  });

  it("merges a later gear scan into an existing account without losing manual hero bonuses", () => {
    const first = mergeScan(null, convertDecoderResponse({ status: "SUCCESS", data: [rawSword], units: [[{ id: 9001, name: "Krau", g: 6 }]] })).account;
    first.heroes[0].bonuses.hp = 999; // e.g. artifact entered by hand
    const moved = { ...rawSword, p: 0 };
    const { account, report } = mergeScan(first, convertDecoderResponse({ status: "SUCCESS", data: [moved, rawRing], units: [] }));
    expect(report.updated).toBe(1);
    expect(report.added).toBe(1);
    expect(account.heroes[0].bonuses.hp).toBe(999);
    expect(account.heroes[0].equipment.Weapon).toBeUndefined();
  });

  it("relinks gear when the hero list is captured after the inventory", () => {
    const gearOnly = mergeScan(null, convertDecoderResponse({ status: "SUCCESS", data: [rawSword], units: [] })).account;
    const { account } = mergeScan(gearOnly, { items: [], heroes: [{ id: "9001", name: "Krau", stars: 6, equipment: {} }] });
    expect(account.heroes[0].equipment.Weapon).toBe("111");
  });

  it("reports decoder failure", () => {
    expect(() => convertDecoderResponse({ status: "FAIL" })).toThrow(/Decoder/);
  });
});

describe("gear the decoder doesn't know yet (new level-88 pieces)", () => {
  // As captured: no level and no main value, base main roll in op[0].
  const rawChoker = { id: 333, type: "neck", f: "set_max_hp", g: 5, p: 0,
    op: [["max_hp_rate", 0.13], ["def_rate", 0.04], ["speed", 4], ["acc", 0.05], ["res", 0.04], ["speed", 4], ["acc", 0.06], ["speed", 4], ["def_rate", 0.04], ["speed", 3]] };
  it("fills the +15 main value from the base roll and leaves the level unknown", () => {
    const c = convertRawItem(rawChoker)!;
    expect(c.enhance).toBe(15);
    expect(c.main).toEqual({ type: "HealthPercent", value: 65 });
    expect(c.level).toBe(0);
  });
  it("keeps a level entered by hand across later scans", () => {
    const first = mergeScan(null, convertDecoderResponse({ status: "SUCCESS", data: [rawChoker], units: [] })).account;
    first.items[0].level = 88;
    const again = mergeScan(first, convertDecoderResponse({ status: "SUCCESS", data: [rawChoker], units: [] })).account;
    expect(again.items[0].level).toBe(88);
    expect(again.items[0].main.value).toBe(65);
  });
});

describe("in-game CP", () => {
  it("is kept when the decoder sends it, and not invented when it doesn't", () => {
    const scan = convertDecoderResponse({ status: "SUCCESS", data: [rawSword], units: [[{ id: 9001, name: "Krau", g: 6, cp: 174072 }, { id: 9004, name: "Lots", g: 6 }]] });
    expect(scan.heroes.find((h: any) => h.name === "Krau")!.gameCp).toBe(174072);
    expect(scan.heroes.find((h: any) => h.name === "Lots")!.gameCp).toBeUndefined();
    const acc = mergeScan(null, scan).account;
    expect(acc.heroes.find((h) => h.name === "Krau")!.gameCp).toBe(174072);
  });
});

describe("partial gear scans", () => {
  const full = importFribbels(sampleForPartial as any).account;
  it("merge a few items in instead of replacing the inventory", () => {
    const one = { ...full.items[0], enhance: 15 };
    const { account, report } = mergeScan(full, { items: [one], heroes: [] });
    expect(report.partial).toBe(true);
    expect(report.removed).toBe(0);
    expect(account.items).toHaveLength(full.items.length);
    expect(account.items.find((i) => i.id === one.id)!.enhance).toBe(15);
  });
  it("still replace the inventory when the scan is a full one", () => {
    const most = full.items.slice(0, Math.ceil(full.items.length * 0.9));
    const { account, report } = mergeScan(full, { items: most, heroes: [] });
    expect(report.partial).toBeUndefined();
    expect(account.items).toHaveLength(most.length);
  });
});

describe("items the converter can't read", () => {
  it("are counted by reason instead of vanishing", () => {
    const odd = { id: 77, type: "weapon", f: "set_brand_new", g: 5, op: [["att", 103], ["speed", 4]] };
    const nograde = { id: 78, type: "helm", f: "set_shield", g: 9, op: [["max_hp", 400], ["speed", 4]] };
    const r = convertDecoderResponse({ status: "SUCCESS", data: [rawSword, odd, nograde], units: [] }, { minEnhance: 0 });
    expect(r.items).toHaveLength(1);
    expect(r.skipped).toEqual({ 'unknown set "set_brand_new"': 1, "unknown grade 9": 1 });
    expect(convertDecoderResponse({ status: "SUCCESS", data: [rawSword], units: [] }, { minEnhance: 99 }).skipped).toEqual({ "below +99 (Settings)": 1 });
  });
});

describe("special pack gear", () => {
  it("reads the slot from codes like emp16_w", async () => {
    const { slotFromCode } = await import("../src/engine/scan");
    expect(["emp16_w", "emp16_h", "emp16_a", "emp16_b"].map(slotFromCode)).toEqual(["Weapon", "Helmet", "Armor", "Boots"]);
    const wings = { id: 501, code: "emp16_w", f: "set_shield", g: 5, op: [["att", 103], ["att_rate", 0.09], ["max_hp_rate", 0.34], ["speed", 8], ["res", 0.17]] };
    const r = convertDecoderResponse({ status: "SUCCESS", data: [wings], units: [] });
    expect(r.items[0]).toMatchObject({ gear: "Weapon", set: "ProtectionSet", rank: "Epic" });
    expect(r.skipped).toEqual({});
  });
});
