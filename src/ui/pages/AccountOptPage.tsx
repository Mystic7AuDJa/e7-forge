import React, { useEffect, useState } from "react";
import { HeroRoster } from "../HeroRoster";
import { useForge } from "../state";
import { Busy, fmt, HeroName, HeroSelect, ItemSummary, NoAccount, Num, Section, Toggle, SlotLabel, SetIcons } from "../components";
import { baseRequest } from "../../engine/recommend";
import type { OptimizeRequest } from "../../engine/types";
import { GEAR_SLOTS } from "../../engine/types";
import { auraBonuses, fmtImprint, teamAuras } from "../../engine/imprint";
import { artifactsByCode, loadRecs, planArtifacts } from "../artifactPlan";
import { ArtifactResult } from "../ArtifactResult";

/** Per-hero stat bounds shown in the Selected heroes table (ER = Effect Resistance). */
const BOUNDS: { k: "spd" | "atk" | "hp" | "def" | "cr" | "cd" | "eff" | "res"; max: boolean; label: string; title: string }[] = [
  { k: "spd", max: false, label: "Min Spd", title: "Minimum Speed" },
  { k: "spd", max: true, label: "Max Spd", title: "Maximum Speed" },
  { k: "atk", max: false, label: "Min Atk", title: "Minimum Attack" },
  { k: "hp", max: false, label: "Min HP", title: "Minimum Health" },
  { k: "def", max: false, label: "Min Def", title: "Minimum Defense" },
  { k: "cr", max: false, label: "Min CR", title: "Minimum Critical Hit Chance" },
  { k: "cr", max: true, label: "Max CR", title: "Maximum Critical Hit Chance (e.g. to stay under 100% on a hero that doesn't need more)" },
  { k: "eff", max: false, label: "Min Eff", title: "Minimum Effectiveness" },
  { k: "eff", max: true, label: "Max Eff", title: "Maximum Effectiveness" },
  { k: "res", max: false, label: "Min ER", title: "Minimum Effect Resistance" },
  { k: "cd", max: false, label: "Min CD", title: "Minimum Critical Hit Damage" },
];

/** Drops cleared bounds so an empty box doesn't count as a limit. */
const bounds = (o?: Record<string, number | undefined>) => {
  const out = Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v != null && !isNaN(v)));
  return Object.keys(out).length ? out : undefined;
};

interface Row { heroId: string; priority: number; request: OptimizeRequest; note: string }

