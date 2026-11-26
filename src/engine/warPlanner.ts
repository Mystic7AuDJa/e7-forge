// Guild War planner: one counter team per enemy defense, no hero used twice.
//
// Each defense gets its best counter teams from the Counter Planner, then a
// branch-and-bound search picks one team per defense with no shared heroes,
// maximizing total outlook. A defense left without a disjoint team is filled
// by asking the Counter Planner again with the used heroes excluded.
import { counterTeams, type CounterOptions, type CounterTeam, type EnemyEstimate, type Threat } from "./counters";
import type { TeamCandidate } from "./teams";

export interface WarDefense { label: string; enemies: EnemyEstimate[] }

export interface WarPlan {
  rows: { label: string; team: CounterTeam | null; threats: Threat[]; alternatives: number }[];
  total: number;
  /** Heroes left on the bench, best counter value first. */
  unused: string[];
}

export interface WarOptions extends Omit<CounterOptions, "mustInclude" | "exclude" | "top"> {
  /** Counter teams kept per defense for the search. */
  perDefense?: number;
  /** Hero ids that must be in the team for a defense, by defense index. */
  locked?: Record<number, string[]>;
  /** Hero names that must not be used anywhere (already spent this war). */
  exclude?: string[];
}

export function planWar(cands: TeamCandidate[], defenses: WarDefense[], o: WarOptions = {}): WarPlan {
  const k = o.perDefense ?? 10;
  const lockedIds = new Set(Object.values(o.locked ?? {}).flat());
  const lockedNames = new Set(cands.filter((c) => lockedIds.has(c.hero.id)).map((c) => c.hero.name));
  const opts = (i: number, extra: string[] = []): CounterOptions => ({
    ...o, top: k, mustInclude: o.locked?.[i],
    // A hero locked to one defense can't be offered to another.
    exclude: [...(o.exclude ?? []), ...extra, ...[...lockedNames].filter((n) => !cands.some((c) => c.hero.name === n && o.locked?.[i]?.includes(c.hero.id)))],
  });
  const lists = defenses.map((d, i) => counterTeams(cands, d.enemies, "gw", opts(i)));

  // Search harder defenses (lower best outlook) first, so they get first pick of heroes.
  const order = defenses.map((_, i) => i).sort((a, b) => (lists[a].teams[0]?.outlook ?? 0) - (lists[b].teams[0]?.outlook ?? 0));
  const bestOf = lists.map((l) => l.teams[0]?.outlook ?? 0);
  const pick: (CounterTeam | null)[] = defenses.map(() => null);
  let best = { v: -1, pick: [...pick] };
  const used = new Set<string>();
  let nodes = 0;
  const rec = (d: number, v: number) => {
    if (++nodes > 200_000) return;
    if (d === order.length) { if (v > best.v) best = { v, pick: [...pick] }; return; }
    const rest = order.slice(d + 1).reduce((a, i) => a + bestOf[i], 0);
    const i = order[d];
    for (const t of lists[i].teams) {
      if (v + t.outlook + rest <= best.v) break;
      if (t.names.some((n) => used.has(n))) continue;
      t.names.forEach((n) => used.add(n)); pick[i] = t;
      rec(d + 1, v + t.outlook);
      t.names.forEach((n) => used.delete(n)); pick[i] = null;
    }
    // Leaving this defense empty is allowed, so one clash doesn't sink the whole plan.
    if (v + rest > best.v) rec(d + 1, v);
  };
  rec(0, 0);

  const chosen = best.pick;
  const taken = new Set(chosen.flatMap((t) => t?.names ?? []));
  for (const i of order) {
    if (chosen[i]) continue;
    const again = counterTeams(cands, defenses[i].enemies, "gw", { ...opts(i, [...taken]), top: 1 }).teams[0];
    if (again) { chosen[i] = again; again.names.forEach((n) => taken.add(n)); }
  }
  const benched = cands.filter((c) => !taken.has(c.hero.name)).sort((a, b) => b.readiness - a.readiness).map((c) => c.hero.name);
  return {
    rows: defenses.map((d, i) => ({ label: d.label, team: chosen[i], threats: lists[i].threats, alternatives: lists[i].teams.length })),
    total: chosen.reduce((a, t) => a + (t?.outlook ?? 0), 0),
    unused: [...new Set(benched)].slice(0, 20),
  };
}
