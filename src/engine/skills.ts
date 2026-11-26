// Read side of data/skill-catalog.json: per-hero skill effects with chances,
// durations, targets and timing (see scripts/build-skill-catalog.ts).
import type { SkillEffect, Who } from "./skillText";
import type { HeroData } from "./types";

export interface CatalogSkill {
  name?: string;
  text?: string;
  sb?: string;
  cd?: number;
  targets?: number;
  pow?: number;
  passive?: boolean;
  attacks?: Who;
  scaling?: string[];
  pen?: number;
  ignoresRes?: string;
  firstCd?: boolean;
  sbFx?: { chance?: number; ignoresRes?: boolean; aoe?: boolean; text: string };
  unparsed?: string[];
  effects: SkillEffect[];
}
export type Kit = Partial<Record<"S1" | "S2" | "S3", CatalogSkill>>;
export interface SkillCatalog { meta: Record<string, unknown>; heroes: Record<string, Kit> }

export type KitEffect = SkillEffect & { skill: "S1" | "S2" | "S3" };

const ENEMY_SIDE = new Set<Who>(["target", "all_enemies", "two_enemies", "three_enemies", "random_enemy", "enemy_highest_atk"]);
const ALLY_SIDE = new Set<Who>(["ally", "all_allies", "allies_except_self", "lowest_hp_ally"]);
export const onEnemies = (e: SkillEffect) => ENEMY_SIDE.has(e.who);
export const onAllies = (e: SkillEffect) => ALLY_SIDE.has(e.who);

export function kitEffects(hd: Pick<HeroData, "kit"> | undefined, id?: string): KitEffect[] {
  const out: KitEffect[] = [];
  for (const k of ["S1", "S2", "S3"] as const) for (const e of hd?.kit?.[k]?.effects ?? []) if (!id || e.id === id) out.push({ ...e, skill: k });
  return out;
}

/** Best chance this hero has to apply `id`, before the hit-chance roll. 0 when it can't. */
export function bestChance(hd: Pick<HeroData, "kit"> | undefined, id: string): number {
  return Math.max(0, ...kitEffects(hd, id).map((e) => e.chance));
}

/** Skill hits several enemies and actually deals damage (pow > 0). */
export function aoeDamage(hd: Pick<HeroData, "skills" | "kit"> | undefined): boolean {
  for (const k of ["S1", "S2", "S3"] as const) {
    const s = hd?.skills?.[k] as { targets?: number; pow?: number } | undefined;
    if (s?.pow && s.targets === 3) return true;
    const c = hd?.kit?.[k];
    if (c?.attacks === "all_enemies" && !c.passive && (c.pow ?? s?.pow)) return true;
  }
  return false;
}

/**
 * Combat Readiness the hero can move on its first turn or before it:
 * `push` to allies, `self` gain, and `reduce` on enemies (all in %).
 * Uses S1 and S3 unless S3 starts on cooldown, plus start-of-battle effects.
 */
export function openerCr(hd: Pick<HeroData, "kit"> | undefined) {
  const r = { push: 0, self: 0, reduce: 0 };
  for (const k of ["S1", "S2", "S3"] as const) {
    const s = hd?.kit?.[k];
    if (!s) continue;
    if (k === "S3" && s.firstCd) continue;
    for (const e of s.effects) {
      if (e.timing !== "on_use" && e.timing !== "start_of_battle") continue;
      if (e.when || !e.amount) continue;
      const a = e.amount * e.chance;
      if (e.id === "cr_push" && onAllies(e)) r.push = Math.max(r.push, a);
      else if (e.id === "cr_self") r.self = Math.max(r.self, a);
      else if (e.id === "cr_reduce" && onEnemies(e)) r.reduce = Math.max(r.reduce, a);
    }
  }
  return r;
}

const DERIVED = new Set([
  "def_break", "atk_buff", "speed_buff", "crit_buff", "def_buff", "atk_down", "speed_down", "hit_down", "stun", "sleep",
  "provoke", "silence", "unbuffable", "unhealable", "immunity", "barrier", "invincible", "immortal", "nullifier", "counter",
  "restrict", "bleed", "burn", "poison", "seal", "target", "extinction", "stealth", "evasion", "strip", "cleanse", "heal",
  "revive", "extra_turn", "dual_attack", "detonate", "fixed_dmg", "cd_reduce", "cd_increase", "cr_reduce",
]);

/** Functional tags read from the catalogue, so the counter rules see what the skills really do. */
export function catalogTags(hd: Pick<HeroData, "skills" | "kit">): string[] {
  const tags = new Set<string>();
  for (const e of kitEffects(hd)) {
    if (e.fromCode) continue;
    if (e.id === "cr_push" && onAllies(e)) tags.add("cr_push");
    else if (e.id === "cr_self") tags.add("cr_self");
    else if (e.id === "cd_reduce" && !onAllies(e)) continue;
    else if (e.id === "cleanse" && !onAllies(e) && e.who !== "self") continue;
    else if (DERIVED.has(e.id)) tags.add(e.id);
  }
  if (aoeDamage(hd)) tags.add("aoe");
  return [...tags];
}
