// Turns in-game skill text into structured effects: what each skill applies,
// to whom, at what chance, for how long, and when. The game's skill text is
// formulaic ("with a 75% chance to provoke for 1 turn", "increases Combat
// Readiness of all allies by 15%"), so a set of phrase rules covers most of it.
// Anything a rule can't read is kept in `unparsed` so coverage can be checked.

export type EffectKind = "debuff" | "buff" | "action";

export type Who =
  | "target" | "all_enemies" | "two_enemies" | "three_enemies" | "random_enemy" | "enemy_highest_atk"
  | "self" | "ally" | "all_allies" | "allies_except_self" | "lowest_hp_ally";

export type Timing = "on_use" | "start_of_battle" | "start_of_turn" | "end_of_turn" | "trigger" | "passive";

export interface SkillEffect {
  id: string;
  kind: EffectKind;
  who: Who;
  /** 0..1. 1 when the text gives no chance (guaranteed). */
  chance: number;
  turns?: number;
  /** CR %, cooldown turns, buffs dispelled, etc. depending on id. */
  amount?: number;
  timing: Timing;
  /** The text condition the effect hangs on ("a critical hit", "when the target is a Hero"...). */
  when?: string;
  /** Named sub-effect it came from, e.g. "En Passant". */
  via?: string;
  /** Only known from the game's effect code: chance, duration and target are guesses. */
  fromCode?: boolean;
}

export interface ParsedSkill {
  passive: boolean;
  attacks?: Who;
  effects: SkillEffect[];
  /** "max Health", "Speed", "target's max Health"... */
  scaling: string[];
  penetration?: number;
  ignoresRes?: string;
  startsOnCooldown?: boolean;
  unparsed: string[];
  soulburn?: { chance?: number; ignoresRes?: boolean; aoe?: boolean; text: string };
}

const STAT = "Attack|Defense|Speed|Hit Chance|Effect Resistance|Effectiveness|Critical Hit Chance|Critical Hit Damage|Evasion";
const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, all: 99 };
const num = (s: string) => (/^\d+$/.test(s) ? +s : NUM[s.toLowerCase()] ?? 1);

