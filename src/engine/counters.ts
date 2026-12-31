import { hasAdvantage } from "./elements";
// Counter planner: Arena (vs AI defense, 4 heroes) and Guild War defense (3).
//
// Enemy builds: community builds carry no rank/points, so an enemy's build is
// ESTIMATED as the median of a gear-score band of community builds for that
// hero. The band comes from the enemy's arena points (editable mapping) or a
// band you pick. Everything here is labelled as an estimate in the UI.
import { communitySets, type CommunityBuild } from "./benchmark";
import { simulate, type TurnEffect, type Unit } from "./speedtune";
import { analyzeTeam, type TeamCandidate } from "./teams";
import { TAG_LABELS } from "./tagger";
import { isDebuff, parseSkillText } from "./skillText";
import { bestChance, kitEffects, onAllies, onEnemies } from "./skills";
import type { HeroData } from "./types";

export type CounterMode = "arena" | "gw";
export const COUNTER_TEAM_SIZE: Record<CounterMode, number> = { arena: 4, gw: 3 };

/** A slice of community builds ranked by gear score: top `hi`% .. top `lo`% (e.g. 10..25). */
export interface Band { from: number; to: number; label: string }

/** Default arena points -> community gear-score band. Rough, editable; there is no official mapping. */
export const ARENA_BANDS: { minPts: number; band: Band }[] = [
  { minPts: 4000, band: { from: 1, to: 12, label: "top 1–12%" } },
  { minPts: 3500, band: { from: 8, to: 20, label: "top 8–20%" } },
  { minPts: 3000, band: { from: 15, to: 30, label: "top 15–30%" } },
  { minPts: 2500, band: { from: 25, to: 45, label: "top 25–45%" } },
  { minPts: 0, band: { from: 40, to: 70, label: "top 40–70%" } },
];

export const GW_BANDS: Record<string, Band> = {
  "Top guilds": { from: 3, to: 12, label: "top 3–12%" },
  "Mid ranks": { from: 15, to: 35, label: "top 15–35%" },
  "Lower ranks": { from: 35, to: 65, label: "top 35–65%" },
};

export function bandForPoints(points: number): Band {
  return (ARENA_BANDS.find((b) => points >= b.minPts) ?? ARENA_BANDS[ARENA_BANDS.length - 1]).band;
}

export interface EnemyEstimate {
  name: string;
  hd?: HeroData;
  sample: number;
  bandSize: number;
  stats: { spd: number; atk: number; hp: number; def: number; cr: number; cd: number; eff: number; res: number; gs: number };
  spdRange: [number, number];
  sets: { sets: string[]; share: number }[];
  /** Most used artifacts in the band (code, share 0..1). */
  artifacts: { code: string; share: number }[];
  /** Threat tags from gear, not the kit: "counter" from a Counter set worn by 45% of the band, etc. */
  gearTags: { tag: string; from: string; share: number }[];
}

/** Sets that add a threat the kit alone doesn't show. Only counted when 30%+ of the band wears them. */
const SET_TAGS: Record<string, string> = {
  CounterSet: "counter", RiposteSet: "counter", ImmunitySet: "immunity", LifestealSet: "heal",
  ProtectionSet: "barrier", WarfareSet: "extra_attack", TorrentSet: "atk_buff", InjurySet: "atk_buff",
};
const SET_SHARE = 0.3;

/**
 * Threat tags an artifact carries, read from its effect text with the skill
 * parser ("has a 60% chance to counterattack", "grants a barrier"...).
 */
