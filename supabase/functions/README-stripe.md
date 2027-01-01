# Stripe functions

Six Edge Functions: `create-checkout-session`, `change-subscription`, `create-portal-session`, `confirm-checkout-session`, `set-beta-mode`, and `stripe-webhook`. The Subscriptions page opens Checkout, switches a paid plan, and opens the billing portal. Confirm finishes a returned Trainer or Master Trainer trial Checkout. The webhook has no screen of its own. Do not deploy a change until William says so.

Checkout, plan changes, the billing portal, and confirm need the signed-in person's JWT. JWT verification is off for the webhook, and for `calendar-feed` and `gcal-oauth`. Stripe cannot send a JWT. The webhook checks the Stripe signature instead, and `supabase/config.toml` turns JWT verification off for the webhook.

Nothing in this folder is a Stripe key. Keys live in Supabase function secrets.

## What each function does

`create-checkout-session` starts a hosted subscription Checkout for Enthusiast, Trainer, or Master Trainer. A banned account is refused. A complimentary account is refused, and so is an account that already has an active or trialing subscription. Those people use Manage billing. A past-due or unpaid subscription is not a plan. That person subscribes again.

The price is chosen with a Stripe lookup key: `enthusiast_beta_monthly`, `trainer_beta_monthly`, `master_trainer_beta_monthly`, or the matching `_standard_monthly` key. Beta amounts are $9.99 / $19.99 / $29.99. Standard amounts are $19.99 / $39.99 / $59.99. A profile with a valid `beta_locked` flag (not past the 14-day grace) uses the Beta key. Otherwise the Beta key is used while `app_settings.beta_enabled` is true, and the standard key is used when Beta is off. Checkout also writes `lock_eligible` on the session and the subscription when fewer than 100 lifetime lock-in spots have been claimed. It does not hold a seat. A claimed spot is never returned to the pool. Tax is not turned on.

If that customer already has an open Checkout for the same plan, the same URL is returned. Two clicks at once share one page: a short service-role claim, stored with the plan, lets only one request create a session. The other waits up to about 10 seconds for that page. A different plan waits for the in-flight create, then replaces the open page only while it is still open. The claim is cleared when the create finishes or fails. If the page is not ready in time, Checkout answers that it is starting and to try again. Checkout is refused when Stripe already shows an active or trialing subscription, an incomplete subscription from the last 30 minutes, or a Checkout completed in the last 30 minutes. An active or trialing subscription uses Manage billing.

`stripe-webhook` verifies the raw body with `STRIPE_WEBHOOK_SECRET`, records the event once with `stripe_event_claim`, then `stripe_event_finish` or `stripe_event_release`, and updates membership through `apply_stripe_membership`. A completed duplicate answers 200. An in-progress claim answers 409. A claim or finish error answers 500. A paid invoice grants the plan and period from the subscription line. The plan comes from the Stripe product (`metadata.plan`, or `metadata.membership`, or a product id in `PRODUCT_PLANS`). The price lookup key is only a fallback, so a later standard price still maps. A Beta price sets `beta_locked` only when the subscription metadata says `lock_eligible` is true and `lock_beta_if_room` still sees fewer than 120 claimed spots. A member who already claimed a spot, including one rejoining inside the 14-day grace, does not consume a second spot. A Beta price without that flag stays unlocked. `customer.subscription.updated` syncs the membership to the price that is actually on the subscription and does not clear `beta_locked`. A pending update, and `customer.subscription.pending_update_expired`, do not change the plan. A failed renewal (`invoice.payment_failed` with `billing_reason` `subscription_cycle`) cancels that Stripe subscription immediately. The cancel uses `prorate` false and `invoice_now` false, so there is no credit and no new invoice. Stripe then sets `auto_advance` false on the open invoices, which stops Smart Retries. The account becomes no plan at the same time: membership `none`, and `plan_ended_at` set once. `customer.subscription.deleted` does the same end, including a voluntary cancel that reaches the end of the period. A failed plan-change invoice (`billing_reason` `subscription_update`) does not cancel while `pending_if_incomplete` still shows the subscription active or trialing. There is no past-due access. If Stripe reports `past_due` or `unpaid`, the webhook cancels that subscription and ends the stored plan. A deleted subscription ends access only when its id is the one stored on the profile. A linked payer becomes no plan, not Free Client. Free Client accounts are left as they are. `plan_ended_at` is cleared when a paid plan starts again. Cancelling a duplicate does not change the subscription that should be kept.