// Status effects. Order matters: longer phrases first.
const STATUS: [RegExp, string, EffectKind][] = [
  [/\bunable to be buffed\b|\bcannot buff\b|\bunbuffable\b/i, "unbuffable", "debuff"],
  [/\bunable to be healed\b|\bunhealable\b|\bunable to recover health\b/i, "unhealable", "debuff"],
  [/\bunable to counterattack\b/i, "no_counter", "debuff"],
  [/\bdecreas\w* (?:the )?Defense\b(?! of the caster)/i, "def_break", "debuff"],
  [/\bdecreas\w* (?:the )?Attack\b(?! of the caster)/i, "atk_down", "debuff"],
  [/\bdecreas\w* (?:the )?Speed\b(?! of the caster)/i, "speed_down", "debuff"],
  [/\bdecreas\w* (?:the )?Hit Chance\b/i, "hit_down", "debuff"],
  [/\bdecreas\w* (?:the )?Effect Resistance\b/i, "res_down", "debuff"],
  [/\bdecreas\w* (?:the )?Critical Hit (?:Chance|Damage)\b/i, "crit_down", "debuff"],
  [/\bredirected provoke\b|\bprovok\w*/i, "provoke", "debuff"],
  [/\bstun\w*/i, "stun", "debuff"],
  [/\bsleep\b|\bto sleep\b/i, "sleep", "debuff"],
  [/\bsilenc\w*/i, "silence", "debuff"],
  [/\brestrict\w*/i, "restrict", "debuff"],
  [/\bbleed\w*/i, "bleed", "debuff"],
  [/\bburn\b|\bburns\b|\bburn effects?\b/i, "burn", "debuff"],
  [/\bpoison\w*/i, "poison", "debuff"],
  [/\bcurse\w*/i, "curse", "debuff"],
  [/\bfrostbite\b/i, "frostbite", "debuff"],
  [/\bpetrif\w*/i, "petrify", "debuff"],
  [/\bbind\b/i, "bind", "debuff"],
  [/\bfear\b/i, "fear", "debuff"],
  [/\bbeguile\w*/i, "beguile", "debuff"],
  [/\bseal(?:ed|ing)?\b(?! spell)/i, "seal", "debuff"],
  [/\binjur(?:y|ies)\b/i, "injury", "debuff"],
  [/\bextinction\b/i, "extinction", "debuff"],
  [/\bdeath sentence\b/i, "death_sentence", "debuff"],
  [/\btarget(?:ing)? them\b|\binflict\w* target\b|\btarget for\b|\bchance to target\b/i, "target", "debuff"],
  [/\bincreas\w* (?:the )?Attack\b|\bincreased Attack\b|\bstackable increased Attack\b/i, "atk_buff", "buff"],
  [/\bincreas\w* (?:the )?Defense\b|\bincreased Defense\b/i, "def_buff", "buff"],
  [/\bincreas\w* (?:the )?Speed\b|\bincreased Speed\b/i, "speed_buff", "buff"],
  [/\bincreas\w* Critical Hit (?:Chance|Damage)\b/i, "crit_buff", "buff"],
  [/\ba ?random buff\b/i, "random_buff", "buff"],
  [/\b(?:a|one) random debuff\b/i, "random_debuff", "debuff"],
  [/\bincreased Effect Resistance\b/i, "res_buff", "buff"],
  [/\bincreased Effectiveness\b/i, "eff_buff", "buff"],
  [/\bincreased Evasion\b|\bevasion\b/i, "evasion", "buff"],
  [/\bincreased Hit Chance\b/i, "hit_buff", "buff"],
  [/\bimmunity\b/i, "immunity", "buff"],
  [/\bmultilayer barrier\b|\bbarrier\b/i, "barrier", "buff"],
  [/\binvincib\w*/i, "invincible", "buff"],
  [/\bimmortal\w*/i, "immortal", "buff"],
  [/\bskill (?:effect )?nullifier\b/i, "nullifier", "buff"],
  [/\bstealth\b/i, "stealth", "buff"],
  [/\bvigor\b/i, "vigor", "buff"],
  [/\bcontinuous heal\w*/i, "continuous_heal", "buff"],
  [/\bvampirism\b/i, "vampirism", "buff"],
  [/\bcounterattack\b(?! (?:the|when|after))|\bcounterattacking stance\b/i, "counter", "buff"],
];

const DEBUFFS = new Set(STATUS.filter((s) => s[2] === "debuff").map((s) => s[1]));

