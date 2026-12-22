-- Biometrics v4: decimal body fat and lean mass, plus Goal % and Goal lean body mass.
-- Apply once in the Supabase SQL editor. Do not run this from the app.
-- Safe to run more than once.
--
-- body_fat and lean_mass become numeric so values such as 15.5 and 153.0 persist.
-- goal_body_fat and goal_lean_mass are added when missing.
-- Legacy goal_mass, goal_unit, goal_direction, and goal_kind stay on the table
-- so existing history rows are never lost.
-- Existing RLS policies and biometrics_can_write are left unchanged.

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'biometrics_entries'
      and column_name = 'body_fat'
      and data_type = 'integer'
  ) then
    alter table public.biometrics_entries
      alter column body_fat type numeric using body_fat::numeric;
  end if;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'biometrics_entries'
      and column_name = 'lean_mass'
      and data_type = 'integer'
  ) then
    alter table public.biometrics_entries
      alter column lean_mass type numeric using lean_mass::numeric;
  end if;
end $$;

alter table public.biometrics_entries
  add column if not exists goal_body_fat numeric;

alter table public.biometrics_entries
  add column if not exists goal_lean_mass numeric;

comment on column public.biometrics_entries.goal_body_fat is
  'Goal body fat percent. Optional.';
comment on column public.biometrics_entries.goal_lean_mass is
  'Goal lean body mass in the same unit as lean_unit. Optional.';
