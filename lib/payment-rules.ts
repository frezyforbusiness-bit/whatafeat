/** Timing rules for paid work. Shared by the server and the UI, so keep it pure. */

/** Silence from the payer after a delivery counts as acceptance. */
export const AUTO_ACCEPT_DAYS = 7;
/** Extra time after the deadline before the payer may cancel undelivered work alone. */
export const LATE_CANCEL_GRACE_DAYS = 3;

const DAY = 86_400_000;
type DateLike = Date | string;
const plusDays = (value: DateLike, days: number) =>
  new Date(new Date(value).getTime() + days * DAY);

export const autoAcceptAt = (deliveredAt: DateLike) => plusDays(deliveredAt, AUTO_ACCEPT_DAYS);

/**
 * The payer can leave alone only when nothing was ever delivered. Once files
 * have been handed over ("Delivered" or "Revision requested") a refund needs the
 * performer's agreement or an operator, otherwise a payer could keep the work
 * and take the money back.
 */
export function canCancelLate(
  contributions: { status: string; deadline?: DateLike | null }[],
  now: Date = new Date(),
) {
  return (
    contributions.length > 0 &&
    contributions.every(
      (c) =>
        c.status === "Pending" &&
        !!c.deadline &&
        plusDays(c.deadline, LATE_CANCEL_GRACE_DAYS).getTime() <= now.getTime(),
    )
  );
}
