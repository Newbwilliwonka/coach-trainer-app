-- Claim a Stripe event before the webhook runs, then finish or release it.
-- Apply once in the Supabase SQL editor AFTER
-- 20261228033000_speed_skills_flag_offsets.sql.
-- Do not run this from the app. Do not apply it to the live project until William approves it.
-- Additive only. Existing stripe_events rows become done.
-- stripe_event_begin is left unchanged so the deployed webhook keeps working
-- between this migration and the function deploy.
--
-- Why: the webhook used to treat a database error as "not seen", and it
-- recorded the event only after dispatch. Overlapping or timed-out deliveries
-- could both run. A claim is taken first. A processing claim older than
-- 10 minutes can be taken over. A finished event stays done.
--
-- Rollback (only after stripe-webhook is back to the version that calls
-- stripe_event_begin, so nothing calls the new functions):
-- supabase/migrations/rollback/20261229010000_stripe_event_claim.sql

alter table public.stripe_events
  add column if not exists status text not null default 'done';

alter table public.stripe_events
  add column if not exists claimed_at timestamptz not null default now();

alter table public.stripe_events
  add column if not exists finished_at timestamptz;

do $constraint$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'stripe_events_status_check'
      and conrelid = 'public.stripe_events'::regclass
  ) then
    alter table public.stripe_events
      add constraint stripe_events_status_check
      check (status in ('processing', 'done'));
  end if;
end
$constraint$;

comment on column public.stripe_events.status is
  'processing while a webhook holds the event. done after the webhook finished.';

comment on column public.stripe_events.claimed_at is
  'When the current processing claim was taken. A claim older than 10 minutes can be taken over.';

comment on column public.stripe_events.finished_at is
  'When the webhook marked the event done. Empty while the event is processing.';

create or replace function public.stripe_event_claim(p_event_id text, p_event_type text)
returns text
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_id text := nullif(btrim(coalesce(p_event_id, '')), '');
  v_type text := nullif(lower(btrim(coalesce(p_event_type, ''))), '');
  v_status text;
  v_taken text;
begin
  perform private.billing_service_only();
  if v_id is null or v_id !~ '^evt_[A-Za-z0-9]+$' or char_length(v_id) > 255 then
    raise exception 'That Stripe event id is not valid.';
  end if;
  if v_type is null or v_type !~ '^[a-z0-9_.]+$' or char_length(v_type) > 120 then
    raise exception 'That Stripe event type is not valid.';
  end if;

  insert into public.stripe_events (id, event_type, status)
  values (v_id, v_type, 'processing')
  on conflict (id) do nothing;
  if found then
    return 'claimed';
  end if;

  select e.status into v_status
  from public.stripe_events e
  where e.id = v_id;
  if v_status = 'done' then
    return 'done';
  end if;

  update public.stripe_events
    set claimed_at = now(),
        event_type = v_type
    where id = v_id
      and status = 'processing'
      and claimed_at < now() - interval '10 minutes'
    returning id into v_taken;
  if v_taken is not null then
    return 'claimed';
  end if;
  return 'busy';
end;
$fn$;

create or replace function public.stripe_event_finish(p_event_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_id text := nullif(btrim(coalesce(p_event_id, '')), '');
begin
  perform private.billing_service_only();
  if v_id is null or v_id !~ '^evt_[A-Za-z0-9]+$' or char_length(v_id) > 255 then
    raise exception 'That Stripe event id is not valid.';
  end if;
  update public.stripe_events
    set status = 'done',
        finished_at = now()
    where id = v_id;
end;
$fn$;

create or replace function public.stripe_event_release(p_event_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_id text := nullif(btrim(coalesce(p_event_id, '')), '');
begin
  perform private.billing_service_only();
  if v_id is null or v_id !~ '^evt_[A-Za-z0-9]+$' or char_length(v_id) > 255 then
    raise exception 'That Stripe event id is not valid.';
  end if;
  delete from public.stripe_events
    where id = v_id
      and status = 'processing';
end;
$fn$;

revoke all on function public.stripe_event_claim(text, text) from public, anon, authenticated;
revoke all on function public.stripe_event_finish(text) from public, anon, authenticated;
revoke all on function public.stripe_event_release(text) from public, anon, authenticated;

do $service$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.stripe_event_claim(text, text) to service_role;
    grant execute on function public.stripe_event_finish(text) to service_role;
    grant execute on function public.stripe_event_release(text) to service_role;
  end if;
end
$service$;

notify pgrst, 'reload schema';