export function artifactTraits(artifacts: Record<string, { code?: string; name?: string }>, info: Record<string, { effect?: string }>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [name, a] of Object.entries(artifacts)) {
    const text = info[name]?.effect ?? info[a.name ?? ""]?.effect;
    if (!a.code || !text) continue;
    const tags = new Set<string>();
    for (const e of parseSkillText(text).effects) {
      if (["counter", "barrier", "immortal", "invincible", "revive", "immunity", "nullifier", "cleanse", "strip", "heal"].includes(e.id) && (e.kind !== "debuff")) tags.add(e.id);
      else if (e.id === "cr_reduce" || (isDebuff(e.id) && ["stun", "sleep", "silence", "provoke", "speed_down", "restrict", "unbuffable"].includes(e.id))) tags.add(e.id);
      else if (e.id === "cr_push" || e.id === "cr_self") tags.add("cr_push");
    }
    if (tags.size) out[a.code] = [...tags];
  }
  return out;
}

const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };

/** Median build of the gear-score band, plus the speed spread (p20..p80) inside it. */
export function estimateEnemy(name: string, hd: HeroData | undefined, builds: CommunityBuild[], band: Band, artTraits: Record<string, string[]> = {}): EnemyEstimate {
  const valid = builds.filter((b) => b && b.gs > 0).sort((a, b) => b.gs - a.gs);
  const n = valid.length;
  const a = Math.floor((band.from / 100) * n), z = Math.max(a + 1, Math.ceil((band.to / 100) * n));
  const slice = valid.slice(a, z);
  const pick = (f: (b: CommunityBuild) => number) => med(slice.map(f));
  const counts = new Map<string, number>();
  for (const b of slice) { const s = communitySets(b.sets); if (s.length) counts.set(s.join("|"), (counts.get(s.join("|")) ?? 0) + 1); }
  const spds = slice.map((b) => b.spd);
  const arts = new Map<string, number>();
  for (const b of slice) if (b.artifactCode) arts.set(b.artifactCode, (arts.get(b.artifactCode) ?? 0) + 1);
  const artifacts = [...arts.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([code, c]) => ({ code, share: c / Math.max(1, slice.length) }));
  const setShare = new Map<string, number>();
  for (const b of slice) for (const st of new Set(communitySets(b.sets))) setShare.set(st, (setShare.get(st) ?? 0) + 1);
  const gearTags: EnemyEstimate["gearTags"] = [];
  for (const [st, c] of setShare) {
    const share = c / Math.max(1, slice.length);
    if (SET_TAGS[st] && share >= SET_SHARE) gearTags.push({ tag: SET_TAGS[st], from: `${st.replace(/Set$/, "")} set`, share });
  }
  for (const a of artifacts) if (a.share >= SET_SHARE) for (const tag of artTraits[a.code] ?? []) gearTags.push({ tag, from: "artifact", share: a.share });
  // Fallback when no community data: base stats (lv60 6* awakened) with a typical +60% speed from gear.
  const fb = hd?.base;
  return {
    name, hd, sample: n, bandSize: slice.length,
    stats: slice.length ? {
      spd: pick((b) => b.spd), atk: pick((b) => b.atk), hp: pick((b) => b.hp), def: pick((b) => b.def),
      cr: pick((b) => b.chc), cd: pick((b) => b.chd), eff: pick((b) => b.eff), res: pick((b) => b.efr), gs: pick((b) => b.gs),
    } : { spd: Math.round((fb?.spd ?? 110) * 1.6), atk: fb?.atk ?? 1000, hp: fb?.hp ?? 6000, def: fb?.def ?? 600, cr: fb?.cr ?? 15, cd: fb?.cd ?? 150, eff: 0, res: 0, gs: 0 },
    spdRange: slice.length ? [q(spds, 0.2), q(spds, 0.8)] : [Math.round((fb?.spd ?? 110) * 1.45), Math.round((fb?.spd ?? 110) * 1.75)],
    sets: [...counts.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, c]) => ({ sets: k.split("|"), share: c / Math.max(1, slice.length) })),
    artifacts, gearTags,
  };
}

export interface Threat { id: string; label: string; heroes: string[]; severity: number; answers: string[]; advice: string }

