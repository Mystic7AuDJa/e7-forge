import React, { useMemo, useState } from "react";
import { useForge } from "../state";
import { Busy, fmt, HeroIcon, HeroSelect, NoAccount, Pager, Section, Tabs, Toggle, usePaged, useTab } from "../components";
import { dissolveDefenseTeam, lockedHeroIds, removeDefenseHero, setDefenseTeam, type DefenseTeam } from "../../engine/defenseTeams";
import { buildMeta, PVP_SIZE, suggestPvp, tierWeight, type PvpMode, type PvpTeam, type TeamStyle } from "../../engine/meta";
import { ImprintAuras, OpenInAccountOpt, TeamHeroes, useCandidates, useMeta, useOwnedByName } from "./metaShared";
import { buildDraftData } from "../../engine/draft";
import { DraftAssistant } from "./DraftAssistant";

const INFO: Record<PvpMode, { title: string; sub: string }> = {
  arena_def: {
    title: "Arena Defense",
    sub: "Four-hero defenses built from heroes you own. Most arena attacks are cleaves (fast AoE burst), so the score rewards tools that stop them: counter, immortality, barriers, revive, skill nullifier, provoke and turn-gauge reduction.",
  },
  rta: {
    title: "RTA Draft",
    sub: "A live draft assistant and five-hero draft cores from your roster, scored on top-player results (win rates, proven pairs and trios), what Champion+ players pick by slot, and your gear.",
  },
  gw_off: {
    title: "Guild War Offense",
    sub: "Three-hero attack teams. When you have the heroes for a cleave, pure sustain supports (Tamarinne-type healers) are left out; otherwise it builds bruiser teams that win longer fights.",
  },
  gw_def: {
    title: "Guild War Defense",
    sub: "Three-hero defenses focused on surviving and punishing cleave attacks: counters, immortality, barriers, revive, nullifiers, provoke and turn-gauge reduction.",
  },
};

export const ArenaDefensePage = () => <PvpPage mode="arena_def" />;
export const RtaDraftPage = () => <PvpPage mode="rta" />;
export const GwOffensePage = () => <PvpPage mode="gw_off" />;
export const GwDefensePage = () => <PvpPage mode="gw_def" />;

type PvpTab = "draft" | "teams" | "pool";
const POOL_ROWS = 12;
const CARDS_PER_PAGE = 3;

