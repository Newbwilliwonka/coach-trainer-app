-- Bugbot Round 2 (PR #229): release a trial claim that was reserved before the
-- Stripe update when that update fails, so a retry is not blocked.
-- Only the same profile + subscription claim is removed. Service role only.

create or replace function public.trial_claim_release(
  p_profile uuid,
  p_subscription_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_subscription text := nullif(btrim(coalesce(p_subscription_id, '')), '');
  v_deleted integer := 0;
begin
  perform private.billing_service_only();

  if p_profile is null or v_subscription is null then
    return jsonb_build_object('released', false);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('trial-claim', 0));

  delete from private.trial_claims c
  where c.profile_id = p_profile
    and c.stripe_subscription_id = v_subscription;
  get diagnostics v_deleted = row_count;

  return jsonb_build_object('released', v_deleted > 0);
end;
$fn$;

revoke all on function public.trial_claim_release(uuid, text) from public, anon, authenticated;

do $service$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.trial_claim_release(uuid, text) to service_role;
  end if;
end
$service$;

notify pgrst, 'reload schema';
