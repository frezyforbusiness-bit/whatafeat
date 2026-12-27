import { NextResponse } from "next/server";
import { z } from "zod";
import { operatorAuthorized } from "@/lib/operator-auth";
import { captureException } from "@/lib/monitoring";
import { UserError } from "@/lib/user-error";
import { resolveCollaboration } from "@/server/payments";
import { stripeConfigured } from "@/server/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  collaborationId: z.string().uuid(),
  outcome: z.enum(["release", "refund"]),
});

/** Operator decision for paid work the two artists could not settle themselves. */
export async function POST(request: Request) {
  if (!operatorAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!stripeConfigured()) {
    return NextResponse.json({ error: "Not configured" }, { status: 503 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Send { collaborationId, outcome: 'release' | 'refund' }." },
      { status: 400 },
    );
  }
  try {
    const settlementStatus = await resolveCollaboration(
      parsed.data.collaborationId,
      parsed.data.outcome,
    );
    return NextResponse.json({ settlementStatus });
  } catch (error) {
    if (error instanceof UserError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    await captureException(error, { tags: { area: "operator_resolve" } });
    return NextResponse.json({ error: "Could not resolve. See logs." }, { status: 500 });
  }
}
