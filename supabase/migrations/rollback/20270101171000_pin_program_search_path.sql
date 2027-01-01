-- Rollback for the program_entries_guard and circuit_guest_remove search_path pin.
-- Restores the previous public search_path. Apply only with William's okay.
alter function public.program_entries_guard() set search_path = public;
alter function public.circuit_guest_remove(text) set search_path = public;
