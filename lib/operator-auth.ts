import { timingSafeEqual } from "node:crypto";

/** Money endpoints stay closed when no secret is configured. */
export function operatorAuthorized(header: string | null, secret: string | undefined) {
  if (!secret) return false;
  const given = Buffer.from(header ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
