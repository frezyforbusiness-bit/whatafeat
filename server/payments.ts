// Server-only payment helpers. Imported by Server Actions and the Stripe
// webhook; never reachable directly from the browser.
import { UserError } from "@/lib/user-error";
import { and, asc, eq, inArray, isNotNull, isNull, lt, max, or, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { getDb, type Database } from "@/db";
import {
  artistProfiles,
  collaborationParticipants,
  collaborations,
  contributions,
  deliveries,
} from "@/db/schema";
import type { Terms } from "@/domain/model";
import { decideIncomingPayment, settlementAction } from "@/lib/payment-decisions";
import { AUTO_ACCEPT_DAYS, canCancelLate } from "@/lib/payment-rules";
import { captureException } from "@/lib/monitoring";
import { appUrl, canReceivePayouts, getStripe, platformFeeCents } from "@/server/stripe";

const MAX_SETTLEMENT_ATTEMPTS = 25;
/** States in which held money may still move. Excludes "disputed" on purpose. */
const OPEN_SETTLEMENT = ["none", "release_pending", "refund_pending"] as const;

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Creates (or reuses) the performer's Connect Express account and returns an
 * onboarding link. Artists must finish this before they can be paid.
 */
export async function ensureConnectAccount(profileId: string, email: string | null) {
  const db = getDb();
  const stripe = getStripe();
  const [profile] = await db
    .select()
    .from(artistProfiles)
    .where(eq(artistProfiles.id, profileId))
    .limit(1);
  if (!profile) throw new UserError("Artist profile missing.");

  let accountId = profile.stripeAccountId;
  if (!accountId) {
    const account = await stripe.accounts.create({
      type: "express",
      email: email ?? undefined,
      business_type: "individual",
      capabilities: { transfers: { requested: true } },
      metadata: { artistProfileId: profile.id },
    });
    accountId = account.id;
    await db
      .update(artistProfiles)
      .set({ stripeAccountId: accountId, updatedAt: new Date() })
      .where(eq(artistProfiles.id, profile.id));
  }

  const link = await stripe.accountLinks.create({
    account: accountId,
    refresh_url: `${appUrl()}/settings?connect=refresh`,
    return_url: `${appUrl()}/settings?connect=done`,
    type: "account_onboarding",
  });
  return { url: link.url, accountId };
}

/** Re-reads Connect status from Stripe and caches the payout capability. */
export async function syncConnectStatus(profileId: string) {
  const db = getDb();
  const [profile] = await db
    .select()
    .from(artistProfiles)
    .where(eq(artistProfiles.id, profileId))
    .limit(1);
  if (!profile?.stripeAccountId) return { payoutsEnabled: false };

  const account = await getStripe().accounts.retrieve(profile.stripeAccountId);
  const enabled = canReceivePayouts(account);
  await db
    .update(artistProfiles)
    .set({ stripePayoutsEnabled: enabled, updatedAt: new Date() })
    .where(eq(artistProfiles.id, profile.id));
  return { payoutsEnabled: enabled };
}

/**
 * Starts escrow for a paid collaboration.
 *
 * The charge lands on the platform account — no `transfer_data` — so the money
 * is held until the delivery is approved. Only the returned URL goes back to the
 * browser; the collaboration stays "Awaiting payment" until the webhook fires.
 *
 * Card-only: async methods would leave the collab stuck until a second event,
 * which we handle but do not advertise.
 */
export async function createCheckoutSession(collaborationId: string, payerProfileId: string) {
  const db = getDb();
  const stripe = getStripe();

  const [c] = await db
    .select()
    .from(collaborations)
    .where(eq(collaborations.id, collaborationId))
    .limit(1);
  if (!c) throw new UserError("Collaboration not found.");
  if (c.payerArtistId !== payerProfileId) throw new UserError("Only the payer can pay.");
  if (c.status !== "Awaiting payment") throw new UserError("This collaboration is not awaiting payment.");
  if (c.paidAt) throw new UserError("This collaboration is already paid.");

  const agreement = c.agreement as Terms;
  const amount = c.amountCents || agreement.price;
  if (!Number.isInteger(amount) || amount <= 0) throw new UserError("Invalid amount.");

  const performer = await performerFor(c.id, c.payerArtistId);
  if (!performer.stripeAccountId || !performer.stripePayoutsEnabled) {
    throw new UserError(`${performer.name} has not finished payout setup yet.`);
  }

  const transferGroup = c.stripeTransferGroup ?? `collab_${c.id}`;

  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      // Restrict to sync methods so activation does not depend on a second event.
      payment_method_types: ["card"],
      client_reference_id: c.id,
      success_url: `${appUrl()}/collaborations/${c.id}?paid=1`,
      cancel_url: `${appUrl()}/collaborations/${c.id}?paid=0`,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "eur",
            unit_amount: amount,
            product_data: { name: agreement.title || "Feature collaboration" },
          },
        },
      ],
      payment_intent_data: {
        transfer_group: transferGroup,
        metadata: { collaborationId: c.id },
      },
      metadata: { collaborationId: c.id },
    },
    // Retrying the button must not open a second charge for the same attempt.
    { idempotencyKey: `checkout_${c.id}_${amount}` },
  );

  await db
    .update(collaborations)
    .set({
      amountCents: amount,
      platformFeeCents: platformFeeCents(amount),
      stripeCheckoutSessionId: session.id,
      stripeTransferGroup: transferGroup,
    })
    .where(eq(collaborations.id, c.id));

  return { url: session.url };
}

