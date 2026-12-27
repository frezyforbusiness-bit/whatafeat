import assert from "node:assert/strict";
import { settlementAction } from "../lib/payment-decisions.ts";
import { autoAcceptAt, canCancelLate } from "../lib/payment-rules.ts";
import { operatorAuthorized } from "../lib/operator-auth.ts";
import { canReceivePayouts } from "../server/stripe.ts";

const paid = { paidAt: new Date(), refundedAt: null, settlementStatus: "none" };
assert.equal(settlementAction({ ...paid, status: "Completed" }), "release");
assert.equal(settlementAction({ ...paid, status: "Cancelled" }), "refund");
assert.equal(settlementAction({ ...paid, status: "Active" }), null);
assert.equal(settlementAction({ ...paid, status: "Completed", paidAt: null }), null);
for (const settlementStatus of ["released", "refunded", "disputed"]) {
  assert.equal(settlementAction({ ...paid, status: "Completed", settlementStatus }), null);
  assert.equal(settlementAction({ ...paid, status: "Cancelled", settlementStatus }), null);
}
console.log("PASS Held money follows the collaboration status and never moves twice");

const now = new Date("2026-12-20T00:00:00Z");
const deadline = "2026-12-17T00:00:00Z";
assert.equal(canCancelLate([{ status: "Pending", deadline }], now), true);
assert.equal(canCancelLate([{ status: "Pending", deadline: "2026-12-17T00:00:01Z" }], now), false);
assert.equal(canCancelLate([{ status: "Pending", deadline: null }], now), false);
assert.equal(canCancelLate([], now), false);
for (const status of ["Delivered", "Revision requested", "Approved"]) {
  assert.equal(canCancelLate([{ status, deadline }], now), false);
}
assert.equal(autoAcceptAt("2026-12-01T00:00:00Z").toISOString(), "2026-12-08T00:00:00.000Z");
console.log("PASS Payer can leave alone only when nothing was delivered in time");

assert.equal(operatorAuthorized("Bearer s3cret", "s3cret"), true);
assert.equal(operatorAuthorized("Bearer wrong!", "s3cret"), false);
assert.equal(operatorAuthorized(null, "s3cret"), false);
assert.equal(operatorAuthorized("Bearer undefined", undefined), false);
assert.equal(operatorAuthorized("Bearer ", ""), false);
console.log("PASS Money endpoints are closed without the right secret");

const transfers = (status) => ({ capabilities: { transfers: status }, payouts_enabled: true });
assert.equal(canReceivePayouts(transfers("active")), true);
assert.equal(canReceivePayouts(transfers("pending")), false);
assert.equal(canReceivePayouts({ ...transfers("active"), payouts_enabled: false }), false);
console.log("PASS Payout readiness uses the transfers capability");
