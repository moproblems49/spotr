-- "Undo finish & edit" deletes the workout row and re-finishes with the SAME id. While the row is gone
-- its id (already readable by viewers) could be inserted by another account, which would then block the
-- owner's re-save for good. Remember who a deleted id belonged to, and only let that person reuse it.
create table if not exists public.retired_workout_ids (
  id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade
);
create index if not exists retired_workout_ids_user_idx on public.retired_workout_ids(user_id);
alter table public.retired_workout_ids enable row level security;
revoke all on public.retired_workout_ids from public, anon, authenticated;

create or replace function public.retire_workout_id()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- During an account deletion the profile is already gone: record nothing (the FK would abort it).
  insert into public.retired_workout_ids(id, user_id)
  select old.id, old.user_id where exists (select 1 from public.profiles p where p.id = old.user_id)
  on conflict (id) do nothing;
  return null;
end $$;

create or replace function public.enforce_retired_workout_id()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.user_id = auth.uid() and exists (
    select 1 from public.retired_workout_ids r where r.id = new.id and r.user_id <> new.user_id
  ) then
    raise exception 'That workout belongs to someone else' using errcode = '42501';
  end if;
  return new;
end $$;

-- Same rule for a card's client_id, now covering retired ids. A row claiming to be someone else is left
-- to RLS, which refuses it anyway, so this message cannot be used to ask who owns an id.
create or replace function public.enforce_post_client_id_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.user_id = auth.uid() and new.client_id is not null and (
    exists (select 1 from public.workout_history w
             where w.id = new.client_id and w.user_id is distinct from new.user_id)
    or exists (select 1 from public.retired_workout_ids r
             where r.id = new.client_id and r.user_id <> new.user_id)
  ) then
    raise exception 'That workout belongs to someone else' using errcode = '42501';
  end if;
  return new;
end $$;

revoke execute on function public.retire_workout_id(), public.enforce_retired_workout_id(),
  public.enforce_post_client_id_owner() from public, anon, authenticated;

drop trigger if exists trg_retire_workout_id on public.workout_history;
create trigger trg_retire_workout_id after delete on public.workout_history
  for each row execute function public.retire_workout_id();
drop trigger if exists trg_enforce_retired_workout_id on public.workout_history;
create trigger trg_enforce_retired_workout_id before insert or update of id, user_id on public.workout_history
  for each row execute function public.enforce_retired_workout_id();
