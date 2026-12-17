// Guild War defense teams the player has committed to. Their heroes are taken
// out of later suggestions, since a hero can only defend once.

export interface DefenseTeam { id: string; heroIds: string[]; setAt: string }

export const lockedHeroIds = (teams: DefenseTeam[] | undefined) => new Set((teams ?? []).flatMap((t) => t.heroIds));

/** Adds a team; heroes already on another team are skipped so no hero is used twice. */
export function setDefenseTeam(teams: DefenseTeam[] | undefined, heroIds: string[], now = new Date()): DefenseTeam[] {
  const locked = lockedHeroIds(teams);
  const ids = [...new Set(heroIds)].filter((id) => !locked.has(id));
  if (!ids.length) return teams ?? [];
  return [...(teams ?? []), { id: `t${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`, heroIds: ids, setAt: now.toISOString() }];
}

/** Takes one hero off a team; a team left empty is dissolved. */
export function removeDefenseHero(teams: DefenseTeam[] | undefined, teamId: string, heroId: string): DefenseTeam[] {
  return (teams ?? []).map((t) => (t.id === teamId ? { ...t, heroIds: t.heroIds.filter((h) => h !== heroId) } : t)).filter((t) => t.heroIds.length);
}

export const dissolveDefenseTeam = (teams: DefenseTeam[] | undefined, teamId: string) => (teams ?? []).filter((t) => t.id !== teamId);
