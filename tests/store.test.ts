import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Store, describeSaveError } from "../electron/store";
import type { Account, Hero, Item } from "../src/engine/types";

const WASM = path.join(__dirname, "..", "node_modules", "sql.js", "dist", "sql-wasm.wasm");
const bonuses = { atk: 0, hp: 0, def: 0, atkPct: 0, hpPct: 0, defPct: 0, spd: 0, cr: 0, cd: 0, eff: 0, res: 0, finalAtkMult: 0, finalHpMult: 0, finalDefMult: 0 };
const hero = (id: string, name: string, extra: Partial<Hero> = {}): Hero => ({ id, name, dataKey: name, rarity: 5, attribute: "fire", role: "warrior", bonuses: { ...bonuses }, equipment: {}, ...extra });
const item = (id: string): Item => ({
  id, gear: "Weapon", rank: "Epic", set: "SpeedSet", level: 85, enhance: 15, main: { type: "Attack", value: 515 },
  substats: [{ type: "Speed", value: 9, rolls: 3 }], equippedById: null,
} as unknown as Item);
const account = (heroes: Hero[], items: Item[] = []): Account => ({ heroes, items, importedAt: "2026-11-26T00:00:00Z", source: "test" });

let dir: string;
let store: Store;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "e7forge-store-"));
  store = new Store(dir);
  await store.open(WASM);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  try { store.flush(); } catch { /* the test may have left it unsaveable */ }
  fs.rmSync(dir, { recursive: true, force: true });
});

async function reopen() {
  const s = new Store(dir);
  await s.open(WASM);
  return s;
}

describe("store: saving heroes", () => {
  it("saves an account that lists the same hero id twice instead of failing on UNIQUE", () => {
    store.saveAccount(account([hero("9001", "Krau"), hero("9001", "Krau", { equipment: { Weapon: "111" } })], [item("111")]));
    const acc = store.loadAccount()!;
    expect(acc.heroes).toHaveLength(1);
    expect(acc.heroes[0].equipment.Weapon).toBe("111"); // the copy wearing gear is kept
    expect(store.inTransaction).toBe(false);
  });

  it("updates heroes in place, keeps what the new data still has, and drops what it no longer has", async () => {
    store.saveAccount(account([hero("1", "Krau"), hero("2", "Ras")], [item("a"), item("b")]));
    store.saveAccount(account([hero("1", "Krau", { stars: 6, bonuses: { ...bonuses, hp: 999 } }), hero("3", "Lua")], [item("b"), item("c")]));
    store.flush();
    const acc = (await reopen()).loadAccount()!;
    expect(acc.heroes.map((h) => h.id).sort()).toEqual(["1", "3"]);
    expect(acc.heroes.find((h) => h.id === "1")!.bonuses.hp).toBe(999);
    expect(acc.items.map((i) => i.id).sort()).toEqual(["b", "c"]);
  });

  it("rolls back a save that fails partway, leaving the previous data and no open transaction", async () => {
    store.saveAccount(account([hero("1", "Krau"), hero("2", "Ras")], [item("a")]));
    // A value JSON can't serialise makes the save throw after some rows were written.
    const bad = hero("3", "Broken", { gameCp: 10n as unknown as number });
    expect(() => store.saveAccount(account([hero("1", "Krau"), bad], [item("z")]))).toThrow();
    expect(store.inTransaction).toBe(false);
    const acc = store.loadAccount()!;
    expect(acc.heroes.map((h) => h.id).sort()).toEqual(["1", "2"]);
    expect(acc.items.map((i) => i.id)).toEqual(["a"]);
    // Saving to disk still works afterwards (it used to fail with "SQLite is busy or locked").
    expect(() => store.flush()).not.toThrow();
    expect((await reopen()).loadAccount()!.heroes).toHaveLength(2);
    // ...and so do later writes.
    store.set("settings", { x: 1 });
    expect(store.get("settings", {})).toEqual({ x: 1 });
  });

  it("recovers when a transaction was left open by an older failed write", async () => {
    store.saveAccount(account([hero("1", "Krau")]));
    store.flush();
    const db = (store as any).db;
    db.run("BEGIN"); db.run("DELETE FROM heroes"); // what a failed save used to leave behind
    expect(() => store.flush()).not.toThrow();
    expect((await reopen()).loadAccount()!.heroes).toHaveLength(1);
    expect(store.loadAccount()!.heroes).toHaveLength(1); // the half-done delete was undone
  });
});

describe("store: saving to disk", () => {
  const busy = () => Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });

  it("falls back to copying when Windows won't let it replace the file", async () => {
    store.saveAccount(account([hero("1", "Krau")]));
    store.flush();
    vi.spyOn(fs, "renameSync").mockImplementation(() => { throw busy(); });
    store.saveAccount(account([hero("1", "Krau"), hero("2", "Ras")]));
    store.flush();
    vi.restoreAllMocks();
    expect((await reopen()).loadAccount()!.heroes).toHaveLength(2);
  });

  it("retries a locked file on a timer, tells the UI once, and says when it's saved again", () => {
    vi.useFakeTimers();
    const statuses: any[] = [];
    store.onStatus = (s) => statuses.push(s);
    const write = fs.writeFileSync;
    let fails = 4;
    vi.spyOn(fs, "writeFileSync").mockImplementation((...args: any[]) => { if (fails-- > 0) throw busy(); return (write as any)(...args); });
    store.set("settings", { a: 1 });
    expect(() => vi.advanceTimersByTime(300)).not.toThrow(); // first try fails quietly
    expect(statuses).toHaveLength(0);
    vi.advanceTimersByTime(500 + 1000 + 2000); // 2nd-4th tries fail; the message shows once
    expect(statuses.filter((s) => !s.ok)).toHaveLength(1);
    expect(statuses[0].retrying).toBe(true);
    expect(statuses[0].message).toMatch(/in use by another program/);
    vi.advanceTimersByTime(4000); // 5th try works
    expect(statuses.at(-1)).toMatchObject({ ok: true, recovered: true });
    expect(store.unsaved).toBe(false);
  });

  it("blocks briefly and retries when saving on close", async () => {
    store.saveAccount(account([hero("1", "Krau")]));
    const write = fs.writeFileSync;
    let fails = 2;
    vi.spyOn(fs, "writeFileSync").mockImplementation((...args: any[]) => { if (fails-- > 0) throw busy(); return (write as any)(...args); });
    expect(() => store.flush({ sync: true })).not.toThrow();
    vi.restoreAllMocks();
    expect((await reopen()).loadAccount()!.heroes).toHaveLength(1);
  });

  it("explains a lock inside a cloud folder in plain words", () => {
    const msg = describeSaveError(busy(), "C:\\Users\\me\\OneDrive\\Documents\\x\\e7forge.sqlite");
    expect(msg).toMatch(/synced cloud folder/);
    expect(msg).toMatch(/retried/);
  });
});