/** Enemy kit features and which of YOUR tags answer them. */
export const THREATS: { id: string; label: string; enemyTags: string[]; answers: string[]; severity: number; advice: string }[] = [
  { id: "survival", label: "Survival buffs (immortal / invincible / barrier)", enemyTags: ["immortal", "invincible", "barrier"], answers: ["strip", "unbuffable", "extinction"], severity: 3, advice: "Strip or Unbuffable before your burst; otherwise the kill turn gets wasted." },
  { id: "revive", label: "Revive", enemyTags: ["revive"], answers: ["extinction", "strip", "unhealable"], severity: 2.5, advice: "Extinction stops revives; otherwise kill the reviver first." },
  { id: "cc", label: "Crowd control (stun / sleep / silence / provoke)", enemyTags: ["stun", "sleep", "silence", "provoke", "seal"], answers: ["immunity", "cleanse"], severity: 3, advice: "Bring Immunity or a cleanser, or build Effect Resistance on key units." },
  { id: "cr_control", label: "CR reduction / speed control", enemyTags: ["cr_reduce", "speed_down", "restrict"], answers: ["cr_push", "speed_buff", "immunity"], severity: 2, advice: "Outspeed their opener or bring CR push / speed buffs to recover tempo." },
  { id: "counter", label: "Counterattack", enemyTags: ["counter"], answers: ["unbuffable", "strip", "stun", "sleep"], severity: 2, advice: "Counterattack punishes multi-hit AoE. Strip or CC the counter unit first, or use fewer, bigger hits." },
  { id: "sustain", label: "Healing / sustain", enemyTags: ["heal"], answers: ["unhealable", "def_break"], severity: 1.5, advice: "Unhealable plus focused burst beats sustain." },
  { id: "debuff_wall", label: "Immunity / cleanse (blocks your debuffs)", enemyTags: ["immunity", "cleanse"], answers: ["strip", "dual_attack", "fixed_dmg"], severity: 2, advice: "Strip their Immunity before debuffing, or lean on raw damage." },
  { id: "burst", label: "Enemy burst (defense break / attack buffs)", enemyTags: ["def_break", "atk_buff", "extra_turn", "extra_attack"], answers: ["barrier", "def_buff", "invincible", "atk_down", "immunity"], severity: 2, advice: "Barrier, Defense buffs or Attack Down blunt their burst; act first if you can." },
  { id: "nullifier", label: "Skill Nullifier", enemyTags: ["nullifier"], answers: ["dual_attack", "aoe", "strip"], severity: 1, advice: "Pop the nullifier with a cheap hit (S1 or dual attack) before your big skill." },
];

const enemyTags = (e: EnemyEstimate) => [...(e.hd?.tags ?? []), ...(e.gearTags ?? []).map((g) => g.tag)];

export function analyzeThreats(enemies: EnemyEstimate[]): Threat[] {
  const out: Threat[] = [];
  for (const t of THREATS) {
    const heroes = enemies.filter((e) => enemyTags(e).some((x) => t.enemyTags.includes(x))).map((e) => {
      const gear = (e.gearTags ?? []).filter((g) => t.enemyTags.includes(g.tag) && !e.hd?.tags.includes(g.tag));
      return gear.length ? `${e.name} (${gear.map((g) => `${g.from} ${Math.round(g.share * 100)}%`).join(", ")})` : e.name;
    });
    if (heroes.length) out.push({ id: t.id, label: t.label, heroes, severity: t.severity * (1 + 0.25 * (heroes.length - 1)), answers: t.answers, advice: t.advice });
  }
  return out.sort((a, b) => b.severity - a.severity);
}

/**
 * Debuff landing chance. The game rolls Effectiveness against Effect
 * Resistance with a 15% minimum resist chance (community-documented floor),
 * unless the skill ignores resistance.
 */
export const RESIST_FLOOR = 15;
export function landChance(chance: number, eff: number, res: number, ignoresRes = false): number {
  if (ignoresRes) return chance;
  const resist = Math.min(100, Math.max(RESIST_FLOOR, res - eff));
  return chance * (1 - resist / 100);
}

