-- Pin an empty search_path on program_entries_guard and circuit_guest_remove.
-- Every table and function they use is already schema-qualified.
-- Apply live only at merge, with William's okay.
alter function public.program_entries_guard() set search_path = '';
alter function public.circuit_guest_remove(text) set search_path = '';
