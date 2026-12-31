import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The desktop window only starts if preload allows every channel the UI listens on;
// a missing one throws "bad channel" at startup. The browser preview can't catch that.
describe("preload channel list", () => {
  const preload = readFileSync("electron/preload.ts", "utf8");
  const allowed: string[] = JSON.parse(/const allowed = (\[[^\]]*\]);/.exec(preload)![1]);
  const listened = [...readFileSync("src/ui/state.tsx", "utf8").matchAll(/\.on\("([a-z]+:[A-Za-z]+)"/g)].map((m) => m[1]);

  it("allows every channel the window subscribes to", () => {
    expect(listened.length).toBeGreaterThan(5);
    expect(listened.filter((c) => !allowed.includes(c))).toEqual([]);
  });
});
