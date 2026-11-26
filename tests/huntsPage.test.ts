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

const { HuntsPage, huntTabs } = await import("../src/ui/pages/PvePages");
const render = (initialHunt?: string) => renderToStaticMarkup(React.createElement(HuntsPage as React.FC<{ initialHunt?: string }>, { initialHunt }));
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
    if (h.teams?.length) expect(html).toContain("Recommended teams vs. what you own");
  });

  it("shows Ogre as Otherworld only, with its boss and drops", () => {
    const html = render("ogre");
    expect(html).toContain("Ogre of Hubris");
    expect(html).not.toContain(">Stage 13</button>");
    expect(html).toContain(">Otherworld</button>");
    for (const s of ["Reversal", "Riposte", "Warfare", "Pursuit"]) expect(html).toContain(s);
    expect(render("wyvern")).toContain(">Stage 13</button>");
  });

  it("names only heroes that exist in the game data", () => {
    const names = new Set(Object.keys(herodata));
    const ogre = hunts.find((h) => h.id === "ogre");
    for (const t of ogre.teams) for (const s of t.heroes) for (const n of [s.name, ...(s.alternatives ?? [])]) expect(names.has(n), n).toBe(true);
  });

  it("keeps PvE speed tuning on the Ogre hunt", () => {
    // Roster teams always get the PvE turn order, with the default 15% gap.
    const html = render("ogre");
    expect(html).toContain("Teams built from your roster");
    expect(html).toMatch(/Turn order: .*each step 15% faster than the next/);
  });
});
