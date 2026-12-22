-- The two public views are SECURITY DEFINER on purpose (they are the narrow READ window onto
-- owner-only tables). A simple view is also WRITABLE in Postgres, and a write through it bypasses the
-- base table's RLS, while Supabase's default privileges hand anon/authenticated every grant. Reads only.
-- Re-run this after any drop/recreate of either view: the default privileges come back with it.
revoke insert, update, delete, truncate, references, trigger
  on public.public_profiles, public.public_workouts
  from public, anon, authenticated;
