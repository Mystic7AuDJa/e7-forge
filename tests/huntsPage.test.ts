import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildHeroDb, findHeroData, importFribbels } from "../src/engine";
import type { Hero } from "../src/engine/types";

const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const presets = read("data/pve-presets.json");
const herodata = read("data/herodata.json");
const db = buildHeroDb(herodata, read("data/hero-tags.json"));
const { account } = importFribbels(read("data/sample-fribbels-export.json"));

// The Hunts page reads everything through useForge; give it a loaded account and the bundled data.
const state = {
  account,
  init: { gameData: { herodata, tags: {} } },
  settings: {},
  meta: { presets },
  metaBusy: false,
  loadMeta: async () => {},
  hd: (h: Hero) => findHeroData(db, h.dataKey || h.name),
  heroById: new Map(account.heroes.map((h) => [h.id, h])),
  itemById: new Map(account.items.map((i) => [i.id, i])),
  openInAccountOptimizer: () => {},
};
vi.mock("../src/ui/state", () => ({ useForge: () => state }));

const { HuntsPage, huntTabs, huntTiers, guideWhen } = await import("../src/ui/pages/PvePages");
// The page is split into tabs (Fight / Recommended teams / Your teams) so it fits the window; pick the one under test.
type Tab = "boss" | "presets" | "roster";
const render = (initialHunt?: string, initialTab?: Tab) => renderToStaticMarkup(React.createElement(HuntsPage as React.FC<{ initialHunt?: string; initialTab?: Tab }>, { initialHunt, initialTab }));
const hunts: any[] = presets.hunts;

describe("Hunts page", () => {
  it("has a tab for every hunt in the data, Ogre included", () => {
    const html = render();
    expect(hunts.map((h) => h.id)).toContain("ogre");
    for (const t of huntTabs(hunts)) expect(html).toContain(`>${t.label}</button>`);
    expect(huntTabs(hunts)).toHaveLength(hunts.length);
  });

  it.each(hunts.map((h) => [h.id, h.name]))("shows the %s hunt's own section", (id, name) => {
    const html = render(id);
    expect(html).toContain(name);
    const h = hunts.find((x) => x.id === id);
    if (h.teams?.length) expect(render(id, "presets")).toContain("Recommended teams vs. what you own");
  });

  it("shows Ogre as Otherworld only, with its boss and drops", () => {
    const html = render("ogre");
    expect(html).toContain("Ogre of Hubris");
    expect(html).not.toContain(">Stage 13</button>");
    expect(html).toContain(">Otherworld</button>");
    for (const s of ["Reversal", "Riposte", "Warfare", "Pursuit"]) expect(html).toContain(s);
    expect(html).not.toContain(">Hell</button>");
  });

  it("splits the classic hunts into Hell and Otherworld, with stage 13 guides marked as older", () => {
    for (const h of hunts.filter((x) => x.id !== "ogre")) {
      expect(huntTiers(h)).toEqual(["hell", "otherworld"]);
      const html = render(h.id);
      expect(html).toContain(">Hell</button>");
      expect(html).toContain(">Otherworld</button>");
      expect(html).not.toContain(">Stage 13</button>");
      // Every classic hunt has current Hell and Otherworld guides, and its old stage 13 teams stay visible.
      expect(h.teams.some((t: any) => t.tiers?.includes("hell")), h.id).toBe(true);
      expect(h.teams.some((t: any) => t.tiers?.includes("otherworld")), h.id).toBe(true);
      expect(render(h.id, "presets")).toContain("Older stage 13 guides");
    }
  });

  it("dates each guide so old and new teams are easy to tell apart", () => {
    expect(guideWhen({ tiers: ["hell", "otherworld"], date: "2026-10-19" })).toBe("For Hell and Otherworld · guide from Oct 2026");
    expect(guideWhen({ date: "2020-08-28" })).toBe("Guide from Aug 2020");
    expect(guideWhen({ date: "undated" })).toBe("");
    expect(render("wyvern", "presets")).toContain("For Hell and Otherworld · guide from Oct 2026");
    expect(render("ogre", "presets")).toContain("For Otherworld · guide from Nov 2026");
  });

  it("checks one-shot crit only on the teams that need it", () => {
    const w = hunts.find((h) => h.id === "wyvern");
    const crit = w.breakpoints.filter((b: any) => b.stat === "cr" && b.value === 85);
    expect(crit.length).toBeGreaterThan(0);
    for (const b of crit) for (const n of b.onlyTeams) expect(w.teams.some((t: any) => t.name === n), n).toBe(true);
  });

  it("names only heroes that exist in the game data", () => {
    const names = new Set(Object.keys(herodata));
    for (const h of hunts) for (const t of h.teams) for (const s of t.heroes) for (const n of [s.name, ...(s.alternatives ?? [])]) expect(names.has(n), n).toBe(true);
  });

  it("gives every hero a turn place when a guide team lists a skill order", () => {
    // pveSpeedPlan follows the guide only when every slot says "speed order N"; a partly tagged team would fall back silently.
    for (const h of hunts) for (const t of h.teams) {
      const tagged = t.heroes.filter((s: any) => /speed order \d/.test(s.role)).length;
      expect([0, t.heroes.length], `${h.id}: ${t.name}`).toContain(tagged);
    }
  });

  it("keeps PvE speed tuning on the Ogre hunt", () => {
    // Roster teams always get the PvE turn order, with the default 15% gap.
    const html = render("ogre", "roster");
    expect(html).toContain("Teams built from your roster");
    expect(html).toMatch(/Turn order: .*each step 15% faster than the next/);
  });
});
