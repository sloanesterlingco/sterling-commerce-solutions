# Marketplace checkout: sandbox integration and activation runbook

## Scope

The existing marketplace is unchanged visually. Sterling Hat Co. ($27,900) has no chargeable SKU and remains an acquisition inquiry. The locked server catalog uses USD:

| ID | Offer | Price |
| --- | --- | --- |
| store1 | Eloveya | $4,000 one time |
| store2 | Crown Paw & Feather | $4,000 one time |
| package0 | Business Launch | $3,000 one time |
| package1 | Business Accelerator | $4,000 one time |
| package2 | Commerce Concierge | $7,000 one time |
| plan0 | Business Navigator | $79/month |
| plan1 | Business Intelligence | $99/month |
| plan2 | Business Concierge | $129/month |

Each cart can contain one one-time item, one monthly plan, or both. The server validates SKU cardinality and retrieves the configured Stripe Prices, checking exact amounts/currency, active test mode and recurrence. A mixed cart uses Stripe subscription Checkout: its one-time item is on the initial invoice only (e.g., $4,079 initially, $79/month afterward for Eloveya + Navigator, before any production tax treatment). Checkout is card-only in this preview.

The production handler remains locked even if someone accidentally sets the feature flag or copies a test key to Production. Live mode is not implemented. Do not merge/promote as a route to enabling live payments.

## Owner/administrator prerequisites (nothing in chat, code, or client variables)

1. Confirm the target is the Sterling Commerce Solutions Vercel project. Use an authenticated, protected Preview scoped to this integration branch. Use the specific deployment URL shown by Vercel; the POST validates the browser origin against `VERCEL_URL`. Confirm the public production alias is unchanged and checkout remains disabled.
2. In the **Sterling Stripe sandbox**, create or verify eight active USD Prices with the exact amounts above, monthly licensed billing for the three plans, no trial, and no live data. Add Preview-only `MARKETPLACE_STRIPE_PRICE_IDS` as a JSON object keyed by the eight IDs. Never use Stripe prices from live mode.
3. Save `MARKETPLACE_STRIPE_SECRET_KEY` privately in Vercel Preview, using a restricted sandbox key with only Price read, Checkout session write/read and required expandable payment/invoice read permissions where Stripe exposes them. Never put keys in exported logs, files, chat or a public URL.
4. Verify the authorized dedicated development project `sterling-financial-vault-dev` has Firestore available and no live financial-vault customers/files will be used. Securely provision a test-only service account with the minimum authorized Firestore access; add `MARKETPLACE_FIREBASE_PROJECT_ID` and `MARKETPLACE_FIREBASE_SERVICE_ACCOUNT_JSON` only to the protected branch Preview. Use a separately authorized isolated build if test data cannot be safely separated. Both store locks live in one sandbox namespace across previews; do not copy or reset them for another deployment.
5. Register the Stripe **sandbox** webhook for the protected Preview's `/api/marketplace-webhook` with events `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, and `checkout.session.async_payment_failed`. Use Vercel's approved automation bypass method for the webhook if needed without unprotecting the browser preview for everyone. Keep the bypass token private. Save that endpoint's `MARKETPLACE_STRIPE_WEBHOOK_SECRET` in Preview only (not the secret from Stripe CLI or another endpoint). Run a signed delivery and confirm 2xx.
6. After prerequisites are independently verified, set `MARKETPLACE_SANDBOX_CHECKOUT=1` on that Preview branch only and redeploy Preview. Do not use production payment settings.

## Local checks and real sandbox acceptance

