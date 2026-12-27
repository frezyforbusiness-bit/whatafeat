import { PROFILE_GENRES } from "./profile-constants.ts";

export const ALL_GENRES = "All sounds";
/** Discovery uses the same vocabulary artists pick from on their profile. */
export const GENRE_FILTERS: string[] = [ALL_GENRES, ...PROFILE_GENRES];

/** Names stored before profiles and filters shared one list. */
const ALIASES: Record<string, string> = { "alternative r&b": "r&b", rap: "hip-hop" };

export function normalizeGenre(genre: string) {
  const key = genre.trim().toLowerCase();
  return ALIASES[key] ?? key;
}

/** Maps a stored name or an old link to one of the listed genres. */
export function listedGenre(genre: string, fallback: string) {
  const key = normalizeGenre(genre);
  return (PROFILE_GENRES as readonly string[]).includes(key) ? key : fallback;
}

export function matchesGenre(selected: string, genres: string[]) {
  if (selected === ALL_GENRES) return true;
  const wanted = normalizeGenre(selected);
  return genres.some((g) => normalizeGenre(g) === wanted);
}
