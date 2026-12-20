-- Rollback for the plan-end email choice column.
-- Apply only after William's explicit okay, and only AFTER stripe-webhook
-- is back to the version from before this column, so nothing reads it.

drop trigger if exists profiles_plan_end_email_kind on public.profiles;

drop function if exists private.sync_plan_end_email_kind();

drop function if exists public.claim_plan_end_email(uuid, timestamptz, text);

drop function if exists public.remember_plan_end_email(uuid, timestamptz, text);

alter table public.profiles
  drop column if exists plan_end_email_kind;

notify pgrst, 'reload schema';
