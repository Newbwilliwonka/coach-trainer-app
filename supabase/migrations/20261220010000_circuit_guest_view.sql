-- Circuit viewing for invited clients: read-only RPC.
-- PREPARED ONLY on Dec 15, 2026. NOT applied. Needs William's explicit okay
-- before anyone runs it on project thyrgloermygnezfareg.
--
-- Adds ONE new function. No table, column, policy, trigger or grant on any
-- existing table changes. circuit_guest_placements stays exactly as it is.
--
-- What it does
--   public.circuit_guest_view(p_client, p_placement) returns one scheduled
--   circuit for the calendar day window: day, start, end, circuit name,
--   trainer display name, and the circuit body (stations, order, clock and
--   optional format 'grid' or 'list').
--   It answers only when ALL of these are true:
--     1. the caller is signed in and passes the access gate
--        (private.is_approved), same gate program_entries uses;
--     2. the caller IS p_client, or is the trainer who owns the circuit and
--        has an active link to p_client (same rule as circuit_guest_placements);
--     3. the placement is a program_entries row owned by that trainer whose
--        item is a circuit marker for that same circuit;
--     4. p_client was invited to that placement
--        (circuit_placement_invites);
--     5. the trainer-client link is active (ended_at is null). The lookup starts
--        from that link (one active trainer per client), then the placement by
--        (owner_id, local_id), which is the unique index program_entries_owner_local.
--   Anything else returns zero rows. Nothing else of the circuits table is
--   exposed (no owner id, no created/updated stamps, only whitelisted keys).

create or replace function public.circuit_guest_view(p_client uuid, p_placement text)
returns table (
  placement_id text,
  day date,
  starts_at text,
  ends_at text,
  circuit_id uuid,
  circuit_name text,
  trainer_name text,
  circuit_data jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
     or p_client is null
     or p_placement is null
     or char_length(p_placement) not between 1 and 80 then
    return;
  end if;
  if not private.is_approved(auth.uid()) then
    return;
  end if;
  if auth.uid() is distinct from p_client
     and not (
       public.program_is_trainer(auth.uid())
       and exists (
         select 1
         from public.trainer_clients link
         where link.trainer_id = auth.uid()
           and link.client_id = p_client
           and link.ended_at is null
       )
     ) then
    return;
  end if;

  return query
  select
    e.local_id,
    e.day,
    to_char(e.starts_at, 'HH24:MI'),
    to_char(e.ends_at, 'HH24:MI'),
    c.id,
    c.name,
    case
      when p.display_name is null or position('@' in p.display_name) > 0 then 'Trainer'
      else left(btrim(p.display_name), 80)
    end,
    jsonb_strip_nulls(jsonb_build_object(
      'stations', c.data->'stations',
      'order', c.data->'order',
      'clock', c.data->'clock',
      'format', c.data->'format'
    ))
  from public.trainer_clients link
  join public.program_entries e
    on e.owner_id = link.trainer_id
   and e.local_id = p_placement
  join public.circuits c
    on c.owner_id = e.owner_id
   and c.id::text = e.workout_local_id
  join public.profiles p
    on p.id = c.owner_id
  where link.client_id = p_client
    and link.ended_at is null
    and (
      auth.uid() = p_client
      or c.owner_id = auth.uid()
    )
    and exists (
      select 1
      from public.circuit_placement_invites inv
      where inv.trainer_id = c.owner_id
        and inv.placement_id = e.local_id
        and inv.client_id = p_client
    )
    and exists (
      select 1
      from jsonb_array_elements(coalesce(e.items, '[]'::jsonb)) item
      where item->>'source' = 'circuit'
        and item->>'circuitId' = c.id::text
    );
end;
$$;

revoke all on function public.circuit_guest_view(uuid, text) from public, anon;
grant execute on function public.circuit_guest_view(uuid, text) to authenticated;

comment on function public.circuit_guest_view(uuid, text) is
  'One invited circuit for a client''s calendar day window. Read only. Linked, invited, approved callers only.';
