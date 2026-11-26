import { describe, expect, it } from "vitest";
import { checkUpdate, looksLikeHerodata, newestTags, tagVersion } from "../src/engine/gameData";
import herodata from "../data/herodata.json";

describe("game data updates", () => {
  it("orders tags by version number, not by name or GitHub's Latest flag", () => {
    const tags = ["v1.12.5-offline", "v1.12.10-offline", "v1.12.9-offline", "v1.9.1", "v1.12.10-beta", "nightly"];
    expect(newestTags(tags)).toEqual(["v1.12.10-offline", "v1.12.9-offline", "v1.12.5-offline"]);
    expect(tagVersion("v1.12.10-beta")).toBeNull();
  });

  it("refuses data with fewer heroes and names what it would drop", () => {
    const current = { A: 1, B: 1, Moro: 1, Haru: 1 };
    const r = checkUpdate(current, { A: 1, B: 1, C: 1 }, "v1.12.5");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.missing).toEqual(["Moro", "Haru"]);
      expect(r.message).toMatch(/v1\.12\.5 has 3 heroes, fewer than the 4/);
      expect(r.message).toMatch(/Moro, Haru/);
    }
  });

  it("reports identical data as up to date and lists new heroes otherwise", () => {
    expect(checkUpdate({ A: 1 }, { A: 1 })).toMatchObject({ ok: false, same: true });
    expect(checkUpdate({ A: 1, B: 2 }, { A: 1, B: 3, Cecilia: 1 })).toEqual({ ok: true, added: ["Cecilia"], removed: [], changed: 1 });
  });

  it("only accepts something shaped like herodata.json", () => {
    expect(looksLikeHerodata(herodata)).toBe(true);
    expect(looksLikeHerodata({ message: "Not Found" })).toBe(false);
    expect(looksLikeHerodata(Object.fromEntries(Object.keys(herodata).map((k) => [k, { name: k }])))).toBe(false);
  });
});
