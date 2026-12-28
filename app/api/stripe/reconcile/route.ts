import { NextResponse } from "next/server";
import { and, eq, gte, or } from "drizzle-orm";
import { getDb } from "@/db";
import { collaborations } from "@/db/schema";
import { captureException } from "@/lib/monitoring";
import { operatorAuthorized } from "@/lib/operator-auth";
import {
  autoAcceptDeliveries,
  drainSettlementQueue,
  findStalledDisagreements,
} from "@/server/payments";
import { stripeConfigured } from "@/server/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cron / operator endpoint: accepts deliveries left unanswered, retries pending
 * escrow releases and refunds, and flags disagreements that need a person.
 * The daily job sends Authorization: Bearer $CRON_SECRET. Closed without it.
 */
export async function POST(request: Request) {
  if (!operatorAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!stripeConfigured()) {
    return NextResponse.json({ error: "Not configured" }, { status: 503 });
  }

  try {
    const accepted = await autoAcceptDeliveries();
    const drained = await drainSettlementQueue(50);
    await alertNearCap();
    const stalled = await findStalledDisagreements();
    for (const collaborationId of stalled) {
      await captureException(new Error("Paid collaboration needs an operator decision"), {
        tags: { area: "disagreement", collaborationId },
      });
    }
    return NextResponse.json({ accepted, drained, stalled });
  } catch (error) {
    await captureException(error, { tags: { area: "reconcile" } });
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return POST(request);
}

async function alertNearCap() {
  const db = getDb();
  const stuck = await db
    .select({
      id: collaborations.id,
      attempts: collaborations.settlementAttempts,
      status: collaborations.settlementStatus,
    })
    .from(collaborations)
    .where(
      and(
        or(
          eq(collaborations.settlementStatus, "release_pending"),
          eq(collaborations.settlementStatus, "refund_pending"),
        ),
        gte(collaborations.settlementAttempts, 20),
      ),
    )
    .limit(10);

  for (const row of stuck) {
    await captureException(new Error("Settlement near attempt cap"), {
      tags: {
        area: "settlement",
        settlementStatus: row.status,
        collaborationId: row.id,
      },
      extra: { attempts: row.attempts },
    });
  }
}
