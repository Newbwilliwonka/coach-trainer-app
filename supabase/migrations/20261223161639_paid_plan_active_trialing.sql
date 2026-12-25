-- Already applied live on 2026-12-23 (version 20261223161639)
CREATE OR REPLACE FUNCTION private.paid_plan_active(p profiles)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(
    p.membership in ('enthusiast', 'trainer', 'master_trainer')
    and p.stripe_subscription_id is not null
    and (
      p.billing_status = 'active'
      or (
        p.billing_status = 'trialing'
        and p.trial_ends_at is not null
        and p.trial_ends_at > pg_catalog.now()
      )
    ),
    false
  );
$function$;
