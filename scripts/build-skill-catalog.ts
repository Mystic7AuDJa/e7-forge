// Builds data/skill-catalog.json: every hero skill with its text and the effects
// parsed from it. Run after refreshing the inputs:
//   tsx scripts/build-skill-catalog.ts <EXCOFF repo checkout>
// Inputs: EXCOFF web/messages/skills/en.json (skill text, MIT) and
// api/database/data/custom_heroes.json (cooldowns for a few heroes), plus our
// own data/herodata.json (targets, multipliers) and data/hero-effects.json
// (game effect codes, used to cross-check the parse).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { parseSkillText, isDebuff, type SkillEffect } from "../src/engine/skillText";
import { EFFECT_CODE_TAG } from "../src/engine/tagger";

const repo = process.argv[2];
if (!repo) { console.error("usage: tsx scripts/build-skill-catalog.ts <path to EXCOFF checkout>"); process.exit(1); }
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const texts = read(join(repo, "web/messages/skills/en.json"));
const custom = read(join(repo, "api/database/data/custom_heroes.json"));
const heroes = read("data/herodata.json");
const codes = read("data/hero-effects.json");

let commit = "";
try { commit = execFileSync("git", ["-C", repo, "log", "-1", "--format=%h %cs"], { encoding: "utf8" }).trim(); } catch { /* not a git checkout */ }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const textBy = new Map(Object.keys(texts).map((k) => [norm(k), texts[k]]));
const cdBy = new Map<string, Record<string, number>>();
for (const v of Object.values<any>(custom)) {
  if (!v?.name || !v.skills) continue;
  const cds: Record<string, number> = {};
  for (const [k, s] of Object.entries<any>(v.skills)) if (typeof s.cooldown === "number") cds[k] = s.cooldown;
  cdBy.set(norm(v.name), cds);
}

const out: Record<string, Record<string, any>> = {};
const missingText: string[] = [];
let skills = 0, withEffects = 0, codeTotal = 0, codeHit = 0, unparsed = 0, cdKnown = 0;

for (const [name, h] of Object.entries<any>(heroes)) {
  const t = textBy.get(norm(name));
  if (!t) missingText.push(name);
  const cds = cdBy.get(norm(name)) ?? {};
  const row: Record<string, any> = {};
  for (const k of ["S1", "S2", "S3"]) {
    const hs = h.skills?.[k];
    const ts = t?.skills?.[k];
    if (!hs && !ts) continue;
    skills++;
    const p = ts ? parseSkillText(ts.description, ts.soulburn_effect, { targets: hs?.targets }) : null;
    const effects: SkillEffect[] = p?.effects ?? [];
    const have = new Set(effects.map((e) => e.id));
    for (const c of [...(codes[name]?.[k]?.buffs ?? []), ...(codes[name]?.[k]?.debuffs ?? [])]) {
      const id = EFFECT_CODE_TAG[c];
      if (!id) continue;
      codeTotal++;
      if (have.has(id)) { codeHit++; continue; }
      have.add(id);
      const debuff = isDebuff(id);
      effects.push({ id, kind: debuff ? "debuff" : "buff", who: debuff ? "target" : "self", chance: 1, timing: "on_use", fromCode: true });
    }
    if (effects.length) withEffects++;
    unparsed += p?.unparsed.length ?? 0;
    if (cds[k] != null) cdKnown++;
    const s: Record<string, any> = { name: ts?.name, text: ts?.description };
    if (ts?.soulburn_effect) s.sb = ts.soulburn_effect;
    if (cds[k] != null) s.cd = cds[k];
    if (hs?.targets) s.targets = hs.targets;
    if (hs?.pow) s.pow = hs.pow;
    if (p) {
      s.passive = p.passive;
      if (p.attacks) s.attacks = p.attacks;
      if (p.scaling.length) s.scaling = p.scaling;
      if (p.penetration) s.pen = p.penetration;
      if (p.ignoresRes) s.ignoresRes = p.ignoresRes;
      if (p.startsOnCooldown) s.firstCd = true;
      if (p.soulburn) s.sbFx = p.soulburn;
      if (p.unparsed.length) s.unparsed = p.unparsed;
    }
    s.effects = effects;
    row[k] = s;
  }
  out[name] = row;
}

const meta = {
  built: new Date().toISOString().slice(0, 10),
  sources: [
    { what: "skill text and soulburn text (fully enhanced)", from: "EXCOFF E7 Builder and Guides, web/messages/skills/en.json", license: "MIT", commit },
    { what: "cooldowns for a few heroes", from: "EXCOFF custom_heroes.json", license: "MIT", commit },
    { what: "targets and multipliers", from: "data/herodata.json (Fribbels optimizer data)" },
    { what: "effect codes used to cross-check", from: "data/hero-effects.json (EXCOFF, MIT)" },
  ],
  heroes: Object.keys(out).length,
  skills,
  skillsWithEffects: withEffects,
  effectCodesMatched: `${codeHit}/${codeTotal}`,
  unparsedSentences: unparsed,
  cooldownsKnown: cdKnown,
  missingText,
};
writeFileSync("data/skill-catalog.json", JSON.stringify({ meta, heroes: out }));
console.log(meta);