/** Best-effort close of an open Checkout after the collab is cancelled unpaid. */
export async function expireOpenCheckout(collaborationId: string) {
  const db = getDb();
  const [c] = await db
    .select()
    .from(collaborations)
    .where(eq(collaborations.id, collaborationId))
    .limit(1);
  if (!c?.stripeCheckoutSessionId || c.paidAt) return;
  try {
    await getStripe().checkout.sessions.expire(c.stripeCheckoutSessionId);
  } catch (error) {
    // Already complete / expired: the webhook path handles late money.
    console.warn("Checkout expire skipped", collaborationId, (error as Error).message);
  }
}

/**
 * Webhook side of payment confirmation. Idempotent.
 *
 * - Awaiting payment → Active + start the delivery clock.
 * - Cancelled (or any non-activatable state) with a late charge → record the
 *   PaymentIntent and enqueue a recoverable refund. Never silently drop money.
 */
export async function markCollaborationPaid(input: {
  collaborationId: string;
  paymentIntentId: string;
}) {
  const db = getDb();
  let refundNow = false;
  let duplicateCharge = false;

  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select id from collaborations where id = ${input.collaborationId} for update`,
    );
    const [c] = await tx
      .select()
      .from(collaborations)
      .where(eq(collaborations.id, input.collaborationId))
      .limit(1);
    if (!c) return;

    // A second charge for work that is already paid is never ours to keep.
    if (c.paidAt && c.stripePaymentIntentId !== input.paymentIntentId) {
      duplicateCharge = true;
      return;
    }

    const decision = decideIncomingPayment(c);

    if (decision === "noop") return;

    if (decision === "enqueue_refund") {
      await tx
        .update(collaborations)
        .set({
          settlementStatus: "refund_pending",
          settlementNextAttemptAt: new Date(),
        })
        .where(eq(collaborations.id, c.id));
      refundNow = true;
      return;
    }

    if (decision === "activate") {
      const agreement = c.agreement as Terms;
      await tx
        .update(collaborations)
        .set({
          status: "Active",
          paidAt: new Date(),
          stripePaymentIntentId: input.paymentIntentId,
        })
        .where(eq(collaborations.id, c.id));

      const deadline = new Date(Date.now() + (agreement.days || 7) * 86400000);
      await tx
        .update(contributions)
        .set({ deadlineAt: deadline })
        .where(eq(contributions.collaborationId, c.id));
      return;
    }

    // record_and_refund — late payment after cancel / unexpected state
    await tx
      .update(collaborations)
      .set({
        paidAt: new Date(),
        stripePaymentIntentId: input.paymentIntentId,
        settlementStatus: "refund_pending",
        settlementNextAttemptAt: new Date(),
        settlementLastError: null,
      })
      .where(eq(collaborations.id, c.id));
    refundNow = true;
  });

  if (duplicateCharge) {
    // Throwing makes Stripe redeliver the event, so a failure here is retried.
    await getStripe().refunds.create(
      { payment_intent: input.paymentIntentId },
      { idempotencyKey: `refund_duplicate_${input.paymentIntentId}` },
    );
    await captureException(new Error("Duplicate charge refunded"), {
      tags: { area: "duplicate_charge", collaborationId: input.collaborationId },
    });
    return;
  }

  if (refundNow) {
    try {
      await settleCollaboration(input.collaborationId);
    } catch (error) {
      await captureException(error, {
        tags: { area: "late_refund", collaborationId: input.collaborationId },
      });
    }
  }
}

/**
 * Marks held money as ready to move. Runs inside the transaction that completes
 * or cancels the work, so the decision and the queue entry commit together.
 * No-op for trades (never paid) and for chargebacks.
 */
export async function queueSettlement(
  tx: Tx,
  collaborationId: string,
  action: "release" | "refund",
) {
  await tx
    .update(collaborations)
    .set({
      settlementStatus: action === "release" ? "release_pending" : "refund_pending",
      settlementNextAttemptAt: new Date(),
      settlementLastError: null,
    })
    .where(
      and(
        eq(collaborations.id, collaborationId),
        isNotNull(collaborations.paidAt),
        inArray(collaborations.settlementStatus, [...OPEN_SETTLEMENT]),
      ),
    );
}

/**
 * Approves one contribution and completes the collaboration when it was the
 * last. The caller must hold the collaboration row lock.
 */
export async function approveContribution(
  tx: Tx,
  collaborationId: string,
  contributionId: string,
) {
  await tx
    .update(contributions)
    .set({ status: "Approved" })
    .where(eq(contributions.id, contributionId));
  // Re-read under the row lock: this sees any sibling approval committed by a
  // concurrent request rather than a stale snapshot.
  const all = await tx
    .select({ status: contributions.status })
    .from(contributions)
    .where(eq(contributions.collaborationId, collaborationId));
  if (!all.every((row) => row.status === "Approved")) return false;
  await tx
    .update(collaborations)
    .set({ status: "Completed" })
    .where(eq(collaborations.id, collaborationId));
  await queueSettlement(tx, collaborationId, "release");
  return true;
}

/**
 * Moves held money according to the collaboration status: Completed pays the
 * performer, Cancelled refunds the payer. Safe to call at any time and more than
 * once. Failures stay queued with a backoff and are rethrown.
 */
export async function settleCollaboration(collaborationId: string) {
  const db = getDb();
  const [c] = await db
    .select()
    .from(collaborations)
    .where(eq(collaborations.id, collaborationId))
    .limit(1);
  if (!c) return;
  const action = settlementAction(c);
  if (!action) return;

  try {
    if (action === "release") await release(c);
    else await refund(c);
  } catch (error) {
    await markSettlementFailure(
      c.id,
      action === "release" ? "release_pending" : "refund_pending",
      (error as Error).message,
    );
    await captureException(error, {
      tags: { area: action === "release" ? "release_escrow" : "refund", collaborationId },
    });
    throw error;
  }
}

type CollaborationRow = typeof collaborations.$inferSelect;

/*
 * Stripe replays the stored response, errors included, for a reused idempotency
 * key. Keys therefore carry the attempt number, and each attempt first looks for
 * money already moved by an earlier one whose response was lost.
 */
async function release(c: CollaborationRow) {
  const db = getDb();
  const stripe = getStripe();
  const payout = c.amountCents - c.platformFeeCents;
  let transferId: string | null = null;

  if (payout > 0) {
    const performer = await performerFor(c.id, c.payerArtistId);
    if (!performer.stripeAccountId) throw new Error("Performer has no Stripe account.");
    if (!c.stripePaymentIntentId) throw new Error("Payment reference missing.");

    const transferGroup = c.stripeTransferGroup ?? `collab_${c.id}`;
    const previous = await stripe.transfers.list({ transfer_group: transferGroup, limit: 10 });
    transferId = previous.data.find((t) => t.metadata?.collaborationId === c.id)?.id ?? null;

    if (!transferId) {
      const intent = await stripe.paymentIntents.retrieve(c.stripePaymentIntentId);
      const charge =
        typeof intent.latest_charge === "string" ? intent.latest_charge : intent.latest_charge?.id;
      if (!charge) throw new Error("Charge not found for this payment.");
      const transfer = await stripe.transfers.create(
        {
          amount: payout,
          currency: "eur",
          destination: performer.stripeAccountId,
          // Ties the payout to this charge: it works before the charge settles
          // and can never spend another collaboration's money.
          source_transaction: charge,
          transfer_group: transferGroup,
          metadata: { collaborationId: c.id },
        },
        { idempotencyKey: `transfer_${c.id}_${c.settlementAttempts}` },
      );
      transferId = transfer.id;
    }
  }

  await db
    .update(collaborations)
    .set({
      stripeTransferId: transferId,
      releasedAt: new Date(),
      settlementStatus: "released",
      settlementLastError: null,
      settlementNextAttemptAt: null,
    })
    .where(eq(collaborations.id, c.id));
}

async function refund(c: CollaborationRow) {
  const db = getDb();
  const stripe = getStripe();
  if (c.stripeTransferId) throw new Error("This work was already paid out.");
  if (!c.stripePaymentIntentId) throw new Error("Payment reference missing.");

  const live = (r: Stripe.Refund) => r.status !== "failed" && r.status !== "canceled";
  const previous = await stripe.refunds.list({
    payment_intent: c.stripePaymentIntentId,
    limit: 10,
  });
  const done =
    previous.data.find(live) ??
    (await stripe.refunds.create(
      { payment_intent: c.stripePaymentIntentId },
      { idempotencyKey: `refund_${c.id}_${c.settlementAttempts}` },
    ));
  if (!live(done)) throw new Error("Stripe could not complete the refund.");

  await db
    .update(collaborations)
    .set({
      stripeRefundId: done.id,
      refundedAt: new Date(),
      settlementStatus: "refunded",
      settlementLastError: null,
      settlementNextAttemptAt: null,
    })
    .where(eq(collaborations.id, c.id));
}

/**
 * Retries settlements whose backoff window has elapsed. Selects on the finished
 * work itself, not only on the queue flag, so payouts lost before the flag was
 * written are recovered too. Trades are never paid and never match.
 */
export async function drainSettlementQueue(limit = 20) {
  const db = getDb();
  const due = await db
    .select({ id: collaborations.id })
    .from(collaborations)
    .where(
      and(
        inArray(collaborations.status, ["Completed", "Cancelled"]),
        inArray(collaborations.settlementStatus, [...OPEN_SETTLEMENT]),
        isNotNull(collaborations.paidAt),
        isNull(collaborations.refundedAt),
        or(
          isNull(collaborations.settlementNextAttemptAt),
          lt(collaborations.settlementNextAttemptAt, new Date()),
        ),
        lt(collaborations.settlementAttempts, MAX_SETTLEMENT_ATTEMPTS),
      ),
    )
    .orderBy(asc(collaborations.settlementAttempts), asc(collaborations.paidAt))
    .limit(limit);

  for (const row of due) {
    try {
      await settleCollaboration(row.id);
    } catch (error) {
      console.error("Settlement retry failed", row.id, error);
    }
  }
  return due.length;
}

/**
 * Accepts paid deliveries the payer has left unanswered. A pending cancellation
 * request pauses this, because then the two artists disagree.
 */
export async function autoAcceptDeliveries(limit = 50) {
  const db = getDb();
  const cutoff = new Date(Date.now() - AUTO_ACCEPT_DAYS * 86_400_000);
  const due = await db
    .select({ id: contributions.id, collaborationId: contributions.collaborationId })
    .from(contributions)
    .innerJoin(collaborations, eq(contributions.collaborationId, collaborations.id))
    .innerJoin(deliveries, eq(deliveries.contributionId, contributions.id))
    .where(
      and(
        eq(contributions.status, "Delivered"),
        eq(collaborations.status, "Active"),
        isNotNull(collaborations.paidAt),
        isNull(collaborations.cancelByArtistId),
        inArray(collaborations.settlementStatus, [...OPEN_SETTLEMENT]),
      ),
    )
    .groupBy(contributions.id, contributions.collaborationId)
    .having(lt(max(deliveries.createdAt), cutoff))
    .limit(limit);

  let accepted = 0;
  for (const row of due) {
    const completed = await db.transaction(async (tx) => {
      await tx.execute(
        sql`select id from collaborations where id = ${row.collaborationId} for update`,
      );
      // The payer may have reacted since the query above.
      const [current] = await tx
        .select({
          status: collaborations.status,
          cancelBy: collaborations.cancelByArtistId,
          contribution: contributions.status,
          deliveredAt: max(deliveries.createdAt),
        })
        .from(contributions)
        .innerJoin(collaborations, eq(contributions.collaborationId, collaborations.id))
        .innerJoin(deliveries, eq(deliveries.contributionId, contributions.id))
        .where(eq(contributions.id, row.id))
        .groupBy(collaborations.id, contributions.id);
      if (
        current?.status !== "Active" ||
        current.cancelBy ||
        current.contribution !== "Delivered" ||
        !current.deliveredAt ||
        current.deliveredAt >= cutoff
      ) {
        return null;
      }
      return approveContribution(tx, row.collaborationId, row.id);
    });
    if (completed === null) continue;
    accepted += 1;
    if (completed) await settleCollaboration(row.collaborationId).catch(() => {});
  }
  return accepted;
}

/** Paid work with an unanswered cancellation request that needs an operator. */
export async function findStalledDisagreements(limit = 20) {
  const db = getDb();
  const rows = await db
    .select({ id: collaborations.id, deadline: contributions.deadlineAt })
    .from(collaborations)
    .innerJoin(contributions, eq(contributions.collaborationId, collaborations.id))
    .where(
      and(
        eq(collaborations.status, "Active"),
        isNotNull(collaborations.paidAt),
        isNotNull(collaborations.cancelByArtistId),
      ),
    );
  // Same grace period as a late cancellation, whatever has been delivered.
  return rows
    .filter((r) => canCancelLate([{ status: "Pending", deadline: r.deadline }]))
    .slice(0, limit)
    .map((r) => r.id);
}

/** Operator decision on paid work: finish it (pay) or cancel it (refund). */
export async function resolveCollaboration(
  collaborationId: string,
  outcome: "release" | "refund",
) {
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.execute(sql`select id from collaborations where id = ${collaborationId} for update`);
    const [c] = await tx
      .select()
      .from(collaborations)
      .where(eq(collaborations.id, collaborationId))
      .limit(1);
    if (!c) throw new UserError("Collaboration not found.");
    if (!c.paidAt) throw new UserError("This collaboration has no payment to resolve.");
    if (c.settlementStatus === "disputed") {
      throw new UserError("A chargeback is open. The bank decides this one.");
    }
    if (c.status !== "Active") throw new UserError("Only active work can be resolved.");
    await tx
      .update(collaborations)
      .set({ status: outcome === "release" ? "Completed" : "Cancelled" })
      .where(eq(collaborations.id, c.id));
    await queueSettlement(tx, c.id, outcome);
  });
  // A Stripe failure stays queued; the decision itself is already saved.
  await settleCollaboration(collaborationId).catch(() => {});
  const [after] = await db
    .select({ status: collaborations.settlementStatus })
    .from(collaborations)
    .where(eq(collaborations.id, collaborationId));
  return after.status;
}

/**
 * Card chargebacks. Freezes held money while the bank decides; a won dispute
 * unfreezes it. Lost ones stay frozen, and money already paid out has to be
 * recovered by hand, so an operator is always told.
 */
export async function recordChargeback(dispute: Stripe.Dispute) {
  const paymentIntentId =
    typeof dispute.payment_intent === "string"
      ? dispute.payment_intent
      : dispute.payment_intent?.id;
  if (!paymentIntentId) return;
  const db = getDb();
  const ofPayment = eq(collaborations.stripePaymentIntentId, paymentIntentId);
  if (dispute.status === "won") {
    await db
      .update(collaborations)
      .set({ settlementStatus: "none", settlementLastError: null, settlementNextAttemptAt: null })
      .where(and(ofPayment, eq(collaborations.settlementStatus, "disputed")));
  } else {
    await db
      .update(collaborations)
      .set({
        settlementStatus: "disputed",
        settlementLastError: `Chargeback ${dispute.id}: ${dispute.status}`,
      })
      .where(and(ofPayment, inArray(collaborations.settlementStatus, [...OPEN_SETTLEMENT])));
  }
  await captureException(new Error(`Chargeback ${dispute.status}`), {
    tags: { area: "chargeback", disputeId: dispute.id, paymentIntentId },
  });
}

async function markSettlementFailure(
  collaborationId: string,
  status: "release_pending" | "refund_pending",
  message: string,
) {
  const db = getDb();
  const [c] = await db
    .select({ attempts: collaborations.settlementAttempts })
    .from(collaborations)
    .where(eq(collaborations.id, collaborationId))
    .limit(1);
  const attempts = (c?.attempts ?? 0) + 1;
  // Exponential backoff capped at one hour so operators see progress soon.
  const delayMs = Math.min(2 ** Math.min(attempts, 10) * 30_000, 60 * 60 * 1000);
  await db
    .update(collaborations)
    .set({
      settlementStatus: status,
      settlementAttempts: attempts,
      settlementLastError: message.slice(0, 2000),
      settlementNextAttemptAt: new Date(Date.now() + delayMs),
    })
    .where(
      and(
        eq(collaborations.id, collaborationId),
        inArray(collaborations.settlementStatus, [...OPEN_SETTLEMENT]),
      ),
    );
}

async function performerFor(collaborationId: string, payerArtistId: string) {
  const db = getDb();
  const rows = await db
    .select({
      id: artistProfiles.id,
      name: artistProfiles.name,
      stripeAccountId: artistProfiles.stripeAccountId,
      stripePayoutsEnabled: artistProfiles.stripePayoutsEnabled,
    })
    .from(collaborationParticipants)
    .innerJoin(artistProfiles, eq(collaborationParticipants.artistId, artistProfiles.id))
    .where(eq(collaborationParticipants.collaborationId, collaborationId));
  const performer = rows.find((r) => r.id !== payerArtistId);
  if (!performer) throw new UserError("Performer not found.");
  return performer;
}