const ignoresRes = (hd?: HeroData) => ["S1", "S2", "S3"].some((k) => hd?.kit?.[k as "S1"]?.ignoresRes === "always");

/** Turn-order effects a hero applies on its first turn, from the skill catalogue when it has the hero. */
export function effectsOf(hd?: HeroData): TurnEffect[] {
  const e: TurnEffect[] = [];
  if (!hd?.kit) {
    const t = new Set(hd?.tags ?? []);
    if (t.has("cr_push")) e.push({ target: "allies_except_self", cr: 20 });
    if (t.has("speed_buff")) e.push({ target: "allies", speedMod: 0.3, duration: 2 });
    if (t.has("cr_reduce")) e.push({ target: "enemies", cr: -20 });
    if (t.has("speed_down")) e.push({ target: "enemies", speedMod: -0.3, duration: 2 });
    return e;
  }
  // First turn: S1 or S3 (unless S3 starts on cooldown); take the strongest of each kind.
  const usable = kitEffects(hd).filter((x) => x.timing === "on_use" && !x.when && (x.skill !== "S3" || !hd.kit!.S3?.firstCd) && (x.skill !== "S2" || !hd.kit!.S2?.passive));
  const best = (id: string, side: (x: typeof usable[number]) => boolean) => usable.filter((x) => x.id === id && side(x)).sort((a, b) => (b.amount ?? 1) * b.chance - (a.amount ?? 1) * a.chance)[0];
  const push = best("cr_push", onAllies), self = best("cr_self", (x) => x.who === "self"), cut = best("cr_reduce", onEnemies);
  if (push?.amount) e.push({ target: push.who === "all_allies" ? "allies" : "allies_except_self", cr: push.amount * push.chance });
  if (self?.amount) e.push({ target: "self", cr: self.amount * self.chance });
  if (cut?.amount) e.push({ target: cut.who === "target" ? "fastest_enemy" : "enemies", cr: -cut.amount * cut.chance });
  const sb = best("speed_buff", (x) => onAllies(x) || x.who === "self");
  if (sb) e.push({ target: sb.who === "self" ? "self" : "allies", speedMod: 0.3, duration: sb.turns ?? 2 });
  const sd = best("speed_down", onEnemies);
  if (sd) e.push({ target: sd.who === "target" ? "fastest_enemy" : "enemies", speedMod: -0.3 * sd.chance, duration: sd.turns ?? 2 });
  return e;
}

/** CR a hero hands out at the start of battle: to every ally, and to itself. */
export function startCr(hd?: HeroData): { allies: number; self: number } {
  const r = { allies: 0, self: 0 };
  for (const x of kitEffects(hd)) {
    if (x.timing !== "start_of_battle" || !x.amount || x.when) continue;
    if (x.id === "cr_push" && onAllies(x)) r.allies = Math.max(r.allies, x.amount * x.chance);
    if (x.id === "cr_self") r.self = Math.max(r.self, x.amount * x.chance);
  }
  return r;
}

export interface SpeedRace {
  /** Probability one of your heroes takes the first turn of the fight. */
  firstTurn: number;
  /** Probability all your heroes act before any enemy. */
  allBeforeEnemy: number;
  /** Per-hero chance of acting before the fastest enemy. */
  perHero: { name: string; spd: number; beatsFastest: number }[];
  enemyFastest: { name: string; spd: number };
  /** Speed your fastest hero needs to beat the fastest enemy through speed RNG (5%). */
  needed: number;
  sample: { name: string; side: "ally" | "enemy" }[];
  /** For each asked pair (ally index a, ally index b): chance a acts before b's first turn. */
  order: { a: number; b: number; p: number }[];
}

