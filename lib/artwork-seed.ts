export const normalizeSeed = (seed: string) => seed.trim().toLowerCase();

/** FNV-1a: small, stable across server and browser. */
export function hashSeed(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return (h ^ (h >>> 15)) >>> 0;
}

/** "Lil Nova" → "LN", "sora" → "S". */
export function initials(name: string) {
  const words = name.trim().split(/[\s._-]+/).filter(Boolean);
  return words.slice(0, 2).map((w) => Array.from(w)[0]).join("").toUpperCase();
}
