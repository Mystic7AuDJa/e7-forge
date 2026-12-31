import React, { useMemo, useState } from "react";
import { useForge } from "../state";
import { Busy, fmt, HeroSelect, NoAccount, Pager, Section, Tabs, usePaged, useTab } from "../components";
import { buildTeams, normElement, type TeamCandidate } from "../../engine/teams";
import { ELEMENTS, ELEMENT_LABEL } from "../../engine/elements";
import { campTeams, type CampTeam } from "../../engine/camping";
import { ImprintAuras, OpenInAccountOpt, TeamHeroes, useCandidates, useMeta, useOwnedByName } from "./metaShared";
import { classLabel, elementLabel, tagLabel, tagList } from "../../engine/labels";
import { DEFAULT_PVE_SPEED_GAP, pveSpeedPlan, type PveSpeedPlan } from "../../engine/speedtune";

interface Mech { text: string; source?: string; date?: string; confidence?: string }
interface Bp { stat: string; op: string; value: number; appliesTo: string; required: boolean; note?: string; source?: string; date?: string; confidence?: string; /** Only checked on these teams (by name). */ onlyTeams?: string[] }
interface PresetHero { name: string; role: string; alternatives?: string[] }
interface PresetTeam { name: string; heroes: PresetHero[]; source?: string; date?: string; confidence?: string; notes?: string; difficulty?: string; /** Hunt difficulties the guide wrote it for; none means an older stage 13 guide. */ tiers?: string[] }
interface Encounter { id?: string; name?: string; boss?: string; tiers?: string[]; drops?: string[]; element?: { value: string | null; confidence?: string; note?: string }; advantage?: string | null; needTags?: string[]; mechanics?: Mech[]; breakpoints?: Bp[]; relative?: any[]; thresholds?: Mech[]; teams?: PresetTeam[] }

// Preset data keeps notes about where each line came from (shown on App Info).
// Pages show only the game advice, so sentences about sources are dropped here.
const META_RE = /\b(bluestacks|game8|reddit|epic7db|ludo(\.guide)?|sourced?|unsourced|inferred|not stated|cites|contradicts?|conflict(ing)?|low reliability|legacy|encoded)\b/i;
function clean(text?: string) {
  if (!text) return "";
  const parts = text.match(/[^.!?]+[.!?]*(\s+|$)/g) ?? [text];
  // A note that opens with a source remark is about the source as a whole.
  if (META_RE.test(parts[0])) return "";
  return parts.filter((x) => !META_RE.test(x)).join("").replace(/>=/g, "≥").trim();
}