export function speedRace(mine: { name: string; spd: number; hd?: HeroData }[], enemies: EnemyEstimate[], rng = 0.05, trials = 3000, random = Math.random, pairs: [number, number][] = []): SpeedRace {
  const side = (list: { hd?: HeroData }[]) => {
    const st = list.map((x) => startCr(x.hd));
    const all = Math.max(0, ...st.map((x) => x.allies));
    return st.map((x) => all + x.self);
  };
  const sa = side(mine), se = side(enemies);
  const units: Unit[] = [
    ...mine.map((m, i) => ({ id: `a${i}`, name: m.name, spd: m.spd, side: "ally" as const, effects: effectsOf(m.hd), startCr: sa[i] })),
    ...enemies.map((e, i) => ({ id: `e${i}`, name: e.name, spd: e.stats.spd, side: "enemy" as const, effects: effectsOf(e.hd), startCr: se[i] })),
  ];
  const before = pairs.map(() => 0);
  let first = 0, all = 0;
  const beats = mine.map(() => 0);
  const fastestEnemy = enemies.reduce((a, b) => (b.stats.spd > a.stats.spd ? b : a), enemies[0]);
  const fe = `e${enemies.indexOf(fastestEnemy)}`;
  let sample: SpeedRace["sample"] = [];
  for (let t = 0; t < trials; t++) {
    const ev = simulate(units, { rng, random, turns: units.length + 2 });
    if (t === 0) sample = ev.map((x) => ({ name: x.name, side: x.side }));
    if (ev[0]?.side === "ally") first++;
    const firstEnemy = ev.findIndex((x) => x.side === "enemy");
    const allyIdx = mine.map((_, i) => ev.findIndex((x) => x.unit === `a${i}`));
    if (allyIdx.every((i) => i >= 0 && (firstEnemy < 0 || i < firstEnemy))) all++;
    const feIdx = ev.findIndex((x) => x.unit === fe);
    allyIdx.forEach((i, k) => { if (i >= 0 && (feIdx < 0 || i < feIdx)) beats[k]++; });
    pairs.forEach(([a, b], k) => { if (allyIdx[a] >= 0 && (allyIdx[b] < 0 || allyIdx[a] < allyIdx[b])) before[k]++; });
  }
  return {
    firstTurn: first / trials, allBeforeEnemy: all / trials,
    perHero: mine.map((m, i) => ({ name: m.name, spd: m.spd, beatsFastest: beats[i] / trials })),
    enemyFastest: { name: fastestEnemy?.name ?? "?", spd: fastestEnemy?.stats.spd ?? 0 },
    needed: Math.ceil((fastestEnemy?.stats.spd ?? 0) / (1 - rng)) + 1,
    sample,
    order: pairs.map(([a, b], k) => ({ a, b, p: before[k] / trials })),
  };
}

export interface KillCheck {
  /** Share of the enemy team's HP your first rotation removes (0..1). */
  share: number;
  kills: string[];
  defBreakFirst: boolean;
}

const DEF_PEN = 1500;
const BREAK_DEF = 0.3;

/** A hero's best first-turn hit against one enemy's defense, expected over crits. */
function hitOn(m: TeamCandidate, def: number): { dmg: number; aoe: boolean } {
  const cc = Math.min(1, Math.max(0, m.current.cr / 100)), cdm = Math.max(1, m.current.cd / 100);
  let best = { dmg: 0, aoe: false };
  for (const k of ["S1", "S3"] as const) {
    if (k === "S3" && m.hd.kit?.S3?.firstCd) continue;
    const sk = m.hd.skills[k], crit = m.current[k === "S1" ? "s1" : "s3"];
    if (!sk || !crit) continue;
    const pen = 1 - (sk.penetration ?? 0);
    const dmg = crit * (cc + (1 - cc) / cdm) * (DEF_PEN * pen / 300 + 1) / (def * pen / 300 + 1);
    const aoe = sk.targets === 3;
    if ((aoe ? dmg * 2 : dmg) > (best.aoe ? best.dmg * 2 : best.dmg)) best = { dmg, aoe };
  }
  return best;
}

/**
 * One rotation: each of your heroes uses its best opener once. AoE hits every
 * enemy, single-target hits go where they finish the most. Defense Break
 * counts only when a breaker is likely to move first, scaled by its land chance.
 */
