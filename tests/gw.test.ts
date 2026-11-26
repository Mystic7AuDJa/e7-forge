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