- `npm ci`, then `npm test` runs unit/contract/in-memory tests, including actual Stripe SDK signature parsing with synthetic bodies. No test card or hosted Stripe API is invoked by these tests.
- `node scripts/marketplace-local-preview.cjs --mock-ui` serves an isolated loopback marketplace mock (no charges). See `/marketplace/` and `/viewport-test` for desktop and 390px iframe. Mock Checkout always refuses to create a session.
- For an end-to-end sandbox alternative, run the local Firestore emulator on loopback with **demo-scs-checkout**, unset any hosted Firebase credential, and run authenticated Stripe CLI sandbox forwarding to `http://127.0.0.1:8787/api/marketplace-webhook`. Set the exact forwarding signing secret, test Price map, sandbox Stripe key, `VERCEL_ENV=preview`, `MARKETPLACE_SANDBOX_CHECKOUT=1`, `MARKETPLACE_LOCAL_EMULATOR=1`, `MARKETPLACE_LOCAL_ORIGIN=http://127.0.0.1:8787`, `MARKETPLACE_FIREBASE_PROJECT_ID=demo-scs-checkout`, and loopback `FIRESTORE_EMULATOR_HOST` within that shell only. Never save them to Git or use an actual buyer email. Start `node scripts/marketplace-local-preview.cjs` without the mock flag.
- Run hosted Stripe test cards from [Stripe testing](https://docs.stripe.com/testing): success/decline/abandon. Exercise one-time and subscription-only carts; mixed charge $4,079 first, $79 renewal; exact quantity, totals and monthly interval. Complete one actual sandbox renewal (e.g., test clock/invoice flow as supported) and confirm it does not create another acquisition/onboarding entry.
- Two separate tryouts for the same prebuilt business: only one session can get the hold. A declined card is not a purchase and the same session may still be payable. The back link cancels navigation, not the Stripe session. Hold is released only after verifiable terminal Stripe expiration/failure; the server sets an expected 60-minute expiry from attempt creation. Send a Stripe event twice and verify one transition. Try tampered signature/live or wrong amount events, and confirm no purchase.
- If a session creation is ambiguous, the hold stays; do not bypass it based on the wall clock. Retry with the same saved attempt ID within its reconciliation window. If webhooks fail or an unbound hold remains, an operator must verify the Checkout session and payment history in the sandbox and reconcile manually before any release. A refund does not automatically relist a business.
- On desktop and a real/mobile-viewport browser, confirm cart totals, protected preview to Stripe Checkout, actual test card success/decline, cancellation retaining cart, and the return page showing pending until a trusted webhook is recorded. No customer files, live rights or real access grants should be created during testing.

## Post-purchase onboarding

The signed paid Checkout event stores one minimal confirmed order, reserves sold inventory permanently until approved administrative reconciliation, and creates an operator task once. A purchase status page shows only the result and catalog names, not payment/customer data. An authorized operator uses the Stripe sandbox Customer ID within Stripe and the private test order record to:

- Verify signed payment and the purchased SKU(s); use the sale agreement, scope and transfer eligibility for individual store purchases before any transfer.
- Contact the test customer through an approved test channel to schedule onboarding, then document handoff in the private order record. Do not send a real customer email or expose identity records from Preview.
- For plans, confirm subscription and trial/renewal settings in Stripe before provisioning any access. Automatic customer account provisioning, portal, billing notifications and tenant entitlements are **not implemented** by this integration. No preview purchase itself grants access.

## Production transition gate

Do not charge until protected sandbox end-to-end acceptance passes, the owner approves production, and legal/business verification, tax/receipt settings, signed transfer eligibility and exact assets, secure production storage, billing lifecycle/entitlements, customer communications, support ownership and retry/reconciliation handling are confirmed. Do not treat a public preview card, a website purchase, or a sandbox payment as approval to transfer a Shopify business.

### Adding approved optional services later

A future reviewed catalog change adds a stable `addon_` ID, approved USD cents, name and one or more underlying service keys. Add the exact corresponding test Stripe Price ID to the Preview map, and use the same ID for display. Catalog entries are disabled until those facts are approved, committed, and the configured Price is verified. The server allows up to eight distinct one-time extras on their own or in a cart with one primary offer and/or one plan. It rejects overlapping service keys across extras or with a selected package/plan's explicit inclusion list, rather than silently billing twice. Define bundle inclusions before publishing any related paid extra. Consultation-only entries have no Price ID, cannot enter Checkout and route to the existing contact page. The current integration adds no offerings.

### Hosted Preview release checklist

- Record the tested Preview URL, commit, Stripe sandbox account, webhook delivery status and isolated Firestore project name (never credentials). Verify the production URL refuses test checkout. Confirm the same test SKU remains unreserved in any future production inventory namespace after an isolated test sale; production should not share Preview configuration or records.
- Capture provider evidence for all three purchase modes and renewal, first payment totals, decline/no paid state, back-button cancellation/no paid state, eventual Stripe expiry, one winner for two attempts, idempotent repeated signed delivery, one confirmed order and one onboarding task, and desktop plus mobile Stripe Checkout. Test customer receipt and the operator's next-step message on a test email with a permitted sandbox receipt configuration. A confirmation page isn't proof Stripe sent email.
- Keep the Monday launch inquiry-only unless every required hosted test passes and production approval is separately recorded. Confirm legal identity, banking, checkout disclosures, display of one-time and recurring totals, cancellation/failed-payment procedures, transfer scope and eligibility, subscription terms, expected onboarding response, support contact, and tax/receipt treatment before any live activation. Make a live order fulfillment and accounting checklist with clear access owners. Keep test sessions, webhook endpoints and records separate from live.
- Rollback plan: disable checkout at the server before changing interface copy; preserve existing inquiry links. Stop new sessions while keeping verified webhook receipt and reconciliation available for sessions already created. For any open or ambiguous Stripe session, reconcile it directly in the corresponding Stripe account. Don't reset inventory blindly. Keep paid order/event/hold records and an audit trail, reverse source deployment to the last approved safe revision if needed, confirm webhooks to the correct environment, and rotate any credentials that were actually exposed. Any change to live payments, refunds, production scope, or ownership transfer needs owner approval.