const WHO: [RegExp, Who][] = [
  [/all allies except (?:for )?the caster|other allies|allies except for the caster/i, "allies_except_self"],
  [/all allies|allies' /i, "all_allies"],
  [/the ally with the (?:lowest|least) (?:remaining )?Health/i, "lowest_hp_ally"],
  [/\ban ally\b|\bthe ally\b|\bthe target ally\b/i, "ally"],
  [/the enemy with the highest Attack/i, "enemy_highest_atk"],
  [/\ball enemies\b|\beach enemy\b/i, "all_enemies"],
  [/\bthree enemies\b/i, "three_enemies"],
  [/\btwo enemies\b/i, "two_enemies"],
  [/\ba random enemy\b/i, "random_enemy"],
  [/\bthe caster\b|\bthe caster's\b|\bthemselves\b|\bitself\b/i, "self"],
  [/\bthe enemy\b|\bthe target\b|\bthem\b|\btarget enemy\b/i, "target"],
];

function whoIn(s: string): Who | undefined {
  for (const [re, w] of WHO) if (re.test(s)) return w;
  return undefined;
}

function attackTargets(sentence: string): Who | undefined {
  const m = sentence.match(/\battack\w*\s+(all enemies|two enemies|three enemies|the enemy|an enemy|a random enemy|the target|each enemy)/i)
    ?? sentence.match(/\b(?:to|on) (all enemies)\b/i);
  if (!m) return undefined;
  const t = m[1].toLowerCase();
  if (t === "all enemies" || t === "each enemy") return "all_enemies";
  if (t === "two enemies") return "two_enemies";
  if (t === "three enemies") return "three_enemies";
  if (t === "a random enemy") return "random_enemy";
  return "target";
}

const fromCount = (n?: number): Who | undefined => (n === 3 ? "all_enemies" : n === 2 ? "two_enemies" : n === 1 ? "target" : undefined);

function timingOf(sentence: string): { timing: Timing; when?: string } {
  const s = sentence.trim();
  if (/^at the start of (?:the first )?battle/i.test(s)) return { timing: "start_of_battle" };
  if (/^at the start of (?:the|each|every|the caster's|the caster's own) turn/i.test(s)) return { timing: "start_of_turn" };
  if (/^at the end of (?:the|each|every|the caster's) turn/i.test(s)) return { timing: "end_of_turn" };
  if (/^(?:after|before) (?!being\b)\w+ing\b/i.test(s)) return { timing: "on_use" };
  const m = s.match(/^((?:when|whenever|after|upon|if|every time|each time|while|once)\b[^,]*),/i);
  if (m) return { timing: "trigger", when: m[1] };
  return { timing: "on_use" };
}

const DURATION = /\bfor (\d+|one|two|three) turns?\b/gi;
const CHANCE = /(\d+)% chance(?: each)?(?: to| of)?/gi;

/** Rules for actions that aren't status effects. Each returns effects found in a clause. */
type ActionRule = (c: string) => Omit<SkillEffect, "timing" | "chance">[];

const ACTIONS: ActionRule[] = [
  (c) => {
    const out: Omit<SkillEffect, "timing" | "chance">[] = [];
    for (const m of c.matchAll(/increas\w* (?:the )?Combat Readiness(?: of ([^,.]*?))? by (\d+)%|(?:the caster's |)Combat Readiness(?: of ([^,.]*?))? increases by (\d+)%/gi)) {
      const whoText = m[1] ?? m[3] ?? "";
      const amount = +(m[2] ?? m[4]);
      const w = whoText ? whoIn(whoText) ?? "self" : /caster's Combat Readiness/i.test(m[0]) ? "self" : "self";
      out.push({ id: w === "self" ? "cr_self" : "cr_push", kind: "action", who: w, amount });
    }
    return out;
  },
  (c) => [...c.matchAll(/decreas\w* (?:the )?Combat Readiness(?: of ([^,.]*?))? by (\d+)%/gi)]
    .map((m) => ({ id: "cr_reduce", kind: "action" as const, who: (m[1] && whoIn(m[1])) || "target", amount: +m[2] })),
  (c) => [...c.matchAll(/(?:dispel\w*|remov\w*)\s+(all|one|two|three|a|an|\d+)\s+(?:of the )?(?:\w+ )?(buffs?|debuffs?)(?:[^,.]*?\bfrom ([^,.]*))?/gi)]
    .map((m) => /^debuff/i.test(m[2])
      ? { id: "cleanse", kind: "action" as const, who: (m[3] && whoIn(m[3])) || "self", amount: num(m[1]) }
      : { id: "strip", kind: "action" as const, who: (m[3] && whoIn(m[3])) || "target", amount: num(m[1]) }),
  (c) => [...c.matchAll(/steal\w*\s+(all|one|two|three|a|an|\d+)\s+buffs?/gi)].map((m) => ({ id: "strip", kind: "action" as const, who: "target" as Who, amount: num(m[1]) })),
  (c) => [...c.matchAll(/transfer\w*\s+(?:up to\s+)?(all|one|two|three|a|an|\d+)\s+debuffs?/gi)].map((m) => ({ id: "debuff_transfer", kind: "action" as const, who: "target" as Who, amount: num(m[1]) })),
  (c) => (/\b(?:recover\w*|restor\w*) (?:the )?Health\b|\bheal(?:s|ing)?\b/i.test(c) && !/unable to recover/i.test(c)
    ? [{ id: "heal", kind: "action" as const, who: whoIn(c.slice(c.search(/recover|restor|heal/i))) === "all_allies" ? "all_allies" : (whoIn(c) === "ally" ? "ally" : whoIn(c) === "all_allies" ? "all_allies" : "self") as Who }] : []),
  (c) => (/\b(?:revives?|resurrect\w*)\b/i.test(c) ? [{ id: "revive", kind: "action" as const, who: /\bupon dying\b|the caster revives/i.test(c) ? "self" : "ally" as Who }] : []),
  (c) => (/\b(?:an )?extra turn\b/i.test(c) && !/\bnot\b[^.]*extra turn/i.test(c) ? [{ id: "extra_turn", kind: "action" as const, who: whoIn(c.replace(/.*extra turn/i, "")) === "all_allies" ? "all_allies" : "self" as Who }] : []),
  (c) => (/\bdual attack\b/i.test(c) && !/does not trigger a dual attack|cannot trigger a dual attack/i.test(c) ? [{ id: "dual_attack", kind: "action" as const, who: "ally" as Who }] : []),
  (c) => [...c.matchAll(/decreas\w* (?:the )?skill cooldowns?(?: of ([^,.]*?))? by (\d+|one|two) turns?/gi)]
    .map((m) => ({ id: "cd_reduce", kind: "action" as const, who: (m[1] && whoIn(m[1])) || "self", amount: num(m[2]) })),
  (c) => [...c.matchAll(/increas\w* (?:the )?skill cooldowns?(?: of ([^,.]*?))? by (\d+|one|two) turns?/gi)]
    .map((m) => ({ id: "cd_increase", kind: "action" as const, who: (m[1] && whoIn(m[1])) || "target", amount: num(m[2]) })),
  (c) => (/\bresets? (?:the )?(?:skill )?cooldowns?\b/i.test(c) ? [{ id: "cd_reset", kind: "action" as const, who: "self" as Who }] : []),
  (c) => [...c.matchAll(/(increas|decreas)\w* (?:the )?(buff|debuff) durations?(?: of ([^,.]*?))? by (\d+|one|two) turns?/gi)]
    .map((m) => ({
      id: m[1].toLowerCase() === "increas" ? `${m[2].toLowerCase()}_extend` : `${m[2].toLowerCase()}_cut`,
      kind: "action" as const, who: (m[3] && whoIn(m[3])) || (m[2].toLowerCase() === "buff" && m[1].toLowerCase() === "decreas" ? "target" : "self"), amount: num(m[4]),
    })),
  (c) => (/\bdetonat\w*/i.test(c) ? [{ id: "detonate", kind: "action" as const, who: "target" as Who }] : []),
  (c) => (/\bfixed damage\b/i.test(c) ? [{ id: "fixed_dmg", kind: "action" as const, who: "target" as Who }] : []),
  (c) => (/\bextra attack\b/i.test(c) ? [{ id: "extra_attack", kind: "action" as const, who: "self" as Who }] : []),
  (c) => [...c.matchAll(/decreas\w* Combat Readiness by a random amount between (\d+)% and (\d+)%/gi)]
    .map((m) => ({ id: "cr_reduce", kind: "action" as const, who: "target" as Who, amount: (+m[1] + +m[2]) / 2 })),
  (c) => (/\bdamage share\b|\bshares? (?:the )?damage\b/i.test(c) ? [{ id: "damage_share", kind: "action" as const, who: "all_allies" as Who }] : []),
  // Passives that matter for kill checks and debuff landing.
  (c) => [...c.matchAll(/damage suffered in one attack does not exceed (\d+)% of max Health/gi)].map((m) => ({ id: "dmg_cap", kind: "action" as const, who: "self" as Who, amount: +m[1] })),
  (c) => [...c.matchAll(/(?:grants? )?(\d+)% (?:additional )?damage reduction(?: to ([^,.]*))?|damage suffered (?:is )?decreas\w* by (\d+)%/gi)]
    .map((m) => ({ id: "dmg_reduce", kind: "action" as const, who: (m[2] && whoIn(m[2])) || "self", amount: +(m[1] ?? m[3]) })),
  (c) => (/immune to debuffs which prevent movement|unaffected by debuffs which prevent movement/i.test(c) ? [{ id: "cc_immune", kind: "action" as const, who: "self" as Who }] : []),
  (c) => (/always results in a critical hit/i.test(c) ? [{ id: "always_crit", kind: "action" as const, who: "self" as Who }] : []),
  (c) => [...c.matchAll(new RegExp(`^(?:increases )?(${STAT}|max Health|Health|Critical Hit Resistance|Penetration Resistance)(?: increases)? by (\\d+)%`, "gi"))]
    .map((m) => ({ id: `stat:${m[1].toLowerCase().replace(/^max /, "").replace(/ /g, "_")}`, kind: "action" as const, who: "self" as Who, amount: +m[2] })),
];

/** Splits "Main text. Name: sub-effect text." into the main part and named sub-effects. */
function splitNamed(text: string): { via?: string; text: string }[] {
  const parts: { via?: string; text: string }[] = [];
  const re = /(?:^|\.\s+)([A-Z][\w'’ -]{2,40}):\s/g;
  let last = 0, lastVia: string | undefined;
  for (const m of text.matchAll(re)) {
    const start = m.index! + (m[0].startsWith(".") ? 1 : 0);
    parts.push({ via: lastVia, text: text.slice(last, start).trim() });
    lastVia = m[1].trim();
    last = m.index! + m[0].length;
  }
  parts.push({ via: lastVia, text: text.slice(last).trim() });
  return parts.filter((p) => p.text);
}

/** "increasing Attack and Speed" -> "increasing Attack and increasing Speed" so each stat is read on its own. */
function expandStats(t: string) {
  const re = new RegExp(`\\b(increas\\w*|decreas\\w*)\\s+(${STAT})((?:,\\s*(?:${STAT}))*),?\\s+and\\s+(${STAT})\\b`, "gi");
  return t.replace(re, (_m, verb: string, a: string, mid: string, b: string) => {
    const more = mid.split(",").map((x) => x.trim()).filter(Boolean);
    return [a, ...more, b].map((x) => `${verb} ${x}`).join(" and ");
  });
}

const sentences = (t: string) => t.split(/(?<=[.!?])\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);

/** Clauses inside a sentence: "X, before Y" / "after X, Y" / "X and before Y". */
const clauses = (s: string) => s.split(/,?\s+before\s+|;\s+|,\s+and then\s+|,\s+then\s+/i).map((x) => x.trim()).filter(Boolean);

const MODIFIER = /^(?:damage dealt|the amount|amount recovered|barrier strength|this skill|this attack|penetrates|cannot trigger|when focus|can only be activated|effect chance|the effect|increases effectiveness of this|the severity|ignores|does not|unaffected)/i;

const PASSIVE_LEAD = /^(?:(?:increases|decreases) (?:the )?[\w' ]+? by \d+%|immune to|unaffected by|damage suffered|decreases the amount of Soul|for every|each time|the caster is|this hero|[\w' ]+ (?:increases|decreases) by \d+%)/i;

export function parseSkillText(description: string, soulburnText?: string | null, hint: { targets?: number } = {}): ParsedSkill {
  const out: ParsedSkill = { passive: true, effects: [], scaling: [], unparsed: [] };
  const desc = expandStats(description.replace(/\s+/g, " ").trim());
  for (const sc of desc.matchAll(/proportional to (?:the )?(caster's|target's|caster and the target's)\s+((?:max |lost |current |remaining )?(?:Health|Speed|Defense|Attack|Effectiveness|Effect Resistance|Critical Hit Damage))/gi)) {
    const who = sc[1].toLowerCase().startsWith("target") ? "target's " : sc[1].toLowerCase().includes("and") ? "both " : "";
    const v = `${who}${sc[2]}`;
    if (!out.scaling.includes(v)) out.scaling.push(v);
  }
  const pen = desc.match(/penetrates (?:the target's )?Defense(?: by (\d+)%)?/i);
  if (pen) out.penetration = pen[1] ? +pen[1] / 100 : 1;
  const ign = desc.match(/(?:([^.,]*?),\s*)?ignores Effect Resistance/i);
  if (ign) out.ignoresRes = ign[1]?.trim() || "always";
  if (/begins the first battle with a full skill cooldown/i.test(desc)) out.startsOnCooldown = true;

  const viaChance = new Map<string, number>();
  const viaWhen = new Map<string, { timing: Timing; when?: string }>();
  // A skill is passive when its first sentence is a trigger or a standing stat line;
  // otherwise it is something the hero casts.
  const first = sentences(splitNamed(desc)[0]?.text ?? "")[0] ?? "";
  out.passive = timingOf(first).timing !== "on_use" || PASSIVE_LEAD.test(first);
  for (const part of splitNamed(desc)) {
    let attacks: Who | undefined;
    for (const sent of sentences(part.text)) {
      const { timing: t0, when: w0 } = timingOf(sent);
      attacks = attackTargets(sent) ?? attacks ?? (!part.via && !out.passive && t0 === "on_use" ? fromCount(hint.targets) : undefined);
      if (!out.attacks && attacks && !part.via && t0 === "on_use" && !out.passive) out.attacks = attacks;
      const body = w0 ? sent.slice(sent.indexOf(w0) + w0.length) : sent;
      const allySide = body.match(/\b(?:of|to|from|heal\w*|grant\w*|provides?) (an ally|the ally|all allies|the ally with the lowest Health|all allies except for the caster)\b/i);
      const sentAlly = allySide ? whoIn(allySide[1]) : undefined;
      // non-attack skills name their enemy side in the sentence ("Drives a hard bargain against all enemies")
      const sentEnemy = /\ball enemies\b/i.test(body) ? "all_enemies" as Who : undefined;
      let found = 0;
      for (const m of body.matchAll(/(\d+)% chance to activate ([A-Z][\w'’ -]+?)(?: as|\.|,)/g)) { viaChance.set(m[2].trim(), +m[1] / 100); found++; }
      for (const m of body.matchAll(/\b(?:activat\w*|us(?:es?|ing)) ([A-Z][\w'’!?-]*(?: (?:of (?:the )?)?[A-Z][\w'’!?-]*)*)/g)) {
        if (!viaWhen.has(m[1])) viaWhen.set(m[1], { timing: t0 === "on_use" && w0 ? "trigger" : t0, when: w0 ?? (sent.match(/^(when [^,]+|if [^,]+)/i)?.[1]) });
        found++;
      }
      for (const cl of clauses(body)) {
        const segs = splitByChance(cl);
        for (const seg of segs) {
          const durs = [...seg.text.matchAll(DURATION)].map((d) => ({ at: d.index!, turns: num(d[1]) }));
          const turnsAfter = (pos: number) => durs.find((d) => d.at >= pos)?.turns;
          const when = seg.when ?? w0;
          const base = { timing: t0, when, via: part.via };
          // Status effects. Matched spans are blanked so "unable to counterattack" isn't also read as "counterattack".
          let work = seg.text;
          for (const [re, id, kind] of STATUS) {
            const m = work.match(re);
            if (!m) continue;
            work = work.slice(0, m.index!) + " ".repeat(m[0].length) + work.slice(m.index! + m[0].length);
            if (/^\s*strength/i.test(seg.text.slice(m.index! + m[0].length))) continue;
            const after = seg.text.slice(m.index! + m[0].length, m.index! + m[0].length + 60);
            const before = seg.text.slice(Math.max(0, m.index! - 50), m.index!);
            // "increases Attack of the caster" vs "Damage dealt increases": only status phrases with an object.
            if (kind === "buff" && /^(?:increas)/i.test(m[0]) && !/\b(?:of|to)\b/i.test(after.slice(0, 20)) && !/grant|increasing|increases/i.test(m[0] + before)) continue;
            // "Increases Attack by 30%" is a passive stat line, read by the stat rule below
            if (kind === "buff" && /^\s*by \d+%/i.test(after)) continue;
            if (/not\s+(?:be\s+)?$|cannot\s+$|cannot trigger (?:a )?$|(?:not|cannot be) (?:activated|triggered) by (?:a |an )?$|unaffected by\s+$|immune to\s+$/i.test(before)) continue;
            let who = whoIn(after.split(/,| and | before /i)[0]) ?? whoIn(before.split(/,| and /).pop() ?? "");
            if (kind === "debuff") who = who && who !== "self" && who !== "target" && !["ally", "all_allies", "allies_except_self"].includes(who) ? who : (who === "self" ? "self" : attacks ?? sentEnemy ?? "target");
            else who = who ?? sentAlly ?? "self";
            if (kind === "buff" && who !== "self" && !["ally", "all_allies", "allies_except_self", "lowest_hp_ally"].includes(who)) who = sentAlly ?? "self";
            // "grants skill nullifier once" lasts until used, not for the turns quoted later in the sentence
            const once = /^[^,.]{0,30}\bonce\b/i.test(seg.text.slice(m.index! + m[0].length));
            out.effects.push({ id, kind, who, chance: seg.chance, turns: once ? undefined : turnsAfter(m.index!), ...base });
            found++;
          }
          for (const rule of ACTIONS) for (const e of rule(seg.text)) {
            let who = e.who;
            if ((e.id === "strip" || e.id === "cr_reduce" || e.id === "cd_increase" || e.id === "buff_cut") && who === "target" && (attacks ?? sentEnemy)) who = (attacks ?? sentEnemy)!;
            if ((e.id === "heal" || e.id === "cleanse") && who === "self" && sentAlly) who = sentAlly;
            if (e.id === "cleanse" && who === "target") who = "ally";
            if (e.id === "revive" && w0 && /\bdying\b|\bdies\b|the caster/i.test(w0) && !/\ban? ally\b|\ballies\b/i.test(w0)) who = "self";
            out.effects.push({ ...e, who, chance: seg.chance, ...base });
            found++;
          }
        }
      }
      for (const m of body.matchAll(/\bgrant(?:s|ing)? ([A-Z][\w'’]+(?: (?:of )?[A-Z][\w'’]+)*|escort|cascade|perception|indomitable|block|torrent|rage|deterrence|morale) (?:to|for|once)\b/g)) {
        if (STATUS.some(([re]) => re.test(m[1])) || /^Combat|^Health/.test(m[1])) continue;
        out.effects.push({ id: `unique:${m[1]}`, kind: "buff", who: whoIn(body.slice(m.index! + m[0].length - 4, m.index! + m[0].length + 40)) ?? "self", chance: 1, turns: undefined, timing: t0, when: w0, via: part.via });
        found++;
      }
      if (!found && !MODIFIER.test(sent) && !/proportional to|ignores Effect Resistance/i.test(sent) && !(attackTargets(sent) && !/,/.test(sent.replace(/^[^,]*attack\w*[^,]*,/i, "")))) out.unparsed.push(sent);
    }
  }
  for (const e of out.effects) {
    if (!e.via) continue;
    if (viaChance.has(e.via)) e.chance = Math.round(e.chance * viaChance.get(e.via)! * 100) / 100;
    const vw = viaWhen.get(e.via);
    if (vw && e.timing === "on_use") { e.timing = vw.timing; e.when = e.when ?? vw.when; }
  }
  out.effects = dedupe(out.effects);
  if (soulburnText && !/^none$/i.test(soulburnText)) {
    const c = soulburnText.match(/(?:chance|effect chance)[^.]*?(?:increases? to|to) (\d+)%/i);
    out.soulburn = {
      text: soulburnText,
      chance: c ? +c[1] / 100 : undefined,
      ignoresRes: /ignores effect resistance/i.test(soulburnText) || undefined,
      aoe: /attacks all enemies/i.test(soulburnText) || undefined,
    };
  }
  return out;
}

function splitByChance(clause: string): { text: string; chance: number; when?: string }[] {
  const hits = [...clause.matchAll(CHANCE)];
  if (!hits.length) return [{ text: clause, chance: 1 }];
  const out: { text: string; chance: number; when?: string }[] = [];
  if (hits[0].index! > 0) out.push({ text: clause.slice(0, hits[0].index!), chance: 1 });
  hits.forEach((h, i) => {
    const end = i + 1 < hits.length ? hits[i + 1].index! : clause.length;
    const prefix = (i === 0 ? clause.slice(0, h.index!) : clause.slice(hits[i - 1].index!, h.index!));
    const cond = prefix.match(/\b(a critical hit|when [^,]+|if [^,]+|against [^,]+|upon [^,]+)\s*(?:will have|,)?\s*(?:a|an|has a)?\s*$/i);
    out.push({ text: clause.slice(h.index!, end), chance: Math.min(1, +h[1] / 100), when: cond?.[1] });
  });
  // "inflicting X and a 85% chance to Y": the part before the chance is guaranteed, already pushed above.
  return out.map((s, i) => (i > 0 && out[0].chance === 1 && s.text.startsWith(out[0].text) ? s : s));
}

function dedupe(effects: SkillEffect[]) {
  const best = new Map<string, SkillEffect>();
  for (const e of effects) {
    const k = [e.id, e.who, e.chance, e.amount ?? "", e.timing, e.via ?? "", e.when ?? ""].join("|");
    const had = best.get(k);
    if (!had || (had.turns == null && e.turns != null)) best.set(k, e);
  }
  return [...best.values()];
}

export const isDebuff = (id: string) => DEBUFFS.has(id);
