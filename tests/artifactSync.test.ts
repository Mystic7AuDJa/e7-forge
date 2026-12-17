import { describe, expect, it } from "vitest";
import artifactdata from "../data/artifactdata.json";
import { convertDecoderResponse, mergeScan } from "../src/engine/scan";

const byCode = Object.fromEntries(Object.values(artifactdata as Record<string, any>).map((a) => [a.code, a]));
// Shapes as in a real last-sync-sample.json: artifacts are set-less "ef…" items, p = wearer's unit id.
const units = [[{ id: 945280, name: "Arbiter Vildred", g: 6, z: 6 }, { id: 1193226, name: "Apocalypse Ravi", g: 6, z: 6 }, { id: 5, name: "Krau", g: 6 }]];
const raw = (extra: any[] = []) => ({ status: "SUCCESS", units, data: [
  { code: "efa17", g: 5, id: 2112942, e: 180608, p: 945280, op: [["att", 21], ["max_hp", 32]] },
  { code: "efw03", g: 4, id: 6011964, e: 0, p: 1193226, op: [["att", 12], ["max_hp", 45]] },
  ...extra,
] });

describe("artifacts from Live Sync", () => {
  it("are matched by code and put on the hero wearing them", () => {
    const { account, report } = mergeScan(null, convertDecoderResponse(raw() as any), byCode);
    const v = account.heroes.find((h) => h.name === "Arbiter Vildred")!;
    expect(v.artifactName).toBe(byCode.efa17.name);
    expect(v.artifact).toMatchObject({ source: "sync", level: 30, levelAssumed: true });
    const r = account.heroes.find((h) => h.name === "Apocalypse Ravi")!;
    expect(r.artifact).toMatchObject({ name: byCode.efw03.name, level: 0 });
    expect(r.artifact!.levelAssumed).toBeUndefined();
    expect(report.artifacts).toBe(2);
  });
  it("keep a level set by hand on the same artifact", () => {
    const first = mergeScan(null, convertDecoderResponse(raw() as any), byCode).account;
    const v = first.heroes.find((h) => h.name === "Arbiter Vildred")!;
    v.artifact = { ...v.artifact!, level: 22, levelAssumed: undefined, source: undefined };
    const again = mergeScan(first, convertDecoderResponse(raw() as any), byCode).account;
    expect(again.heroes.find((h) => h.name === "Arbiter Vildred")!.artifact!.level).toBe(22);
  });
  it("replace a hand-picked artifact only when the game shows a different one", () => {
    const first = mergeScan(null, convertDecoderResponse(raw() as any), byCode).account;
    const krau = first.heroes.find((h) => h.name === "Krau")!;
    krau.artifact = { name: "Manual Pick", level: 27, atk: 1, hp: 1, def: 0 }; krau.artifactName = "Manual Pick";
    const again = mergeScan(first, convertDecoderResponse(raw() as any), byCode).account;
    expect(again.heroes.find((h) => h.name === "Krau")!.artifactName).toBe("Manual Pick"); // Krau wears nothing in game
    const swapped = mergeScan(again, convertDecoderResponse(raw([{ code: "efk01", g: 5, id: 99, e: 900, p: 5, op: [] }]) as any), byCode).account;
    expect(swapped.heroes.find((h) => h.name === "Krau")!.artifactName).toBe(byCode.efk01.name);
  });
  it("drop an artifact Live Sync had set once the hero no longer wears it", () => {
    const first = mergeScan(null, convertDecoderResponse(raw() as any), byCode).account;
    const bare = { status: "SUCCESS", units, data: [] };
    const after = mergeScan(first, convertDecoderResponse(bare as any), byCode).account;
    expect(after.heroes.find((h) => h.name === "Apocalypse Ravi")!.artifact).toBeUndefined();
  });
});
