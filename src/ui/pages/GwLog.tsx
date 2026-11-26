import React, { useEffect, useState } from "react";
import { useForge } from "../state";
import { calibrate, MIN_RESULTS, winChance, type Calibration } from "../../engine/gwLog";

let cache: Calibration | null = null;
const listeners = new Set<(c: Calibration) => void>();

export function useGwCalibration() {
  const { api } = useForge();
  const [cal, setCal] = useState<Calibration | null>(cache);
  useEffect(() => {
    listeners.add(setCal);
    if (!cache) api.gwResults().then((r: any[]) => { cache = calibrate(r); listeners.forEach((f) => f(cache!)); }).catch(() => {});
    return () => { listeners.delete(setCal); };
  }, []);
  return cal;
}

/** "Won" / "Lost" buttons that log a fight, then a line with the calibrated chance once enough are logged. */
export function GwLogButtons({ team, enemies }: { team: { names: string[]; outlook: number; race?: { firstTurn: number }; kill?: { share: number } }; enemies: string[] }) {
  const { api, toast } = useForge();
  const cal = useGwCalibration();
  const [done, setDone] = useState<boolean | null>(null);
  const log = async (won: boolean) => {
    try {
      const all = await api.gwLog({ at: new Date().toISOString(), team: team.names, enemies, outlook: team.outlook, firstTurn: team.race?.firstTurn, kill: team.kill?.share, won });
      cache = calibrate(all);
      listeners.forEach((f) => f(cache!));
      setDone(won);
    } catch (e: any) { toast(e.message, true); }
  };
  const p = winChance(cal, team.outlook);
  return (
    <span className="row" style={{ gap: 4 }}>
      {done === null
        ? <><button className="small" onClick={() => log(true)}>Won</button><button className="small ghost" onClick={() => log(false)}>Lost</button></>
        : <span className="muted">Logged {done ? "win" : "loss"}</span>}
      <span className="muted" style={{ fontSize: 11 }}>
        {p !== null ? `Your log: ~${Math.round(p * 100)}% at this Outlook` : `${cal?.n ?? 0}/${MIN_RESULTS} logged`}
      </span>
    </span>
  );
}
