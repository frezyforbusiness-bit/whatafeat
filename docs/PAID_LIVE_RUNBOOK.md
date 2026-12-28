# Paid live runbook

Turn on real money only after [STRIPE_TEST_MATRIX.md](./STRIPE_TEST_MATRIX.md) is fully green.

## Pre-flight

- [ ] Stripe **live** platform account: business profile, public details, bank account (EU)
- [ ] Connect Express enabled for your platform
- [ ] Live webhook endpoint on Production URL (`/api/stripe/webhook`) with the same event set as test
- [ ] Counsel reviewed `/privacy` and `/terms` placeholders
- [ ] `npm run db:migrate` applied through `0004_chargeback_status`
- [ ] `CRON_SECRET` set; a daily Railway cron service calling `/api/stripe/reconcile` with `Authorization: Bearer $CRON_SECRET` (not set up yet)
- [ ] Sentry DSN receiving events from staging
- [ ] Rollback plan understood: set `PAYMENTS_ENABLED=0` — Trade keeps working

## Cutover

1. In the Railway service, set:
   - `STRIPE_SECRET_KEY=sk_live_…`
   - `STRIPE_WEBHOOK_SECRET=whsec_…` (live endpoint signing secret)
   - `PAYMENTS_ENABLED=1`
   - `PLATFORM_FEE_BPS` (confirmed value, e.g. `250`)
2. Redeploy Production.
3. Verify bootstrap reports payments enabled for a signed-in user.
4. Two real artists: performer finishes Connect live onboarding → payer pays with a real card (small amount) → approve → confirm transfer in Stripe Dashboard.

## First 48 hours

- [ ] `settlement_status` queue empty (or draining via cron)
- [ ] Webhook events mostly `completed` in `stripe_events`
- [ ] No repeated Sentry “Settlement near attempt cap”
- [ ] Chargebacks: held money freezes by itself (`settlement_status=disputed`) and Sentry gets area `chargeback`. Answer the dispute in the Stripe Dashboard. If the performer was already paid, reverse the transfer there by hand.

## Disagreements between artists

Sentry area `disagreement` lists paid work with a cancellation request that is
still open 3 days after the deadline. Check the messages and files, then decide.
This moves real money and cannot be undone:

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" -H "Content-Type: application/json" \
  -d '{"collaborationId":"<uuid>","outcome":"refund"}' \
  "$NEXT_PUBLIC_APP_URL/api/stripe/resolve"
```

`outcome` is `refund` (payer gets everything back) or `release` (performer is
paid). Do not refund held payments from the Stripe Dashboard: use this endpoint so
the app stays in step.

## Rollback

```text
PAYMENTS_ENABLED=0
```

Redeploy (or instant env update + restart). Existing Active paid collabs keep their DB state; new Paid activation stops. Open Checkout sessions may still complete — webhook will activate or refund per current rules; monitor reconcile.