A full refund (`charge.refunded` with `refunded` true, or `amount_refunded` at least `amount`) records that subscription id, ends app access immediately, clears the personal `beta_locked` flag, and then cancels that charge's own Stripe subscription. The claimed first-100 spot stays claimed. A later `invoice.paid` or `customer.subscription.updated` for that same subscription id cannot restore paid access. A later signup with a new subscription id is allowed and does not restore the cleared personal lock. A partial refund leaves the subscription, access, and `beta_locked` unchanged. `charge.dispute.created` and `charge.dispute.funds_withdrawn` do the same as a full refund. A refund of a duplicate subscription that was already canceled does not cancel the kept primary subscription and does not clear `beta_locked`. A full refund or dispute of an earlier subscription after the member rejoined on a new subscription clears the personal lock and does not cancel the newer stored subscription. Complimentary accounts are left as they are. Refunds and disputes do not send a billing email.

A failed renewal sends one plain-text email, subject "Your Coach Trainer App payment failed". A scheduled cancel sends a different one, subject "Your Coach Trainer App plan ended", including when that plan ends because the renewal payment failed. That plan end does not also send the payment-failed email. The choice is claimed on the locked profile row as `plan_end_email_kind` for that `plan_ended_at`, so a later invoice handled on another worker still does not send the payment-failed email after `cancel_at` is cleared. The send happens after the membership write. Complimentary accounts, an account with `deletion_started_at` set, and a duplicate subscription get neither email. The message goes through Resend (`https://api.resend.com/emails`) from Coach Trainer App <noreply@mail.coachtrainerapp.com>. The Idempotency-Key is the profile id plus `plan_ended_at`. A failed or missing send does not fail the billing update, and the webhook still answers 200. A failed claim does fail the webhook, so Stripe retries. Logs do not include the address or the name.

A paid invoice is written under a row lock. If that profile already has a different active subscription, the row is not overwritten. The newer subscription, by its Stripe created time, is canceled and its first invoice is refunded through the invoice payments list. A later invoice for the kept subscription checks Stripe again and refunds any newer live subscription still open. If that cancel or refund does not finish, the webhook answers with an error so Stripe tries again. The refund uses an idempotency key so a retry does not refund twice. `checkout.session.completed` ignores only an "already applied" repeat. Any other attach error is returned to Stripe.

`checkout.session.completed` attaches the customer and subscription when that does not replace an active one. A repeat that is already applied answers 200. Any other attach failure answers with an error so Stripe tries again.

`change-subscription` switches the signed-in person's own Stripe subscription to Enthusiast, Trainer, or Master Trainer. The browser sends a plan id, and may also send `end_trial_now`. The customer id is the one stored on the profile. The price follows the same rule as Checkout: a valid Beta lock, then Beta while Beta is on, otherwise standard. The subscription metadata records `lock_eligible` the same way. The subscription item is updated with `proration_behavior` `always_invoice` and `payment_behavior` `pending_if_incomplete`. An upgrade invoices the difference now. If that payment fails, Stripe keeps the old price. A downgrade starts now, and the negative proration is left as customer balance credit. This function does not refund the card. The same plan, or no live subscription, answers 409. No live subscription tells the person to subscribe. A short claim keeps two requests from updating at once.

The response is `{ status: 'ok' }`, `{ status: 'payment_failed' }`, or `{ status: 'requires_action', url }` with the hosted invoice link when the card needs confirmation. Authentication is read from the invoice payment or `confirmation_secret`, not from a bare invoice. A decline is `payment_failed`. When the update is applied, membership is synced immediately with the same write the webhook uses, and `beta_locked` is left as it is. A later webhook sync writes the same fields.

`set-beta-mode` is admin-only. It calls `account_is_admin`, which reads `private.is_admin()`, before any Stripe request or database write. A non-admin gets 403 and nothing is changed. Turning Beta off then lists active and trialing subscriptions on each `*_beta_monthly` price, skips profiles with `beta_locked` true, and updates the rest to the matching `*_standard_monthly` price with `proration_behavior` `none`. That moves them to the standard price at the next renewal and does not create a mid-cycle charge. The list is paginated. `app_settings.beta_enabled` is set to false only after those updates finish. A Stripe failure leaves Beta on, and running Turn off again skips subscriptions that already moved.

`create-portal-session` opens the hosted Customer Portal for the signed-in person's own Stripe customer. A customer id sent by the browser is ignored. The session is `{ customer, return_url }` only, so Stripe uses the default portal configuration. Plan switching stays off in that portal. In-app changes use `change-subscription`.

`confirm-checkout-session` runs when a person returns from the Trainer or Master Trainer 14-day trial Checkout. The browser sends `session_id`. The function checks that the session belongs to the signed-in account, then reuses the webhook trial handling for card fingerprints, claims, and grants.

## Secrets

In the Supabase dashboard, Project Settings → Edge Functions → Secrets, set:

- `STRIPE_SECRET_KEY` — a test secret or restricted key from the existing sandbox. Not a live key.
- `STRIPE_WEBHOOK_SECRET` — the signing secret from the test webhook endpoint.
- `SUPABASE_SERVICE_ROLE_KEY` — the service role key. The functions use it only to call the billing SQL and to read the signed-in person's own profile row.
- `SUPABASE_ANON_KEY` — the anon key already on the project. The function copies it to `SUPABASE_PUBLISHABLE_KEY` when that name is not set, which is what the Supabase server helper expects.
- `TEST_MODE` — `true` while this project is on the test sandbox. A live key is refused while this is set.
- `RESEND_API_KEY` — the sending key the webhook reads for the two plan emails. It is already stored as a function secret. Do not paste it into the repo, a log, or chat.

The portal does not take a configuration secret. Stripe uses the default Customer Portal configuration.

`SUPABASE_URL` is already provided on the hosted project. Do not paste any of these values into the repo.

## Deploy, when William says so

The billing SQL from `supabase/migrations/20261125200000_stripe_billing.sql` is already applied. Also apply `supabase/migrations/20261125230000_beta_paid_count.sql`. It adds the service-role Beta count, the paid-Beta lock, a short per-person Checkout claim, and the locked membership write. It adds `checkout_claim_until` on profiles and does not replace the billing functions from the earlier migration.

Apply `supabase/migrations/20261126145138_plan_end_data_hold.sql` in the same step as the `stripe-webhook` deploy. It adds `profiles.plan_ended_at`, ends a paid plan on failure instead of keeping past-due access, and schedules `purge-ended-plan-data` at 04:15 UTC when `pg_cron` is available. The job calls `private.purge_ended_plan_data()`. That function is not granted to the API. If `pg_cron` is not enabled yet, enable it and run the migration again so the schedule is created. The key that serves the webhook needs permission to cancel subscriptions.

Apply `supabase/migrations/20261202150000_beta_pricing_mode.sql` and `supabase/migrations/20261202151000_purge_ended_plan_cron.sql` with the function deploy below. The first adds `app_settings`, the public Beta read, the admin write, the 120-seat lock, and clears `beta_locked` when a 14-day purge runs. The second schedules `purge-ended-plan-data` at 04:15 UTC when `pg_cron` can be created. A job that already has that schedule is left in place.

Apply `supabase/migrations/20261215160000_account_deletion_started.sql` before deploying `delete-account` and `stripe-webhook`, and only when William says so. It adds `profiles.deletion_started_at` and `mark_account_deletion_started`. `delete-account` sets the marker before it cancels in Stripe. The plan-ended email is skipped while the marker is set. The rollback is `supabase/migrations/rollback/20261215160000_account_deletion_started.sql`. Run that only after those two functions are back to the previous versions.

Apply `supabase/migrations/20261215180000_plan_end_email_kind.sql` before deploying `stripe-webhook`, and only when William says so. It adds `profiles.plan_end_email_kind`. A scheduled cancel is recorded in the same update that ends the plan. `claim_plan_end_email` locks the profile and records the choice right before the email is sent, including a schedule that is only on the Stripe event. The rollback is `supabase/migrations/rollback/20261215180000_plan_end_email_kind.sql`. Run that only after `stripe-webhook` is back to the previous version.

Apply `supabase/migrations/20261220140000_beta_lock_pool_refunds.sql` before deploying `stripe-webhook`, and only when William says so. It adds the permanent first-100 claimed-spot ledger, makes `beta_paid_count` and `lock_beta_if_room` use that ledger, and adds `clear_personal_beta_lock` for a full refund or dispute.

`supabase/migrations/20261229010000_stripe_event_claim.sql` is already applied. It must precede the `stripe-webhook` deploy. It adds `stripe_event_claim`, `stripe_event_finish`, and `stripe_event_release`, and leaves `stripe_event_begin` in place for rollback.

Checkout and the portal allow the browser only from https://coachtrainerapp.com, and from http://localhost or http://127.0.0.1 on any port for local work. The webhook sends no browser headers.

```
supabase functions deploy create-checkout-session
supabase functions deploy create-portal-session
supabase functions deploy change-subscription
supabase functions deploy confirm-checkout-session
supabase functions deploy set-beta-mode
supabase functions deploy stripe-webhook --no-verify-jwt
```

Point a test-mode webhook at:

`https://thyrgloermygnezfareg.supabase.co/functions/v1/stripe-webhook`

Subscribe it to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.pending_update_expired`, `customer.subscription.trial_will_end`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`, and `charge.dispute.funds_withdrawn`.

Return URLs go to https://coachtrainerapp.com/. Success lands on Account. Cancel lands on Subscriptions. The portal returns to Account.

Stripe Tax stays off until a tax registration exists. Turning on automatic tax before that collects nothing and reports no error. Managed Payments stays off.