const STAT_LABEL: Record<string, string> = { spd: "Speed", eff: "Effectiveness", res: "Effect Resistance", cr: "Crit Chance", cd: "Crit Damage", hp: "HP", atk: "Attack", def: "Defense" };
const slotRole = (r: string) => (r === "dps" ? "DPS" : r === "aoe_dps" ? "AoE DPS" : r.charAt(0).toUpperCase() + r.slice(1).replace(/_/g, " "));
const TIER_LABEL: Record<string, string> = { hell: "Hell", otherworld: "Otherworld" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "For Hell and Otherworld · guide from Oct 2026", so old and new guides are easy to tell apart. */
export function guideWhen(t: { tiers?: string[]; date?: string }) {
  const m = /^(\d{4})-(\d{2})/.exec(t.date ?? "");
  const when = m ? `guide from ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
  const forTiers = t.tiers?.length ? `For ${t.tiers.map((x) => TIER_LABEL[x] ?? x).join(" and ")}` : "";
  return [forTiers, forTiers ? when : when && when.charAt(0).toUpperCase() + when.slice(1)].filter(Boolean).join(" · ");
}
const DEBUFF_ROLES = ["debuffer", "def_breaker", "def breaker", "dispel", "dps/dispel"];

function ElementLine({ e }: { e: Encounter }) {
  const el = e.element;
  return (
    <div className="row" style={{ gap: 14 }}>
      <span>Boss element: <b>{elementLabel(el?.value) || "Unknown"}</b></span>
      <span>Bring: <b>{elementLabel(e.advantage) || "Any"}</b></span>
      {e.boss && <span>Boss: <b>{e.boss}</b></span>}
      {!!e.drops?.length && <span>Drops: {e.drops.map((s) => <span key={s} className="tag">{s}</span>)}</span>}
      {!!e.needTags?.length && <span>Needs: {e.needTags.map((t) => <span key={t} className="tag">{tagLabel(t)}</span>)}</span>}
    </div>
  );
}

function Mechanics({ items, title = "Mechanics" }: { items?: Mech[]; title?: string }) {
  const lines = (items ?? []).map((m) => clean(m.text)).filter(Boolean);
  if (!lines.length) return null;
  return (
    <div>
      <h3>{title}</h3>
      <ul className="mech">{lines.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  );
}

/** Resolves a guide slot to your best owned hero (main pick first, then alternatives). */
function resolveSlot(slot: PresetHero, owned: Map<string, TeamCandidate>, used: Set<string>) {
  for (const n of [slot.name, ...(slot.alternatives ?? [])]) {
    const c = owned.get(n);
    if (c && !used.has(c.hero.id)) return { c, alt: n !== slot.name ? n : undefined };
  }
  return null;
}

function bpTargets(bp: Bp, members: { c?: TeamCandidate; slot: PresetHero }[]) {
  const a = bp.appliesTo;
  if (a === "team") return members;
  if (a === "debuffers") return members.filter((m) => DEBUFF_ROLES.includes(m.slot.role) || m.c?.archetype === "debuffer");
  if (a === "healers") return members.filter((m) => m.slot.role === "healer" || m.c?.hd.tags.includes("heal"));
  return members.filter((m) => m.slot.name === a || m.c?.hero.name === a || m.slot.alternatives?.includes(a));
}

function useSpeedPlan(members: { c: TeamCandidate; role?: string }[], on: boolean): PveSpeedPlan | null {
  const { settings } = useForge();
  const gap = settings.pveSpeedGap ?? DEFAULT_PVE_SPEED_GAP;
  if (!on || gap <= 0 || members.length < 2) return null;
  return pveSpeedPlan(members.map(({ c, role }) => ({ id: c.hero.id, name: c.hero.name, tags: c.hd.tags, archetype: c.archetype, role })), gap);
}

/** "Turn order: Ran → Tamarinne → Ken, 15% apart", with whether today's gear already holds it. */
function TurnOrder({ plan, spd }: { plan: PveSpeedPlan | null; spd: Map<string, number> }) {
  if (!plan?.rules.length) return null;
  const gap = Math.round(plan.rules[0].margin * 100);
  const holds = plan.rules.every((r) => (spd.get(r.faster) ?? 0) >= (spd.get(r.slower) ?? 0) * (1 + r.margin));
  return (
    <div className="muted" style={{ fontSize: 12, margin: "4px 0" }}>
      Turn order: {plan.groups.map((g) => g.map((m) => m.name).join(" / ")).join(" → ")}, each step {gap}% faster than the next.{" "}
      <span className={holds ? "ok" : "warn"}>{holds ? "Your current gear already holds it." : "Your current gear doesn't yet, and the Account-Wide Optimizer button gears for it."}</span>
    </div>
  );
}

function PresetTeamCard({ t, n, owned, bps, speedTune, older }: { t: PresetTeam; n: number; owned: Map<string, TeamCandidate>; bps: Bp[]; speedTune?: boolean; older?: boolean }) {
  const used = new Set<string>();
  const members = t.heroes.map((slot) => { const r = resolveSlot(slot, owned, used); if (r) used.add(r.c.hero.id); return { slot, c: r?.c, alt: r?.alt }; });
  const have = members.filter((m) => m.c).length;
  const checks: { label: string; ok: boolean; required: boolean; heroId: string; stat: string; value: number }[] = [];
  const mins: Record<string, Record<string, number>> = {};
  for (const bp of bps) {
    if (bp.op !== ">=" || (bp.onlyTeams && !bp.onlyTeams.includes(t.name))) continue;
    for (const m of bpTargets(bp, members)) {
      if (!m.c) continue;
      const cur = (m.c.current as any)[bp.stat] ?? 0;
      checks.push({ label: `${m.c.hero.name} ${STAT_LABEL[bp.stat] ?? bp.stat} ${cur} / ${bp.value}`, ok: cur >= bp.value, required: bp.required, heroId: m.c.hero.id, stat: bp.stat, value: bp.value });
      if (bp.required) mins[m.c.hero.id] = { ...mins[m.c.hero.id], [bp.stat]: Math.max(bp.value, mins[m.c.hero.id]?.[bp.stat] ?? 0) };
    }
  }
  const ids = members.filter((m) => m.c).map((m) => m.c!.hero.id);
  const plan = useSpeedPlan(members.filter((m) => m.c).map((m) => ({ c: m.c!, role: m.slot.role })), !!speedTune);
  return (
    <div className="card" style={{ background: "var(--panel-2)" }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b>Team {n}{t.difficulty ? ` · ${t.difficulty === "hell" ? "Hell" : "Normal"}` : ""}{clean(t.name) ? ` · ${clean(t.name)}` : ""}</b>
        <span className={have === members.length ? "ok" : "muted"}>{have === members.length ? "You can run this" : `You have ${have} of ${members.length}`}</span>
      </div>
      <TeamHeroes heroes={members.map((m) => ({
        name: m.c ? m.c.hero.name : m.slot.name, missing: !m.c,
        note: [m.slot.role !== "option" && slotRole(m.slot.role), m.alt && `in place of ${m.slot.name}`, !m.c && m.slot.alternatives?.length && `Alt: ${m.slot.alternatives.join(", ")}`, m.c && `${m.c.current.spd} Spd`].filter(Boolean).join(" · "),
      }))} />
      <ImprintAuras ids={ids} />
      <TurnOrder plan={plan} spd={new Map(members.filter((m) => m.c).map((m) => [m.c!.hero.id, m.c!.current.spd]))} />
      {checks.length > 0 && (
        <ul className="bpchecks">{checks.map((c, i) => <li key={i} className={c.ok ? "ok" : c.required ? "bad" : "warn"}>{c.ok ? "✓" : "✗"} {c.label}{c.required ? "" : " (optional)"}</li>)}</ul>
      )}
      {clean(t.notes) && <p className="muted" style={{ fontSize: 12 }}>{clean(t.notes)}</p>}
      {(older || guideWhen(t)) && <p className="muted" style={{ fontSize: 11, margin: 0 }}>{[older && "Older stage 13 guide", guideWhen(t)].filter(Boolean).join(" · ")}</p>}
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span />
        <OpenInAccountOpt ids={ids} mins={Object.keys(mins).length ? mins : undefined} speedOrder={plan?.rules} label={Object.keys(mins).length ? "Gear to breakpoints in Account-Wide Optimizer" : undefined} />
      </div>
    </div>
  );
}

function BuiltTeam({ t, i, need, speedTune }: { t: ReturnType<typeof buildTeams>[number]; i: number; need?: string[]; speedTune?: boolean }) {
  const { heroById } = useForge();
  const tags = new Set(t.members.flatMap((m) => m.hd.tags));
  const missing = (need ?? []).filter((x) => !tags.has(x));
  const plan = useSpeedPlan(t.members.map((c) => ({ c })), !!speedTune);
  return (
    <div className="card" style={{ background: "var(--panel-2)" }}>
      <div className="row" style={{ justifyContent: "space-between" }}><b>#{i + 1} from your roster</b><span className="muted">score {fmt(t.report.score, 1)}</span></div>
      <TeamHeroes heroes={t.members.map((m) => ({ hero: heroById.get(m.hero.id), name: m.hero.name, note: `${elementLabel(m.hd.attribute)} · ${classLabel(m.hd.role)} · ${m.current.spd} Spd · GS ${m.current.gs}` }))} />
      <ImprintAuras ids={t.members.map((m) => m.hero.id)} />
      <TurnOrder plan={plan} spd={new Map(t.members.map((m) => [m.hero.id, m.current.spd]))} />
      <ul className="reasons">{t.report.synergies.filter((s) => !s.startsWith("Imprint Release")).slice(0, 3).map((s, j) => <li key={j}>{s}</li>)}</ul>
      {(missing.length > 0 || t.report.warnings.length > 0) && <ul className="warnings">
        {missing.length > 0 && <li>Missing for this fight: {tagList(missing)}</li>}
        {t.report.warnings.slice(0, 2).map((s, j) => <li key={j}>{s}</li>)}
      </ul>}
      <div className="row" style={{ justifyContent: "flex-end" }}><OpenInAccountOpt ids={t.members.map((m) => m.hero.id)} speedOrder={plan?.rules} /></div>
    </div>
  );
}

/** Cards per page on team lists, so a page of results fits one screen. */
const CARDS = 3;
type EncounterTab = "boss" | "presets" | "roster";
const ENCOUNTER_TABS: EncounterTab[] = ["boss", "presets", "roster"];

function BuiltTeams({ cands, element, need, must, speedTune }: { cands: TeamCandidate[]; element?: string | null; need?: string[]; must: string[]; speedTune?: boolean }) {
  const teams = useMemo(() => buildTeams(cands, "pve", { enemyElement: normElement(element), mustInclude: must, top: 6 }), [cands, element, must]);
  const paged = usePaged(teams, CARDS);
  return (
    <Section title="Teams built from your roster" right={<span className="row" style={{ gap: 10 }}><Pager paged={paged} noun="teams" /><span className="muted" style={{ fontSize: 12 }}>Role coverage, element and gear readiness</span></span>}>
      {!teams.length ? <span className="muted">Not enough heroes to build a team.</span>
        : <div className="grid g3">{paged.rows.map((t, j) => <BuiltTeam key={paged.page * CARDS + j} t={t} i={paged.page * CARDS + j} need={need} speedTune={speedTune} />)}</div>}
    </Section>
  );
}

/** Guide teams for a difficulty: those written for it, then (on Hell) the untagged older stage 13 guides. */
function guideTeams(e: Encounter, tier?: string): { t: PresetTeam; older: boolean }[] {
  const all = e.teams ?? [];
  const current = tier ? all.filter((t) => t.tiers?.includes(tier)) : all;
  const older = tier === "hell" ? all.filter((t) => !t.tiers?.length) : [];
  return [...current.map((t) => ({ t, older: false })), ...older.map((t) => ({ t, older: true }))];
}

function EncounterTabs({ e, tier, tab, setTab }: { e: Encounter; tier?: string; tab: EncounterTab; setTab: (t: EncounterTab) => void }) {
  const tabs = [{ id: "boss" as const, label: "Fight" }, ...(guideTeams(e, tier).length ? [{ id: "presets" as const, label: "Recommended teams" }] : []), { id: "roster" as const, label: "Your teams" }];
  return <Tabs tabs={tabs} value={tabs.some((t) => t.id === tab) ? tab : "boss"} onChange={setTab} />;
}

function MustInclude({ must, setMust, max = 3 }: { must: string[]; setMust: (v: string[]) => void; max?: number }) {
  const { heroById } = useForge();
  return <>
    <HeroSelect value={null} onChange={(id) => setMust([...new Set([...must, id])].slice(0, max))} placeholder="Must include…" />
    {must.map((id) => <span key={id} className="tag">{heroById.get(id)?.name} <a onClick={() => setMust(must.filter((x) => x !== id))}>×</a></span>)}
  </>;
}

function EncounterBody({ e, cands, owned, must, extraNote, tab, speedTune, tier }: { e: Encounter; cands: TeamCandidate[]; owned: Map<string, TeamCandidate>; must: string[]; extraNote?: React.ReactNode; tab: EncounterTab; speedTune?: boolean; tier?: string }) {
  const bps = e.breakpoints ?? [];
  const guides = guideTeams(e, tier);
  const presets = usePaged(guides, 2);
  const show = tab === "presets" && !guides.length ? "boss" : tab;
  return <>
    {show === "boss" && <Section title={e.name ?? "Encounter"}>
      <ElementLine e={e} />
      {extraNote}
      <Mechanics items={e.mechanics} />
      <Mechanics items={e.thresholds} title="Limits" />
      {bps.length > 0 && <>
        <h3>Stat breakpoints</h3>
        <table><thead><tr><th>Who</th><th>Stat</th><th className="num">Target</th><th>Required?</th><th>Why</th></tr></thead>
          <tbody>{bps.map((b, i) => <tr key={i}><td>{b.appliesTo.charAt(0).toUpperCase() + b.appliesTo.slice(1)}</td><td>{STAT_LABEL[b.stat] ?? b.stat}</td><td className="num">{b.op === ">=" ? "≥" : b.op} {b.value}</td><td>{b.required ? "Yes" : <span className="muted">Optional</span>}</td><td className="muted" style={{ whiteSpace: "normal" }}>{clean(b.note?.replace(/^OPTIONAL:\s*/i, ""))}</td></tr>)}</tbody></table>
      </>}
      {!!e.relative?.some((r: any) => clean(r.text)) && <ul className="mech">{e.relative.map((r: any) => clean(r.text)).filter(Boolean).map((t: string, i: number) => <li key={i}>{t}</li>)}</ul>}
    </Section>}
    {show === "presets" && (
      <Section title="Recommended teams vs. what you own" right={<span className="row" style={{ gap: 10 }}><Pager paged={presets} noun="teams" /><span className="muted" style={{ fontSize: 12 }}>Your best owned copy fills each slot; alternatives are used when you lack the main pick</span></span>}>
        {guides.some((g) => g.older) && <p className="muted" style={{ fontSize: 12 }}>Older stage 13 guides come last. They were written for the old stage 13, so check them on Hell before you rely on them.</p>}
        <div className="grid g2">{presets.rows.map((g, j) => <PresetTeamCard key={presets.page * 2 + j} n={presets.page * 2 + j + 1} t={g.t} older={g.older} owned={owned} bps={bps} speedTune={speedTune} />)}</div>
      </Section>
    )}
    {show === "roster" && <BuiltTeams cands={cands} element={e.element?.value} need={e.needTags} must={must} speedTune={speedTune} />}
  </>;
}

export function HuntsPage({ initialHunt = "wyvern", initialTab = "boss" }: { initialHunt?: string; initialTab?: EncounterTab } = {}) {
  const { account } = useForge();
  const { meta } = useMeta();
  const cands = useCandidates();
  const owned = useOwnedByName(cands);
  const [hunt, setHunt] = useState(initialHunt);
  const [tier, setTier] = useState<"hell" | "otherworld">("hell");
  const [must, setMust] = useState<string[]>([]);
  const [tab, setTab] = useTab<EncounterTab>("pve-hunts", ENCOUNTER_TABS, initialTab);
  if (!account) return <NoAccount />;
  if (!meta) return <Busy label="Loading PvE data…" />;
  const hunts: Encounter[] = meta.presets.hunts ?? [];
  const e = hunts.find((h) => h.id === hunt) ?? hunts[0];
  // Hunts run at Hell and Otherworld; Ogre is Otherworld only.
  const tiers = huntTiers(e);
  const shown = tiers.includes(tier) ? tier : tiers[0];
  const note = tiers.length === 1
    ? <p className="callout">{e.name} runs at {TIER_LABEL[shown]} difficulty only, so these teams and notes are for {TIER_LABEL[shown]}.</p>
    : shown === "hell"
      ? <p className="callout">Hunts run at Hell and Otherworld since stage 13 went away. Teams below are from current Hell guides; older stage 13 guides follow them.</p>
      : <p className="callout">Otherworld bosses hit harder and have more HP than Hell, so treat the breakpoints as minimums and aim above them.</p>;
  return (
    <div className="stack">
      <div><h1>Hunts</h1><p className="sub">Recommended Hell and Otherworld teams and stat breakpoints, compared with your heroes, plus teams built from your own roster. Ogre is Otherworld only.</p></div>
      <div className="row">
        <div className="seg">{huntTabs(hunts).map((h) => <button key={h.id} className={hunt === h.id ? "on" : ""} onClick={() => setHunt(h.id)}>{h.label}</button>)}</div>
        <div className="seg">
          {tiers.map((x) => <button key={x} className={shown === x ? "on" : ""} onClick={() => setTier(x)}>{TIER_LABEL[x]}</button>)}
        </div>
        <MustInclude must={must} setMust={setMust} />
        <span style={{ flex: 1 }} />
        {e && <EncounterTabs e={e} tier={shown} tab={tab} setTab={setTab} />}
      </div>
      {e && <EncounterBody key={`${e.id}-${shown}`} e={e} tab={tab} cands={cands} owned={owned} must={must} speedTune extraNote={note} tier={shown} />}
    </div>
  );
}

/** Difficulty tabs for a hunt: the ones its data lists, Hell and Otherworld when it lists none. */
export function huntTiers(e?: Encounter): ("hell" | "otherworld")[] {
  const t = (e?.tiers ?? []).filter((x): x is "hell" | "otherworld" => x === "hell" || x === "otherworld");
  return t.length ? t : ["hell", "otherworld"];
}

/** One tab per hunt in the data, in data order. */
export function huntTabs(hunts: Encounter[]) {
  return hunts.filter((h) => h.id).map((h) => ({ id: h.id!, label: (h.name ?? h.id!).replace(/ Hunt$/, "") }));
}

/**
 * Expedition: co-op bosses found in the world and shared with friends and guild.
 * Built like Hunts: guide teams matched to what you own, roster teams with the PvE turn order.
 */
export function ExpeditionPage({ initialBoss, initialTab = "boss" }: { initialBoss?: string; initialTab?: EncounterTab } = {}) {
  const { account } = useForge();
  const { meta } = useMeta();
  const cands = useCandidates();
  const owned = useOwnedByName(cands);
  const [boss, setBoss] = useState(initialBoss);
  const [must, setMust] = useState<string[]>([]);
  const [tab, setTab] = useTab<EncounterTab>("pve-expedition", ENCOUNTER_TABS, initialTab);
  if (!account) return <NoAccount />;
  if (!meta) return <Busy label="Loading PvE data…" />;
  const ex: { bosses?: Encounter[]; howItWorks?: Mech[] } = meta.presets.expedition ?? {};
  const bosses = ex.bosses ?? [];
  const e = bosses.find((b) => b.id === boss) ?? bosses[0];
  const how = (ex.howItWorks ?? []).map((m) => clean(m.text)).filter(Boolean);
  return (
    <div className="stack">
      <div><h1>Expedition</h1><p className="sub">Co-op bosses you find while exploring and share with friends and your guild. Guide teams compared with your heroes, plus teams built from your own roster with the PvE turn order.</p></div>
      {bosses.length === 0 ? <p className="callout">No Expedition data in this build.</p> : <>
        <div className="row">
          <div className="seg">{huntTabs(bosses).map((b) => <button key={b.id} className={e?.id === b.id ? "on" : ""} onClick={() => setBoss(b.id)}>{b.label}</button>)}</div>
          <MustInclude must={must} setMust={setMust} />
          <span style={{ flex: 1 }} />
          {e && <EncounterTabs e={e} tab={tab} setTab={setTab} />}
        </div>
        {e && <EncounterBody key={e.id} e={e} tab={tab} cands={cands} owned={owned} must={must} speedTune />}
        {tab === "boss" && how.length > 0 && <Section title="How Expedition works"><ul className="mech">{how.map((t, i) => <li key={i}>{t}</li>)}</ul></Section>}
      </>}
    </div>
  );
}

export function AbyssPage() {
  const { account } = useForge();
  const { meta } = useMeta();
  const cands = useCandidates();
  const owned = useOwnedByName(cands);
  const [group, setGroup] = useState("101-110");
  const [floor, setFloor] = useState<number | null>(null);
  const [element, setElement] = useState("");
  const [must, setMust] = useState<string[]>([]);
  const [tab, setTab] = useTab<EncounterTab>("pve-abyss", ENCOUNTER_TABS, "boss");
  if (!account) return <NoAccount />;
  if (!meta) return <Busy label="Loading PvE data…" />;
  const groups: { id: string; label: string; floors: any[] }[] = meta.presets.abyss?.groups ?? [];
  const g = groups.find((x) => x.id === group) ?? groups[0];
  const f = g.floors.find((x) => x.floor === floor) ?? g.floors[0];
  return (
    <div className="stack">
      <div><h1>Abyss</h1><p className="sub">Pick a floor range, then a floor. Shows the floor's mechanics and limits, the recommended teams you can field, and teams built from your roster.</p></div>
      <div className="row">
        <div className="seg">{groups.map((x) => <button key={x.id} className={g.id === x.id ? "on" : ""} onClick={() => { setGroup(x.id); setFloor(null); }}>{x.id}{x.floors.length ? "" : " ·"}</button>)}</div>
        {g.floors.length > 0 && <select value={f?.floor} onChange={(e) => setFloor(Number(e.target.value))}>{g.floors.map((x) => <option key={x.floor} value={x.floor}>Floor {x.floor}</option>)}</select>}
        <MustInclude must={must} setMust={setMust} />
        {!f && <select value={element} onChange={(e) => setElement(e.target.value)} title="Enemy element"><option value="">Enemy: any element</option>{ELEMENTS.map((x) => <option key={x} value={x}>Enemy: {ELEMENT_LABEL[x]}</option>)}</select>}
        <span style={{ flex: 1 }} />
        {f && <EncounterTabs e={f} tab={tab} setTab={setTab} />}
      </div>
      {f ? <EncounterBody e={{ ...f, name: `Floor ${f.floor}` }} tab={tab} cands={cands} owned={owned} must={must} /> : <>
        <p className="muted" style={{ margin: 0 }}>{g.label}: no preset teams for these floors. Choose the enemy element to build a team from your roster.</p>
        <BuiltTeams cands={cands} element={element || null} must={must} />
      </>}
    </div>
  );
}

function CampResults({ title, teams, moraleOk, speedTune }: { title: string; teams: CampTeam[]; moraleOk: boolean; speedTune?: TeamCandidate[] }) {
  const paged = usePaged(teams, CARDS);
  const byId = new Map((speedTune ?? []).map((c) => [c.hero.id, c]));
  return (
    <Section title={title} right={<Pager paged={paged} noun="teams" />}>
      <CampingCredit />
      {!teams.length ? <span className="muted">Not enough heroes to build a team.</span> : <div className="grid g3">{paged.rows.map((t, j) => (
        <CampCard key={paged.page * CARDS + j} t={t} i={paged.page * CARDS + j} moraleOk={moraleOk} members={speedTune ? t.heroIds.map((id) => byId.get(id)).filter((c): c is TeamCandidate => !!c) : null} />
      ))}</div>}
    </Section>
  );
}

function CampCard({ t, i, moraleOk, members }: { t: CampTeam; i: number; moraleOk: boolean; members: TeamCandidate[] | null }) {
  const { heroById } = useForge();
  const plan = useSpeedPlan((members ?? []).map((c) => ({ c })), !!members);
  return (
    <div className="card" style={{ background: "var(--panel-2)" }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b>#{i + 1}</b>
        <span className="muted">{moraleOk ? <>morale <b className="mono">{t.morale?.morale ?? "—"}</b> · </> : null}sustain {fmt(t.sustain, 1)} · geared {fmt(t.readiness * 100, 0)}%</span>
      </div>
      <TeamHeroes heroes={t.heroIds.map((id) => { const h = heroById.get(id)!; return { hero: h, name: h.name }; })} />
      <ImprintAuras ids={t.heroIds} />
      <TurnOrder plan={plan} spd={new Map((members ?? []).map((c) => [c.hero.id, c.current.spd]))} />
      <ul className="reasons">{t.reasons.map((r, j) => <li key={j}>{r}</li>)}</ul>
      {t.warnings.length > 0 && <ul className="warnings">{t.warnings.map((r, j) => <li key={j}>{r}</li>)}</ul>}
      <div className="row" style={{ justifyContent: "flex-end" }}><OpenInAccountOpt ids={t.heroIds} speedOrder={plan?.rules} /></div>
    </div>
  );
}

function useCamp(cands: TeamCandidate[], o: Parameters<typeof campTeams>[3]) {
  const { meta } = useForge();
  const key = JSON.stringify(o);
  return useMemo(() => (meta ? campTeams(cands, meta.camping?.heroes ?? {}, meta.campingTopics, o) : []), [meta, cands, key]);
}

function CampingCredit() {
  const { meta } = useForge();
  return (
    <p className="muted" style={{ fontSize: 12 }}>
      Each hero has two personalities and two topics. A topic's morale is how much the other three heroes like it, and the camp uses the two best topics.
      {meta?.camping ? "" : " Camping data isn't loaded, so morale is skipped."}
    </p>
  );
}

export function LabyrinthPage() {
  const { account } = useForge();
  const { meta } = useMeta();
  const cands = useCandidates();
  const owned = useOwnedByName(cands);
  const [boss, setBoss] = useState<string>("explore");
  const [diff, setDiff] = useState<"normal" | "hell">("normal");
  const [must, setMust] = useState<string[]>([]);
  const bosses: Encounter[] = meta?.presets.azmakalis?.bosses ?? [];
  const b = bosses.find((x) => x.id === boss);
  const teams = useCamp(cands, { size: 4, mustInclude: must, needTags: b?.needTags, enemyElement: normElement(b?.element?.value), sustainWeight: diff === "hell" ? 1.4 : 1, top: 6 });
  const [tab, setTab] = useTab<"boss" | "camps">("pve-labyrinth", ["boss", "camps"], "camps");
  if (!account) return <NoAccount />;
  if (!meta) return <Busy label="Loading PvE data…" />;
  const presetTeams = (b?.teams ?? []).filter((t) => !t.difficulty || t.difficulty === diff);
  return (
    <div className="stack">
      <div><h1>Labyrinth & Azmakalis Raid</h1><p className="sub">Long runs come down to camp morale and team sustain. Teams are ranked by camp morale, healing / barrier / cleanse / revive, the boss's needs and how well each hero is geared.</p></div>
      <div className="row">
        <select value={boss} onChange={(e) => setBoss(e.target.value)}>
          <option value="explore">Exploration (no boss)</option>
          {bosses.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <div className="seg">
          <button className={diff === "normal" ? "on" : ""} onClick={() => setDiff("normal")}>Normal</button>
          <button className={diff === "hell" ? "on" : ""} onClick={() => setDiff("hell")}>Hell</button>
        </div>
        <MustInclude must={must} setMust={setMust} />
        <span style={{ flex: 1 }} />
        {b && <Tabs tabs={[{ id: "boss", label: "Boss" }, { id: "camps", label: "Best camps" }]} value={tab} onChange={setTab} />}
      </div>
      {b && tab === "boss" && (
        <Section title={b.name ?? "Boss"}>
          <ElementLine e={b} />
          <Mechanics items={b.mechanics} />
          {presetTeams.length > 0 && <>
            <h3>Common picks ({diff === "hell" ? "Hell" : "Normal"})</h3>
            {presetTeams.map((t, i) => (
              <div key={i} style={{ marginBottom: 8 }}>
                {t.heroes.map((h) => <span key={h.name} className={"tag" + (owned.has(h.name) ? " owned" : " dim")}>{owned.has(h.name) ? "✓ " : ""}{h.name}</span>)}
              </div>
            ))}
          </>}
        </Section>
      )}
      {(!b || tab === "camps") && <CampResults title="Best camps from your roster" teams={teams} moraleOk={!!meta.camping} speedTune={cands} />}
    </div>
  );
}

export function DimensionalPage() {
  const { account } = useForge();
  const { meta } = useMeta();
  const cands = useCandidates();
  const [focus, setFocus] = useState<"balanced" | "sustain" | "morale">("balanced");
  const [must, setMust] = useState<string[]>([]);
  const w = { balanced: [1, 1], sustain: [0.5, 1.8], morale: [1.8, 0.6] }[focus];
  const teams = useCamp(cands, { size: 4, mustInclude: must, moraleWeight: w[0], sustainWeight: w[1], top: 6 });
  if (!account) return <NoAccount />;
  if (!meta) return <Busy label="Loading PvE data…" />;
  return (
    <div className="stack">
      <div><h1>Dimensional Exploration</h1><p className="sub">Roguelike runs where the same team carries through many fights, so sustain and morale matter more than burst. Teams are ranked on both, plus how well each hero is geared.</p></div>
      <p className="callout">No preset teams for Dimensional Exploration yet, so these come from your roster only.</p>
      <div className="row">
        <div className="seg">
          {(["balanced", "sustain", "morale"] as const).map((f) => <button key={f} className={focus === f ? "on" : ""} onClick={() => setFocus(f)}>{f === "balanced" ? "Balanced" : f === "sustain" ? "Sustain first" : "Morale first"}</button>)}
        </div>
        <MustInclude must={must} setMust={setMust} />
      </div>
      <CampResults title="Best teams from your roster" teams={teams} moraleOk={!!meta.camping} />
    </div>
  );
}
