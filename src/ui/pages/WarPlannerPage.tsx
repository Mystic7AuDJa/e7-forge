import React, { useMemo, useState } from "react";
import { useForge } from "../state";
import { Busy, HeroIcon, HeroSelect, NoAccount, pct, Section } from "../components";
import { GW_BANDS } from "../../engine/counters";
import { buildDraftData, pairPrior } from "../../engine/draft";
import { communityFor } from "./CountersPage";
import { useMeta } from "./metaShared";
import { GwLogButtons } from "./GwLog";

const EMPTY = () => ({ label: "", heroes: ["", "", ""] });

export default function WarPlannerPage() {
  const { account, api, toast, init, heroById } = useForge();
  const { meta } = useMeta();
  const [defs, setDefs] = useState([{ label: "Tower 1", heroes: ["", "", ""] }, { label: "Tower 2", heroes: ["", "", ""] }]);
  const [tier, setTier] = useState("Mid ranks");
  const [locked, setLocked] = useState<Record<number, string[]>>({});
  const [busy, setBusy] = useState("");
  const [res, setRes] = useState<any>(null);
  const [gear, setGear] = useState<any>(null);
  const names = useMemo(() => Object.keys(init.gameData.herodata).sort(), [init.gameData.herodata]);
  const nameSet = useMemo(() => new Set(names), [names]);
  const pairs = useMemo(() => (meta?.analyzer ? pairPrior(buildDraftData(meta.analyzer, meta.week, meta.tiers)) : undefined), [meta]);
  if (!account) return <NoAccount />;

  const ready = defs.filter((d) => d.heroes.every((h) => nameSet.has(h)));
  const set = (i: number, fn: (d: { label: string; heroes: string[] }) => void) => setDefs(defs.map((d, k) => { if (k !== i) return d; const c = { ...d, heroes: [...d.heroes] }; fn(c); return c; }));

  const plan = async () => {
    if (!ready.length) { toast("Enter all 3 heroes of at least one defense (names from the list).", true); return; }
    setRes(null); setGear(null);
    const band = GW_BANDS[tier];
    setBusy("Pulling community builds for the enemy defenses…");
    const builds = new Map<string, any[]>();
    await Promise.all([...new Set(ready.flatMap((d) => d.heroes))].map(async (n) => {
      try { builds.set(n, (await api.community({ hero: n })).builds); } catch { builds.set(n, []); }
    }));
    const defenses = ready.map((d, i) => ({ label: d.label || `Defense ${i + 1}`, enemies: d.heroes.map((n) => ({ name: n, band, builds: builds.get(n) ?? [] })) }));
    const lockByReady = Object.fromEntries(ready.map((d, i) => [i, locked[defs.indexOf(d)] ?? []]).filter(([, v]) => (v as string[]).length));
    setBusy("Finding one team per defense with no hero used twice…");
    try { setRes(await api.warPlan({ defenses, locked: lockByReady, pairs, rng: 0.05 })); }
    catch (e: any) { toast(e.message, true); } finally { setBusy(""); }
  };

  const planGear = async () => {
    const teams = res.rows.filter((r: any) => r.team).map((r: any) => r.team.heroIds);
    setBusy("Pulling community top 1% stat lines for every team…");
    try {
      const community = await communityFor(api, teams.flat().map((id: string) => heroById.get(id)!).filter(Boolean));
      setBusy("Solving gear for all teams together…");
      setGear(await api.warGear({ teams, community, allowEquipped: true }));
    } catch (e: any) { toast(e.message, true); } finally { setBusy(""); }
  };

  return (
    <div className="stack">
      <div>
        <h1>Guild War Planner</h1>
        <p className="sub">Enter the enemy defenses you plan to hit. Each gets a counter team from your roster, with no hero used twice, and the gear for all teams is solved together so no two teams need the same item. Gear aims at the community top 1% stat lines (RTA stat lines).</p>
      </div>

      <Section title="Enemy defenses" right={<div className="row">
        <label className="field">Bracket<select value={tier} onChange={(e) => setTier(e.target.value)}>{Object.keys(GW_BANDS).map((k) => <option key={k}>{k}</option>)}</select></label>
        <button className="small" onClick={() => setDefs([...defs, { ...EMPTY(), label: `Tower ${defs.length + 1}` }])} disabled={defs.length >= 10}>Add defense</button>
      </div>}>
        <datalist id="war-heroes">{names.map((n) => <option key={n} value={n} />)}</datalist>
        {defs.map((d, i) => (
          <div key={i} className="row" style={{ marginBottom: 8, alignItems: "end" }}>
            <label className="field">Name<input value={d.label} style={{ width: 110 }} onChange={(e) => set(i, (c) => { c.label = e.target.value; })} /></label>
            {d.heroes.map((h, k) => (
              <label key={k} className="field">{nameSet.has(h) ? <span className="hero-cell"><HeroIcon name={h} /></span> : `Hero ${k + 1}`}
                <input list="war-heroes" placeholder="Type a hero…" value={h} onChange={(e) => set(i, (c) => { c.heroes[k] = e.target.value; })} />
              </label>
            ))}
            <label className="field">Lock one of yours<HeroSelect value={null} placeholder="Optional…" onChange={(id) => setLocked({ ...locked, [i]: [...new Set([...(locked[i] ?? []), id])].slice(0, 2) })} /></label>
            {(locked[i] ?? []).map((id) => <span key={id} className="tag">{heroById.get(id)?.name} <a onClick={() => setLocked({ ...locked, [i]: locked[i].filter((x) => x !== id) })}>×</a></span>)}
            <button className="small ghost" onClick={() => setDefs(defs.filter((_, k) => k !== i))} disabled={defs.length <= 1}>Remove</button>
          </div>
        ))}
        <div className="row">{busy ? <Busy label={busy} /> : <button className="primary" onClick={plan}>Plan the war</button>}</div>
      </Section>

      {res && (
        <Section title={`Plan: ${res.rows.filter((r: any) => r.team).length} of ${res.rows.length} defenses covered`} right={res.rows.some((r: any) => r.team) && !busy && <button className="small primary" onClick={planGear}>Plan gear for all teams</button>}>
          <table>
            <thead><tr><th>Defense</th><th>Your team</th><th className="num">Outlook</th><th className="num">First turn</th><th className="num">First rotation</th><th>Not answered</th><th>Result</th></tr></thead>
            <tbody>{res.rows.map((r: any, i: number) => (
              <tr key={i}>
                <td>{r.label}</td>
                <td>{r.team ? r.team.names.join(", ") : <span className="muted">No team left without reusing a hero</span>}</td>
                <td className="num">{r.team ? `${r.team.outlook}/100` : "—"}</td>
                <td className="num">{r.team ? pct(r.team.race.firstTurn) : "—"}</td>
                <td className="num">{r.team ? pct(r.team.kill.share) : "—"}</td>
                <td className="muted" style={{ fontSize: 12 }}>{r.team?.unanswered.join("; ") || "—"}</td>
                <td>{r.team && <GwLogButtons team={r.team} enemies={ready[i]?.heroes ?? []} />}</td>
              </tr>
            ))}</tbody>
          </table>
          <p className="muted" style={{ fontSize: 12 }}>Outlook is an estimate from threat coverage, first-turn odds, gear against the band, elements and first-rotation damage, not a win rate. Bench: {res.unused.slice(0, 10).join(", ") || "none"}.</p>
        </Section>
      )}

      {gear && (
        <Section title="Gear for all teams" right={<button className="small primary" onClick={async () => { await api.applyBuilds(gear.account.assignments.filter((a: any) => a.build).map((a: any) => a.build)); toast("War builds saved to your plan"); }}>Save all as planned</button>}>
          <table>
            <thead><tr><th>Hero</th><th className="num">Spd</th><th className="num">CR</th><th className="num">CD</th><th className="num">Eff</th><th className="num">Res</th><th>Note</th></tr></thead>
            <tbody>{gear.account.assignments.map((a: any) => (
              <tr key={a.heroId}>
                <td>{heroById.get(a.heroId)?.name}</td>
                {a.build ? <><td className="num">{a.build.stats.spd}</td><td className="num">{a.build.stats.cr}</td><td className="num">{a.build.stats.cd}</td><td className="num">{a.build.stats.eff}</td><td className="num">{a.build.stats.res}</td></>
                  : <td colSpan={5} className="muted">No build</td>}
                <td className="muted" style={{ fontSize: 12 }}>{a.note ?? ""}</td>
              </tr>
            ))}</tbody>
          </table>
          {gear.formations.some((f: any[]) => f.length) && <p className="muted">Formations for imprint auras: {gear.formations.filter((f: any[]) => f.length).map((f: any[]) => f.map((x) => `${x.name} ${x.slot}`).join(", ")).join(" · ")}.</p>}
        </Section>
      )}
    </div>
  );
}