function PvpPage({ mode }: { mode: PvpMode }) {
  const { account, db, heroById, settings, setSettings } = useForge();
  const { meta, metaBusy, loadMeta } = useMeta();
  const cands = useCandidates();
  const owned = useOwnedByName(cands);
  const [style, setStyle] = useState<TeamStyle>("auto");
  const [must, setMust] = useState<string[]>([]);
  const [ownedOnly, setOwnedOnly] = useState(false);
  const tabs: { id: PvpTab; label: string }[] = mode === "rta"
    ? [{ id: "draft", label: "Live draft" }, { id: "teams", label: "Draft cores" }, { id: "pool", label: "Hero pool" }]
    : [{ id: "teams", label: "Teams" }, { id: "pool", label: "Hero pool" }];
  const [tab, setTab] = useTab<PvpTab>("pvp-" + mode, tabs.map((t) => t.id), tabs[0].id);
  const defense = mode === "gw_def" ? settings.gwDefTeams ?? [] : [];
  const locked = useMemo(() => [...lockedHeroIds(defense)], [defense]);
  const mustFree = must.filter((id) => !locked.includes(id));
  const draft = useMemo(() => (meta ? buildDraftData(meta.analyzer, meta.week, meta.tiers) : null), [meta]);
  const metaMap = useMemo(() => (meta ? buildMeta(meta.tiers, "rta", meta.rta, db, draft) : null), [meta, db, draft]);
  const result = useMemo(() => (metaMap && cands.length ? suggestPvp(cands, metaMap, mode, { style, mustInclude: mustFree, exclude: locked, top: 6, draft }) : null),
    [metaMap, cands, mode, style, mustFree.join(), locked.join(), draft]);
  const pool = metaMap ? [...metaMap.values()].filter((m) => m.meta && db.has(m.name)).sort((a, b) => b.score - a.score) : [];
  const ownedPool = pool.filter((m) => owned.has(m.name));
  const poolPage = usePaged((ownedOnly ? ownedPool : pool).slice(0, 60), POOL_ROWS);
  const teamPage = usePaged(result?.teams ?? [], CARDS_PER_PAGE);
  if (!account) return <NoAccount />;
  const info = INFO[mode];
  const saveDefense = (next: DefenseTeam[]) => setSettings({ gwDefTeams: next });

  return (
    <div className="stack">
      <div><h1>{info.title}</h1><p className="sub">{info.sub}</p></div>

      {!meta ? <Busy label="Loading tier lists and RTA rates…" /> : <>
        <div className="row">
          <Tabs tabs={tabs} value={tab} onChange={setTab} />
          {mode === "gw_off" && tab === "teams" && (
            <select value={style} onChange={(e) => setStyle(e.target.value as TeamStyle)}>
              <option value="auto">Style: auto (cleave if viable)</option>
              <option value="cleave">Style: cleave</option>
              <option value="bruiser">Style: bruiser</option>
            </select>
          )}
          {tab === "teams" && <>
            <HeroSelect value={null} onChange={(id) => setMust([...new Set([...must, id])].slice(0, PVP_SIZE[mode] - 1))} placeholder="Must include…" exclude={locked} />
            {mustFree.map((id) => <span key={id} className="tag">{heroById.get(id)?.name} <a onClick={() => setMust(must.filter((x) => x !== id))}>×</a></span>)}
          </>}
          {tab === "pool" && <Toggle on={ownedOnly} onChange={setOwnedOnly} label="Owned only" />}
          <span style={{ flex: 1 }} />
          <span className="muted">You own {ownedPool.length} of {pool.length} heroes in the top-player pool</span>
          {metaBusy ? <Busy label="Refreshing…" /> : <button className="small" onClick={() => loadMeta(true)}>Refresh</button>}
        </div>

        {(() => {
          const created = meta.tiers?.rta?.created;
          const { weight } = tierWeight(created);
          return weight < 1 ? <div className="reason" style={{ borderColor: "var(--warn)" }}>The bundled tier list is from {created} (epic7db), so heroes released or rebalanced since are missing or out of date. It counts at {Math.round(weight * 100)}% weight; top-player RTA data, when loaded, takes over.</div> : null;
        })()}

        {mode === "gw_off" && tab === "teams" && result && (
          <div className="muted">
            {result.cleaveViable ? "Your roster can field a cleave (two or more AoE damage dealers plus an enabler)." : "Your roster can't field a full cleave yet, so bruiser teams are shown."}
            {result.style === "cleave" && result.excluded.length > 0 && <> Left out as pure sustain: {result.excluded.slice(0, 8).join(", ")}{result.excluded.length > 8 ? "…" : ""}.</>}
          </div>
        )}

        {tab === "draft" && draft && <DraftAssistant cands={cands} data={draft} />}

        {tab === "teams" && <>
          {mode === "gw_def" && <DefenseTeams teams={defense} onChange={saveDefense} />}
          <Section title={mode === "rta" ? "Draft cores you can field" : "Teams you can field"} right={<span className="row" style={{ gap: 10 }}>
            <Pager paged={teamPage} noun="teams" />
            <span className="muted" style={{ fontSize: 12 }}>Open a team in the Account-Wide Optimizer with its heroes pre-selected</span>
          </span>}>
            {!result?.teams.length
              ? <span className="muted">{mode === "gw_def" && locked.length ? "Every geared hero you have left is already on a defense team. Remove a hero or dissolve a team to see more suggestions." : "Not enough geared heroes to build a team."}</span>
              : <div className="grid g3">{teamPage.rows.map((t, i) => (
                <PvpTeamCard key={t.heroIds.join()} rank={teamPage.page * CARDS_PER_PAGE + i + 1} team={t} mode={mode} metaMap={metaMap!}
                  onSet={mode === "gw_def" ? () => saveDefense(setDefenseTeam(defense, t.heroIds)) : undefined} />
              ))}</div>}
          </Section>
        </>}

        {tab === "pool" && (
          <Section title="Top-player hero pool" right={<Pager paged={poolPage} noun="heroes" />}>
            <table>
              <thead><tr><th>Hero</th><th>Tier</th><th className="num">Top-player win %</th><th className="num">Top-player games</th><th className="num">Pick/ban %</th><th className="num">RTA pick %</th><th className="num">RTA win %</th><th className="num">Pre-ban %</th><th className="num">Meta score</th><th>Yours</th><th className="num">Your GS</th></tr></thead>
              <tbody>{poolPage.rows.map((m) => {
                const c = owned.get(m.name);
                return (
                  <tr key={m.name} className={c ? "" : "dim"}>
                    <td><span className="row" style={{ gap: 6 }}><HeroIcon name={m.name} />{m.name}</span></td>
                    <td>{m.tier ? <span className={"tierchip t" + m.tier}>{m.tier}</span> : <span className="muted">—</span>}</td>
                    <td className="num">{m.topWin != null ? fmt(m.topWin, 1) : "—"}</td>
                    <td className="num">{m.topGames != null ? fmt(m.topGames) : "—"}</td>
                    <td className="num">{m.topPickBan != null ? fmt(m.topPickBan, 1) : "—"}</td>
                    <td className="num">{m.rtaPick != null ? fmt(m.rtaPick, 1) : "—"}</td>
                    <td className="num">{m.rtaWin != null ? fmt(m.rtaWin, 1) : "—"}</td>
                    <td className="num">{m.rtaPreban != null ? fmt(m.rtaPreban, 1) : "—"}</td>
                    <td className="num">{fmt(m.score, 1)}</td>
                    <td>{c ? <span className="ok">✓ owned</span> : <span className="muted">not owned</span>}</td>
                    <td className="num">{c ? fmt(c.current.gs) : ""}</td>
                  </tr>
                );
              })}</tbody>
            </table>
            <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>Top-player columns: season totals from E7 Analyzer; win rates are from the tracked top player's side, so compare heroes with each other rather than with 50%. RTA pick, win and pre-ban rates are per game at Champion and above, and are only available for the 20 most-picked heroes. Pre-ban rate is per side, so ~50% means one of the two players bans it in about half of games.</p>
          </Section>
        )}
      </>}
    </div>
  );
}

