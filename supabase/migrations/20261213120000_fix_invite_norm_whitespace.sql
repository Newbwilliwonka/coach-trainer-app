-- Invite codes: public.invite_norm should drop spaces and hyphens, then upper-case.
-- The live copy used the pattern '[s-]', which dropped the letter "s" and hyphens
-- but not spaces. This puts back the intended '[\s-]' (whitespace and hyphens).
-- Only the pattern changes: same name, argument, return type, language, immutable,
-- and search_path '' as set by pin_search_path_helper_functions. Grants are untouched.
-- Not yet applied to the live database; it is applied separately after this merges.
create or replace function public.invite_norm(raw text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(coalesce(raw, ''), '[\s-]', '', 'g'));
$$;
