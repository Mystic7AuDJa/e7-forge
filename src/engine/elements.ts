// Elements and their match-ups. Game data names Earth "wind" and the newest
// element "aether"; everything here uses those keys.
//
// Covenant (fire, ice, earth) beat each other in a loop and Aether.
// Moonlight (light, dark) beat each other. Aether beats both Moonlight elements.

export const ELEMENTS = ["fire", "ice", "wind", "light", "dark", "aether"] as const;
export type Element = (typeof ELEMENTS)[number];

export const ELEMENT_LABEL: Record<string, string> = {
  fire: "Fire", ice: "Ice", wind: "Earth", earth: "Earth", water: "Ice", light: "Light", dark: "Dark", aether: "Aether", ether: "Aether",
};
export const ELEMENT_COLOR: Record<string, string> = {
  fire: "#e8664d", ice: "#5aa8f0", wind: "#6cc56a", light: "#e9c95b", dark: "#a674e0", aether: "#e3e8f2",
};

const BEATS: Record<string, readonly string[]> = {
  fire: ["wind", "aether"], wind: ["ice", "aether"], ice: ["fire", "aether"],
  light: ["dark"], dark: ["light"], aether: ["light", "dark"],
};

/** Normalizes guide and in-game spellings (earth, water, ether…) to the game-data keys. */
export function normElement(e?: string | null): string | undefined {
  if (!e) return undefined;
  const x = e.toLowerCase();
  return ({ earth: "wind", grass: "wind", nature: "wind", water: "ice", cold: "ice", flame: "fire", red: "fire", ether: "aether" } as Record<string, string>)[x] ?? x;
}

/** True when an attacker of element `a` has the advantage over a defender of element `d`. */
export function hasAdvantage(a?: string | null, d?: string | null): boolean {
  const x = normElement(a), y = normElement(d);
  return !!x && !!y && (BEATS[x]?.includes(y) ?? false);
}