export function killCheck(team: TeamCandidate[], enemies: EnemyEstimate[], firstTurn: number): KillCheck {
  const breaker = team.map((m) => {
    const ch = bestChance(m.hd, "def_break");
    return ch ? Math.max(...enemies.map((e) => landChance(ch, m.current.eff, e.stats.res, ignoresRes(m.hd)))) : 0;
  }).reduce((a, b) => Math.max(a, b), 0);
  const brk = breaker * firstTurn;
  const left = enemies.map((e) => Math.max(1, e.stats.hp));
  for (const m of team) {
    const hits = enemies.map((e) => {
      const full = hitOn(m, e.stats.def), broken = hitOn(m, e.stats.def * BREAK_DEF);
      return { dmg: full.dmg * (1 - brk) + broken.dmg * brk, aoe: full.aoe };
    });
    if (hits[0]?.aoe) hits.forEach((h, i) => { left[i] -= h.dmg; });
    else {
      let pick = -1, gain = -1;
      hits.forEach((h, i) => {
        if (left[i] <= 0) return;
        const g = Math.min(h.dmg, left[i]) + (h.dmg >= left[i] ? left[i] : 0);
        if (g > gain) { gain = g; pick = i; }
      });
      if (pick >= 0) left[pick] -= hits[pick].dmg;
    }
  }
  const total = enemies.reduce((a, e) => a + Math.max(1, e.stats.hp), 0);
  const done = enemies.reduce((a, e, i) => a + Math.min(Math.max(1, e.stats.hp), Math.max(1, e.stats.hp) - left[i]), 0);
  return { share: total ? done / total : 0, kills: enemies.filter((_, i) => left[i] <= 0).map((e) => e.name), defBreakFirst: brk >= 0.5 };
}

/** How well a hero's answer works: debuff answers lose strength to the enemy's resistance. */
function answerStrength(m: TeamCandidate, tags: string[], enemies: EnemyEstimate[]): number {
  let best = 0;
  for (const tag of tags) {
    if (!m.hd.tags.includes(tag)) continue;
    if (!isDebuff(tag)) return 1;
    const ch = bestChance(m.hd, tag) || 1;
    const res = enemies.length ? enemies.reduce((a, e) => a + e.stats.res, 0) / enemies.length : 0;
    best = Math.max(best, landChance(ch, m.current.eff, res, ignoresRes(m.hd)));
  }
  return best;
}

/** How hard enemy crowd control hits your team: their land chance against your resistance. */
function ccPressure(team: TeamCandidate[], enemies: EnemyEstimate[]): number {
  const res = team.reduce((a, m) => a + m.current.res, 0) / Math.max(1, team.length);
  let p = 0;
  for (const e of enemies) for (const tag of ["stun", "sleep", "silence", "provoke"]) {
    const ch = bestChance(e.hd, tag);
    if (ch) p = Math.max(p, landChance(ch, e.stats.eff, res, ignoresRes(e.hd)));
  }
  return p;
}

/** Enablers whose turn should come before the damage dealer's. */
const ENABLERS = ["def_break", "atk_buff", "crit_buff", "strip", "unbuffable"];

export interface CounterTeam {
  heroIds: string[];
  names: string[];
  score: number;
  /** 0..100 heuristic "favourability"; NOT a win rate. */
  outlook: number;
  answered: { threat: string; by: string[] }[];
  unanswered: string[];
  elementAdv: number;
  elementDisadv: number;
  race: SpeedRace;
  kill: KillCheck;
  /** Your average gear score against the band's (1 = even). */
  gearRatio: number;
  reasons: string[];
}

export interface CounterOptions {
  top?: number; pool?: number; mustInclude?: string[]; rng?: number;
  /** Analyzer pair bonus by "A + B" (sorted names); a weak prior, not a rule. */
  pairs?: Record<string, number>;
  /** Hero names already used by other teams (War Planner). */
  exclude?: string[];
}

