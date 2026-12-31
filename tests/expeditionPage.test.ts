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

const { ExpeditionPage, huntTabs } = await import("../src/ui/pages/PvePages");
type Tab = "boss" | "presets" | "roster";
const render = (initialBoss?: string, initialTab?: Tab) => renderToStaticMarkup(React.createElement(ExpeditionPage as React.FC<{ initialBoss?: string; initialTab?: Tab }>, { initialBoss, initialTab }));
const bosses: any[] = presets.expedition.bosses;

describe("Expedition page", () => {
  it("has a tab for each of the five bosses and explains how Expedition works", () => {
    const html = render();
    expect(bosses.map((b) => b.id)).toEqual(["pherus", "symaqus", "lich", "moroi", "gigantes"]);
    for (const t of huntTabs(bosses)) expect(html).toContain(`>${t.label}</button>`);
    expect(html).toContain("How Expedition works");
    expect(html).toContain("up to 5");
  });

  it.each(bosses.map((b) => [b.id, b.name]))("shows the %s boss with guide teams and roster teams", (id, name) => {
    const html = render(id);
    expect(html).toContain(name);
    expect(render(id, "presets")).toContain("Recommended teams vs. what you own");
    expect(render(id, "roster")).toContain("Teams built from your roster");
  });

  it("keeps PvE speed tuning on Expedition teams, with the 15% default gap", () => {
    expect(render("pherus", "roster")).toMatch(/Turn order: .*each step 15% faster than the next/);
  });

  it("names only heroes that exist in the game data", () => {
    const names = new Set(Object.keys(herodata));
    for (const b of bosses) for (const t of b.teams) for (const s of t.heroes) for (const n of [s.name, ...(s.alternatives ?? [])]) expect(names.has(n), n).toBe(true);
  });

  it("gives every boss a front tank and every team a source and date", () => {
    for (const b of bosses) for (const t of b.teams) {
      expect(t.heroes[0].role, `${b.id}: ${t.name}`).toMatch(/front/);
      expect(t.source, t.name).toMatch(/^https:\/\//);
      expect(t.date, t.name).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("uses speed orders all or none, so the turn order never falls back silently", () => {
    for (const b of bosses) for (const t of b.teams) {
      const tagged = t.heroes.filter((s: any) => /speed order \d/.test(s.role)).length;
      expect([0, t.heroes.length], `${b.id}: ${t.name}`).toContain(tagged);
    }
  });

  it("no longer lists Expedition as not covered", () => {
    expect(presets.notCovered.items).not.toContain("Expedition");
  });
});

