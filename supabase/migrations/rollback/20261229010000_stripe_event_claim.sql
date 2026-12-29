-- Rollback for Stripe event claim, finish, and release.
-- Apply only after William's explicit okay, and only AFTER stripe-webhook
-- is back to the version that calls stripe_event_begin, so nothing calls
-- the dropped functions.
--
-- Leaves stripe_event_begin and existing stripe_events rows in place.
-- Drops the claim columns added by the matching forward migration.

drop function if exists public.stripe_event_claim(text, text);

drop function if exists public.stripe_event_finish(text);

drop function if exists public.stripe_event_release(text);

alter table public.stripe_events
  drop constraint if exists stripe_events_status_check;

alter table public.stripe_events
  drop column if exists status;

alter table public.stripe_events
  drop column if exists claimed_at;

alter table public.stripe_events
  drop column if exists finished_at;

notify pgrst, 'reload schema';
