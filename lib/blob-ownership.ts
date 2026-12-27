import { UserError } from "./user-error.ts";

/**
 * Artwork and the profile demo are part of the onboarding wizard, so only
 * collaboration deliveries need a finished profile.
 */
export function uploadNeedsOnboarding(kind: "demo" | "delivery" | "artwork") {
  return kind === "delivery";
}

/**
 * Ownership comes from Blob's own pathname, never from a parallel client field.
 */
export function assertOwnedBlobPath(
  meta: { pathname: string },
  opts: { userId: string; kind: "demo" | "delivery" | "artwork" },
) {
  const prefix =
    opts.kind === "demo"
      ? `demos/${opts.userId}/`
      : opts.kind === "artwork"
        ? `artwork/${opts.userId}/`
        : `deliveries/${opts.userId}/`;
  if (!meta.pathname.startsWith(prefix)) {
    throw new UserError("Invalid upload.");
  }
}
