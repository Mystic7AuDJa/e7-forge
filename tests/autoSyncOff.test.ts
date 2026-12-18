import { describe, expect, it } from "vitest";
import { CaptureService } from "../electron/capture";
import { EMPTY_AUTO_LIMIT } from "../src/engine/scan";

// A CaptureService with the sniffer and decoder stubbed: FLUSH returns one buffer, the decoder returns `next()`.
function service(next: () => any) {
  const settings: any = { autoSync: true, decoderUrl: "x", minEnhance: 0, minStars: 5, autoOffMinutes: 0 };
  const svc = new CaptureService("none.py", () => settings);
  const s = svc as any;
  s.child = { stdin: { write: (line: string) => { if (line.startsWith("FLUSH")) setTimeout(() => s.onLine(JSON.stringify({ type: "buffers", data: ["ab".repeat(600)] })), 0); } } };
  s.decoder = { select: (b: string[]) => b, decode: async () => next(), lastExchange: Date.now(), open: true, requests: 0, close() {} };
  const events: string[] = [];
  svc.on("autoSyncOff", () => events.push("off"));
  svc.on("scan", () => events.push("scan"));
  return { svc, events };
}
const empty = (): any => ({ status: "SUCCESS", data: [], units: [] });
const withHero = () => ({ status: "SUCCESS", data: [], units: [[{ id: 1, name: "Krau", g: 6 }]] });

describe("Auto-sync turns itself off after empty auto-syncs", () => {
  it(`fires once after ${EMPTY_AUTO_LIMIT} empty auto-syncs in a row`, async () => {
    expect(EMPTY_AUTO_LIMIT).toBe(2);
    const { svc, events } = service(empty);
    await svc.sync("auto");
    expect(events).toEqual([]);
    await svc.sync("auto");
    expect(events).toEqual(["off"]);
  });
  it("a sync that finds data resets the count", async () => {
    let r = empty;
    const { svc, events } = service(() => r());
    await svc.sync("auto");
    r = withHero; await svc.sync("auto");
    r = empty; await svc.sync("auto");
    expect(events).toEqual(["scan"]);
    await svc.sync("auto");
    expect(events).toEqual(["scan", "off"]);
  });
  it("manual syncs don't count, and turning Auto-sync back on starts from zero", async () => {
    const { svc, events } = service(empty);
    await svc.sync("manual"); await svc.sync("manual");
    expect(events).toEqual([]);
    await svc.sync("auto");
    svc.resetEmptyAuto();
    await svc.sync("auto");
    expect(events).toEqual([]);
    await svc.sync("auto");
    expect(events).toEqual(["off"]);
  });
});