export default function AccountOptPage() {
  const { account, heroById, hd, stats, api, toast, itemById, checked, setChecked, pageArg, settings, setSettings, init, meta } = useForge();
  // On unless turned off; the choice is saved between sessions.
  const useSets = settings.accountUseSets ?? true;
  const useArts = settings.useRecArtifacts ?? true;
  const [busyLabel, setBusyLabel] = useState("Gearing heroes…");
  const [rows, setRows] = useState<Row[]>([]);
  const [objective, setObjective] = useState<"balanced" | "power" | "gs">("balanced");
  const [penalty, setPenalty] = useState(0.02);
  const [takeOutside, setTakeOutside] = useState(false);
  const [useAuras, setUseAuras] = useState(true);
  const [rules, setRules] = useState<{ faster: string; slower: string; margin: number }[]>([]);
  const [rf, setRf] = useState<string | null>(null);
  const [rs, setRs] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);

  // Rows follow the checked heroes (shared with other pages, e.g. PvP "Open in Account-Wide Optimizer").
  useEffect(() => {
    setRows((prev) => {
      const keep = prev.filter((r) => checked.includes(r.heroId));
      const add: Row[] = [];
      for (const id of checked) {
        if (keep.some((r) => r.heroId === id)) continue;
        const h = heroById.get(id); const d = h && hd(h); const s = h && stats(h);
        if (!h || !d || !s) continue;
        const b = baseRequest(h, d, s);
        add.push({ heroId: id, priority: 0, request: { ...b.request, limit: 60 }, note: b.reasons[0] });
      }
      const mins: Record<string, Record<string, number>> = pageArg?.mins ?? {};
      const withMins = (r: Row): Row => mins[r.heroId] ? { ...r, request: { ...r.request, min: { ...r.request.min, ...mins[r.heroId] } }, note: "Breakpoints from the PvE guide applied. " + r.note } : r;
      const all = [...keep, ...add].map(withMins).sort((a, b) => checked.indexOf(a.heroId) - checked.indexOf(b.heroId));
      return all.map((r, i) => ({ ...r, priority: r.priority || Math.max(1, all.length - i) }));
    });
    setRes(null);
  }, [checked, heroById, pageArg]);
  useEffect(() => {
    if (pageArg?.speedOrder?.length) setRules(pageArg.speedOrder);
    if (pageArg?.fromTeam) toast(`Opened with ${pageArg.fromTeam.length} heroes pre-selected${pageArg.speedOrder?.length ? " and their turn order" : ""}`);
  }, [pageArg]);
  if (!account) return <NoAccount />;

  const upd = (i: number, f: (r: Row) => Row) => setRows(rows.map((r, j) => (j === i ? f(r) : r)));

  const teamSized = rows.length >= 2 && rows.length <= 4;
  const members = rows.map((r) => heroById.get(r.heroId)!).filter(Boolean).map((h) => ({ hero: h, hd: hd(h)! })).filter((m) => m.hd);
  const auras = teamSized && useAuras ? teamAuras(members) : [];
  const extra = auraBonuses(auras);

  const run = async () => {
    setBusy(true); setRes(null);
    try {
      let cands = new Map<string, any[]>();
      if (useArts) {
        // One recommended artifact per hero; higher priority picks first so no artifact goes to two heroes.
        setBusyLabel("Finding recommended artifacts…");
        const byCode = artifactsByCode(init.gameData.artifacts);
        const order = [...rows].sort((a, b) => b.priority - a.priority).map((r) => heroById.get(r.heroId)!).filter(Boolean).map((h) => ({ hero: h, hd: hd(h)! })).filter((m) => m.hd);
        const recs = await loadRecs(api, order, meta ?? await api.meta({}).catch(() => null), byCode);
        cands = planArtifacts(order, recs, account, byCode, 1, takeOutside);
      }
      setBusyLabel("Gearing heroes…");
      const out = await api.optimizeAccount({ request: {
        heroes: rows.map((r) => ({ request: { ...r.request, min: bounds(r.request.min), max: bounds(r.request.max), allowEquipped: takeOutside, extraBonuses: auras.length ? extra : undefined, artifactCandidates: cands.get(r.heroId) }, priority: r.priority })),
        objective, movePenalty: penalty, speedOrder: rules, buildsPerHero: 60, useSets,
      } });
      setRes(out);
    } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };

  return (
    <div className="with-roster">
    <HeroRoster mode="multi" checked={checked} onCheck={setChecked} title="Heroes to Gear" height="calc(100vh - 376px)" />
    <div className="stack">
      <div><h1>Account-Wide Optimizer</h1><p className="sub">Gear multiple heroes at once so they don't fight over the same gear. Higher priority wins conflicts; speed rules keep your tuning intact.</p></div>
      <Section title="Selected heroes" right={<span className="muted">Priority decides who wins shared gear</span>}>
        {!rows.length ? <span className="muted">Select heroes on the left to gear them together (e.g. your RTA roster). PvP and PvE pages can pre-select heroes here.</span> : (
          <table className="bounds-table">
            <thead><tr><th>Hero</th><th className="num">Priority</th>{BOUNDS.map((c) => <th key={c.label} className="num" title={c.title}>{c.label}</th>)}<th className="profile-col">Profile</th><th /></tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={r.heroId}>
                <td title={r.note}><span className="row" style={{ gap: 6, flexWrap: "nowrap" }}><HeroName hero={heroById.get(r.heroId)!} /><span className="profile-tip muted">ⓘ</span></span></td>
                <td className="num"><Num value={r.priority} width={60} onChange={(v) => upd(i, (x) => ({ ...x, priority: v ?? 1 }))} /></td>
                {BOUNDS.map(({ k, max: isMax, label }) => {
                  const bag = isMax ? r.request.max ?? {} : r.request.min ?? {};
                  return <td key={label} className={"num compact" + (k === "hp" || k === "atk" ? " wide" : "")}><Num value={bag[k]} width={k === "hp" || k === "atk" ? 64 : 50} onChange={(v) => upd(i, (x) => ({ ...x, request: { ...x.request, [isMax ? "max" : "min"]: { ...(isMax ? x.request.max : x.request.min), [k]: v } } }))} /></td>;
                })}
                <td className="muted profile-col" style={{ whiteSpace: "normal", maxWidth: 240, fontSize: 12 }}>{r.note}</td>
                <td><a onClick={() => setChecked(checked.filter((x) => x !== r.heroId))}>Remove</a></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Section>
      <div className="grid g2">
        <Section title="Objective">
          <div className="col">
            <label className="field">Optimize for
              <select value={objective} onChange={(e) => setObjective(e.target.value as any)}>
                <option value="balanced">Average score (each hero vs. its own best)</option>
                <option value="power">Team power (sum of CP)</option>
                <option value="gs">Average gear score</option>
              </select>
            </label>
            <label className="field">Gear-move penalty (per item pulled from another hero)<Num value={penalty} step={0.01} onChange={(v) => setPenalty(v ?? 0)} /></label>
            <span title="Each hero gets full sets only: one 4-piece plus one 2-piece set, or three 2-piece bonuses. Part of a 4-piece set is never used. A hero gets mixed sets only if its gear can't make any full-set build.">
              <Toggle on={useSets} onChange={(v) => setSettings({ accountUseSets: v })} label="Use sets (full sets only: 4+2 or 2+2+2)" />
            </span>
            <span title="Each hero gets one of the top 5 artifacts for it (Champion+ RTA picks, then the community's top builds) that you own, or the nearest one you own. Its Attack/Health/Defense count toward the build; no artifact goes to two heroes.">
              <Toggle on={useArts} onChange={(v) => setSettings({ useRecArtifacts: v })} label="Use recommended artifacts" />
            </span>
            <Toggle on={takeOutside} onChange={setTakeOutside} label="Allow taking gear from heroes not selected" />
            {teamSized && <Toggle on={useAuras} onChange={setUseAuras} label="Treat as one team: apply Imprint Release from these heroes" />}
            {teamSized && useAuras && <span className="muted" style={{ fontSize: 12 }}>{auras.length
              ? auras.map((a) => `${a.from} ${a.grade}: ${fmtImprint(a.stat, a.label, a.value)} to ${a.positionLabel}${a.position === "all" ? "" : " (not applied; depends on formation)"}`).join(" · ")
              : "None of these heroes has a Release imprint set (Hero Optimizer → Memory Imprint)."}</span>}
          </div>
        </Section>
        <Section title="Preserve speed tuning">
          <div className="row">
            <HeroSelect value={rf} onChange={setRf} placeholder="Faster…" />
            <span className="muted">acts before</span>
            <HeroSelect value={rs} onChange={setRs} placeholder="Slower…" />
            <button className="small" disabled={!rf || !rs || rf === rs} onClick={() => { setRules([...rules, { faster: rf!, slower: rs!, margin: 0.05 }]); setRf(null); setRs(null); }}>Add rule</button>
          </div>
          <div style={{ marginTop: 8 }}>{rules.map((r, i) => (
            <div key={i} className="row"><span>{heroById.get(r.faster)?.name} → {heroById.get(r.slower)?.name}</span>
              <span className="muted">margin</span><Num value={Math.round(r.margin * 100)} width={56} onChange={(v) => setRules(rules.map((x, j) => (j === i ? { ...x, margin: (v ?? 0) / 100 } : x)))} />%
              <a onClick={() => setRules(rules.filter((_, j) => j !== i))}>Remove</a></div>
          ))}</div>
          <p className="muted" style={{ fontSize: 12 }}>5% margin guarantees the order through speed RNG. Use 0% to only require “faster”.</p>
        </Section>
      </div>
      <div className="row">{busy ? <Busy label={busyLabel} /> : <button className="primary" disabled={rows.length < 1} onClick={run}>Gear heroes</button>}</div>
      {res && (
        <Section title="Results" right={<div className="row">
          <span className="pill info">Team score {fmt(res.teamScore, 2)}</span><span className="pill">CP {fmt(res.totalCp)}</span><span className="pill">Avg GS {res.avgGs}</span>
          <span className="pill warn">{res.movedItems} items taken from other heroes</span><span className="muted">{fmt(res.ms / 1000, 1)} s</span>
          <button className="primary small" onClick={async () => { await api.applyBuilds(res.assignments.filter((a: any) => a.build).map((a: any) => a.build)); toast("All builds saved to your plan"); }}>Save all as planned</button>
        </div>}>
          {res.violations.length > 0 && <div className="card" style={{ borderColor: "#6b2f2f", marginBottom: 10 }}>{res.violations.map((v: string, i: number) => <div key={i} style={{ color: "var(--bad)" }}>{v}</div>)}</div>}
          <div className="grid g2">{res.assignments.map((a: any) => {
            const h = heroById.get(a.heroId)!;
            return (
              <div key={a.heroId} className="card" style={{ background: "var(--panel-2)" }}>
                <div className="row" style={{ justifyContent: "space-between" }}><HeroName hero={h} /><span className="pill">{fmt(a.normScore * 100)}% of solo best</span></div>
                {a.note && <p className="muted">{a.note}</p>}
                {a.build ? (
                  <>
                    {a.build.artifact && <ArtifactResult artifact={a.build.artifact} current={h.artifact} />}
                    <div className="mono" style={{ margin: "8px 0" }}>Spd {a.build.stats.spd} · Atk {fmt(a.build.stats.atk)} · HP {fmt(a.build.stats.hp)} · Def {fmt(a.build.stats.def)} · CR {a.build.stats.cr} · CD {a.build.stats.cd} · Eff {a.build.stats.eff} · Res {a.build.stats.res}</div>
                    <table><tbody>{GEAR_SLOTS.map((s) => {
                      const id = a.build.items[s]; const mv = a.movedIn.find((m: any) => m.itemId === id && m.fromHeroId);
                      return <tr key={s}><td className="muted"><SlotLabel slot={s} /></td><td><ItemSummary item={itemById.get(id)} />{mv && <span className="pill warn" style={{ marginLeft: 6 }}>from {heroById.get(mv.fromHeroId)?.name}</span>}</td></tr>;
                    })}</tbody></table>
                  </>
                ) : <span style={{ color: "var(--bad)" }}>No valid build</span>}
              </div>
            );
          })}</div>
        </Section>
      )}
    </div>
    </div>
  );
}
