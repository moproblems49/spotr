-- `client_id` on posts / group_posts is the workout's session id (= workout_history.id), and both
-- tables are UNIQUE on it (posts globally, group_posts per group). It is readable by anyone who can
-- see the workout or its card, so another account could insert a row carrying YOUR session id and
-- your own share would then conflict with a row you may not update.
-- Rule: a client_id naming someone else's workout is refused. A client_id naming no workout yet is
-- allowed on purpose: a share can land before the workout row does (offline queue), and an id that
-- exists nowhere cannot be known to anyone else.
-- The unique indexes and every on_conflict target stay as they are, so installed apps are unaffected.
create or replace function public.enforce_post_client_id_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.client_id is not null and exists (
    select 1 from public.workout_history w
     where w.id = new.client_id and w.user_id is distinct from new.user_id
  ) then
    raise exception 'That workout belongs to someone else' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.enforce_post_client_id_owner() from public, anon, authenticated;

drop trigger if exists trg_post_client_id_owner on public.posts;
create trigger trg_post_client_id_owner before insert or update of client_id, user_id on public.posts
  for each row execute function public.enforce_post_client_id_owner();
drop trigger if exists trg_group_post_client_id_owner on public.group_posts;
create trigger trg_group_post_client_id_owner before insert or update of client_id, user_id on public.group_posts
  for each row execute function public.enforce_post_client_id_owner();