/** Guild War defense teams you've set: their heroes stay out of the suggestions until removed or the team is dissolved. */
function DefenseTeams({ teams, onChange }: { teams: DefenseTeam[]; onChange: (t: DefenseTeam[]) => void }) {
  const { heroById } = useForge();
  return (
    <Section title={`Your defense teams (${teams.length})`} right={teams.length > 0 && <span className="muted" style={{ fontSize: 12 }}>Their heroes are left out of the suggestions below</span>}>
      {!teams.length ? <span className="muted">Press <b>Set team</b> on a suggestion to commit it. Its heroes then leave the suggestions until you remove them here or dissolve the team.</span> : (
        <div className="defense-teams">{teams.map((t, i) => (
          <div key={t.id} className="defense-team">
            <b className="muted">Team {i + 1}</b>
            {t.heroIds.map((id) => {
              const h = heroById.get(id);
              return (
                <span key={id} className="tag" title={h ? undefined : "This hero is no longer in your account"}>
                  {h && <HeroIcon name={h.dataKey || h.name} />}{h?.name ?? "Missing hero"}
                  <a title="Remove from team" aria-label={`Remove ${h?.name ?? "hero"}`} onClick={() => onChange(removeDefenseHero(teams, t.id, id))}>×</a>
                </span>
              );
            })}
            <button className="small ghost" onClick={() => onChange(dissolveDefenseTeam(teams, t.id))}>Dissolve</button>
          </div>
        ))}</div>
      )}
    </Section>
  );
}

function PvpTeamCard({ rank, team, mode, metaMap, onSet }: { rank: number; team: PvpTeam; mode: PvpMode; metaMap: ReturnType<typeof buildMeta>; onSet?: () => void }) {
  const { heroById } = useForge();
  return (
    <div className="card" style={{ background: "var(--panel-2)" }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b>#{rank} · {team.style === "draft" ? "Draft core" : team.style[0].toUpperCase() + team.style.slice(1)}</b>
        <span className="muted">fit {fmt(team.score, 0)} · meta {fmt(team.metaAvg, 1)} · geared {fmt(team.readiness * 100, 0)}%</span>
      </div>
      <TeamHeroes heroes={team.heroIds.map((id, i) => {
        const h = heroById.get(id)!; const m = metaMap.get(h.dataKey || h.name);
        return { hero: h, name: h.name, note: [team.tiers[i] && `Tier ${team.tiers[i]}`, m?.topWin != null && `${fmt(m.topWin, 1)}% top-player win`, m?.rtaPick != null && `${fmt(m.rtaPick, 1)}% RTA picks`].filter(Boolean).join(" · ") };
      })} />
      <ImprintAuras ids={team.heroIds} />
      <ul className="reasons">{team.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
      {team.warnings.length > 0 && <ul className="warnings">{team.warnings.map((r, i) => <li key={i}>{r}</li>)}</ul>}
      {mode === "rta" && <p className="muted" style={{ fontSize: 12 }}>In draft you pick five and play four. Treat this as a core to build around; expect at least one to be banned.</p>}
      <div className="row" style={{ justifyContent: "flex-end" }}>
        {onSet && <button className="small" onClick={onSet} title="Commit this team; its heroes leave the suggestions">Set team</button>}
        <OpenInAccountOpt ids={team.heroIds} />
      </div>
    </div>
  );
}