export function counterTeams(cands: TeamCandidate[], enemies: EnemyEstimate[], mode: CounterMode, o: CounterOptions = {}): { threats: Threat[]; teams: CounterTeam[] } {
  const size = COUNTER_TEAM_SIZE[mode];
  const threats = analyzeThreats(enemies);
  const enemyEls = enemies.map((e) => e.hd?.attribute).filter(Boolean) as string[];
  const content = mode === "arena" ? "arena" : "gw_offense";
  const enemyGs = enemies.reduce((a, e) => a + e.stats.gs, 0) / Math.max(1, enemies.length);

  const soloValue = (c: TeamCandidate) => {
    let v = c.readiness * 3;
    for (const t of threats) v += t.severity * answerStrength(c, t.answers, enemies);
    v += enemyEls.filter((el) => hasAdvantage(c.hd.attribute, el)).length * 0.8 - enemyEls.filter((el) => hasAdvantage(el, c.hd.attribute)).length * 0.8;
    return v;
  };
  const excluded = new Set(o.exclude ?? []);
  const free = cands.filter((c) => !excluded.has(c.hero.name));
  const must = free.filter((c) => o.mustInclude?.includes(c.hero.id));
  const pool = free.filter((c) => !must.includes(c)).map((c) => ({ c, v: soloValue(c) })).sort((a, b) => b.v - a.v)
    .slice(0, o.pool ?? (mode === "gw" ? 40 : 26)).map((x) => x.c);
  const k = size - must.length;
  const combos: TeamCandidate[][] = [];
  const cur: TeamCandidate[] = [];
  const rec = (s: number) => {
    if (cur.length === k) { combos.push([...must, ...cur]); return; }
    for (let i = s; i < pool.length; i++) { cur.push(pool[i]); rec(i + 1); cur.pop(); }
  };
  if (k <= 0) combos.push(must.slice(0, size)); else if (k <= pool.length) rec(0);

  const pairOf = (team: TeamCandidate[]) => {
    if (!o.pairs) return 0;
    let v = 0;
    for (let i = 0; i < team.length; i++) for (let j = i + 1; j < team.length; j++) v += o.pairs[[team[i].hero.name, team[j].hero.name].sort().join(" + ")] ?? 0;
    return v;
  };

  const scoreTeam = (team: TeamCandidate[]) => {
    const names = new Set(team.map((m) => m.hero.name));
    if (names.size !== team.length) return null;
    const syn = analyzeTeam(team, content);
    const answered: CounterTeam["answered"] = [];
    const unanswered: string[] = [];
    let s = syn.score * 0.6 + pairOf(team) * 0.15;
    for (const t of threats) {
      const by = team.map((m) => ({ m, w: answerStrength(m, t.answers, enemies) })).filter((x) => x.w > 0);
      const w = Math.min(1, by.reduce((a, x) => a + x.w, 0));
      if (by.length) { answered.push({ threat: t.label, by: by.map((x) => x.w < 0.6 ? `${x.m.hero.name} (lands ~${Math.round(x.w * 100)}%)` : x.m.hero.name) }); s += t.severity * (1.6 * w - 0.8 * (1 - w)); }
      else { unanswered.push(t.label); s -= t.severity * 0.8; }
    }
    s -= ccPressure(team, enemies) * 2;
    let adv = 0, dis = 0;
    for (const m of team) for (const el of enemyEls) { if (hasAdvantage(m.hd.attribute, el)) adv++; if (hasAdvantage(el, m.hd.attribute)) dis++; }
    s += adv * 0.5 - dis * 0.6;
    return { team, s, answered, unanswered, adv, dis, syn };
  };

  const scored = combos.map(scoreTeam).filter(Boolean) as NonNullable<ReturnType<typeof scoreTeam>>[];
  scored.sort((a, b) => b.s - a.s);
  const top = scored.slice(0, Math.max((o.top ?? 5) * 3, 12));
  const best = top[0]?.s ?? 1;

  const teams: CounterTeam[] = top.map((t) => {
    const mine = t.team.map((m) => ({ name: m.hero.name, spd: m.current.spd, hd: m.hd }));
    const en = t.team.map((m, i) => ({ m, i })).filter((x) => ENABLERS.some((tag) => x.m.hd.tags.includes(tag)));
    const dps = t.team.map((m, i) => ({ m, i })).filter((x) => ["crit_dps", "speed_dps", "hp_bruiser", "def_bruiser"].includes(x.m.archetype));
    const pairs: [number, number][] = [];
    for (const a of en) for (const b of dps) if (a.i !== b.i) pairs.push([a.i, b.i]);
    const race = speedRace(mine, enemies, o.rng ?? 0.05, 1500, Math.random, pairs);
    const kill = killCheck(t.team, enemies, race.firstTurn);
    const answeredShare = threats.length ? t.answered.length / threats.length : 1;
    const readiness = t.team.reduce((a, m) => a + m.readiness, 0) / t.team.length;
    const myGs = t.team.reduce((a, m) => a + m.current.gs, 0) / t.team.length;
    const gearRatio = enemyGs ? myGs / enemyGs : 1;
    const gearFit = Math.max(0, Math.min(1, 0.5 * readiness + 0.5 * Math.min(1, gearRatio)));
    // Heuristic outlook: coverage, tempo, gear, elements, kill pressure. An estimate, not a win rate.
    const outlook = Math.round(Math.max(0, Math.min(100,
      30 * answeredShare + 25 * race.firstTurn + 15 * gearFit + 10 * Math.max(0, Math.min(1, 0.5 + (t.adv - t.dis) / (2 * size))) + 20 * Math.min(1, kill.share))));
    const reasons: string[] = [];
    for (const a of t.answered.slice(0, 4)) reasons.push(`${a.by.join(" & ")} answer${a.by.length === 1 ? "s" : ""} ${a.threat.toLowerCase()}.`);
    if (t.adv) reasons.push(`${t.adv} elemental advantage match-up${t.adv > 1 ? "s" : ""}.`);
    if (t.dis) reasons.push(`${t.dis} elemental disadvantage match-up${t.dis > 1 ? "s" : ""}.`);
    reasons.push(race.firstTurn >= 0.6 ? `Likely takes the first turn (${Math.round(race.firstTurn * 100)}%).`
      : `Enemy likely moves first (${Math.round((1 - race.firstTurn) * 100)}%); your fastest needs ~${race.needed} speed to beat ${race.enemyFastest.name}.`);
    for (const ord of race.order) if (ord.p < 0.5) reasons.push(`${mine[ord.b].name} often moves before ${mine[ord.a].name} (${Math.round(ord.p * 100)}% in order); tune speed so the buff or break lands first.`);
    reasons.push(kill.kills.length ? `First rotation likely kills ${kill.kills.join(", ")} (~${Math.round(kill.share * 100)}% of their HP${kill.defBreakFirst ? ", with Defense Break" : ""}).`
      : `First rotation takes ~${Math.round(kill.share * 100)}% of their HP; expect a longer fight.`);
    if (gearRatio < 0.9) reasons.push(`Your gear score averages ${Math.round(myGs)} against about ${Math.round(enemyGs)} for this band.`);
    for (const w of t.syn.warnings.slice(0, 2)) reasons.push(w);
    return {
      heroIds: t.team.map((m) => m.hero.id), names: t.team.map((m) => m.hero.name),
      score: Math.round((t.s / best) * 1000) / 10, outlook, answered: t.answered, unanswered: t.unanswered,
      elementAdv: t.adv, elementDisadv: t.dis, race, kill, gearRatio: Math.round(gearRatio * 100) / 100, reasons,
    };
  });
  teams.sort((a, b) => b.outlook - a.outlook || b.score - a.score);
  return { threats, teams: teams.slice(0, o.top ?? 5) };
}

export const THREAT_TAG_LABEL = (tag: string) => TAG_LABELS[tag] ?? tag;
