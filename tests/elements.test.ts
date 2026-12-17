import { describe, expect, it } from "vitest";
import { ELEMENTS, hasAdvantage, normElement } from "../src/engine/elements";
import { pickGameData } from "../src/engine/data";
import herodata from "../data/herodata.json";
import imprints from "../data/imprints.json";
import { teamImprintBonus } from "../src/engine/teamImprint";

describe("element match-ups", () => {
  it("keeps the Covenant loop and Moonlight pair", () => {
    expect(hasAdvantage("fire", "wind")).toBe(true);
    expect(hasAdvantage("wind", "ice")).toBe(true);
    expect(hasAdvantage("ice", "fire")).toBe(true);
    expect(hasAdvantage("light", "dark")).toBe(true);
    expect(hasAdvantage("dark", "light")).toBe(true);
    expect(hasAdvantage("fire", "ice")).toBe(false);
  });
  it("gives Aether the edge over Light and Dark, and Covenant the edge over Aether", () => {
    for (const m of ["light", "dark"]) { expect(hasAdvantage("aether", m)).toBe(true); expect(hasAdvantage(m, "aether")).toBe(false); }
    for (const c of ["fire", "ice", "wind"]) { expect(hasAdvantage(c, "aether")).toBe(true); expect(hasAdvantage("aether", c)).toBe(false); }
  });
  it("accepts guide spellings", () => {
    expect(normElement("Earth")).toBe("wind");
    expect(normElement("Ether")).toBe("aether");
    expect(hasAdvantage("earth", "ice")).toBe(true);
  });
  it("lists every element the bundled hero data uses", () => {
    const used = new Set(Object.values(herodata as Record<string, { attribute: string }>).map((h) => h.attribute));
    for (const e of used) expect(ELEMENTS).toContain(e);
  });
});

describe("new heroes", () => {
  it("are in the bundled data", () => {
    const h = herodata as Record<string, any>;
    expect(h.Psyche).toMatchObject({ attribute: "aether", role: "knight", rarity: 5 });
    expect(h.Nil).toBeTruthy();
    expect(h["Bunny Girl Maid Cecilia"]).toBeTruthy();
  });
  it("Psyche's Release imprint is slot-limited, so it only counts when ticked", () => {
    expect((imprints as any).Psyche.release.stat).toBe("res");
    const me = { id: "1", name: "Krau", bonuses: {}, equipment: {} } as any;
    const psyche = { id: "2", name: "Psyche", bonuses: {}, equipment: {}, imprint: { grade: "SSS", mode: "release", source: "manual" } } as any;
    const byId = new Map([["1", me], ["2", psyche]]);
    const hd = (h: any) => ({ name: h.name, imprints: (imprints as any)[h.name] } as any);
    expect(teamImprintBonus(me, { mates: ["2"] }, byId, hd).bonus.res).toBeUndefined();
    expect(teamImprintBonus(me, { mates: ["2"], slotAuras: ["2"] }, byId, hd).bonus.res).toBe(15);
  });
});

describe("hero data update source", () => {
  const set = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`h${i}`, {}]));
  it("keeps the source that knows the most heroes", () => {
    const r = pickGameData([{ herodata: set(396), source: "Fribbels" }, { herodata: set(388), source: "RexQian" }]);
    expect(r?.source).toBe("Fribbels");
    expect(pickGameData([{ herodata: set(380), source: "Fribbels" }, { herodata: set(390), source: "RexQian" }])?.source).toBe("RexQian");
  });
  it("rejects missing or broken downloads", () => {
    expect(pickGameData([{ herodata: null, source: "a" }, { herodata: set(12), source: "b" }])).toBeNull();
  });
});

import { mergeGameData } from "../src/engine/data";
describe("downloaded vs bundled hero data", () => {
  it("never lets an older download hide heroes the app bundles", () => {
    const bundled = { A: 1, B: 1, Psyche: 1 };
    const download = { A: 2, B: 2 };
    expect(mergeGameData(download, bundled)).toEqual({ A: 1, B: 1, Psyche: 1 });
  });
  it("keeps a newer, larger download and adds anything only the bundle has", () => {
    expect(mergeGameData({ A: 2, B: 2, C: 2 }, { A: 1, Z: 1 })).toEqual({ A: 2, B: 2, C: 2, Z: 1 });
    expect(mergeGameData(null, { A: 1 })).toEqual({ A: 1 });
  });
});
