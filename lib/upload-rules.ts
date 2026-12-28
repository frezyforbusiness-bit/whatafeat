import { UserError } from "./user-error.ts";

export type UploadKind = "demo" | "delivery" | "artwork";

/** Files travel in parts so a slow phone never holds one long request open. */
export const PART_BYTES = 8 * 1024 * 1024;

const MB = 1024 * 1024;
const RULES = {
  demo: { prefix: "demos", max: 100 * MB },
  artwork: { prefix: "artwork", max: 10 * MB },
  delivery: { prefix: "deliveries", max: 500 * MB },
} as const;

const AUDIO = ["audio/mpeg", "audio/wav", "audio/x-wav", "audio/mp3"];
const IMAGE = ["image/jpeg", "image/png", "image/webp"];

export function parseUploadKind(value: unknown): UploadKind {
  if (value === "demo" || value === "delivery" || value === "artwork") return value;
  throw new UserError("Unknown upload kind.");
}

export function assertUpload(kind: UploadKind, file: { name: string; type: string; size: number }) {
  const limit = RULES[kind].max;
  if (!Number.isFinite(file.size) || file.size <= 0) throw new UserError("This file is empty.");
  if (file.size > limit) throw new UserError(`This file is too big. The limit is ${limit / MB} MB.`);
  const ok =
    kind === "demo"
      ? AUDIO.includes(file.type)
      : kind === "artwork"
        ? IMAGE.includes(file.type)
        : file.type.startsWith("audio/") || file.name.toLowerCase().endsWith(".zip");
  if (ok) return;
  throw new UserError(
    kind === "demo"
      ? "Choose an MP3 or WAV demo."
      : kind === "artwork"
        ? "Choose a JPEG, PNG or WebP image."
        : "Choose audio or ZIP files.",
  );
}

export function maxParts(kind: UploadKind) {
  return Math.ceil(RULES[kind].max / PART_BYTES);
}

/** The user's own folder, plus a random id so names never collide or get guessed. */
export function uploadPath(kind: UploadKind, userId: string, name: string, id: string) {
  const safe = name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100) || "file";
  return `${RULES[kind].prefix}/${userId}/${id}-${safe}`;
}

/** The path is what storage itself reports or signs, checked against the signed-in user. */
export function assertOwnedPath(pathname: string, opts: { userId: string; kind: UploadKind }) {
  const folder = `${RULES[opts.kind].prefix}/${opts.userId}/`;
  if (!pathname.startsWith(folder) || pathname.slice(folder.length).includes("/")) {
    throw new UserError("Invalid upload.");
  }
}

/** Photo and demo are part of onboarding; only deliveries need a finished profile. */
export function uploadNeedsOnboarding(kind: UploadKind) {
  return kind === "delivery";
}
