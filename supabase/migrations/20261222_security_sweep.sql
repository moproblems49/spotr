-- Security sweep, Dec 22 2026. Every item was driven in a rolled-back probe before and after.

-- 1. A revoked coach link stays revoked. The coach's own UPDATE policy ("coach may remove
--    themselves") let them write revoked_at in EITHER direction, so a removed coach could set it
--    back to null and read the athlete's log again. Kept silently, so a repeated revoke is a no-op.
create or replace function public.coach_link_only_revoked_at_may_change()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if old.revoked_at is not null then new.revoked_at := old.revoked_at; end if;
  -- Set by redeem_coach_code, which is SECURITY DEFINER and therefore runs as the function owner.
  if current_setting('app.coach_claim', true) = 'on' then return new; end if;
  if new.id <> old.id
     or new.athlete_id  <> old.athlete_id
     or new.code        <> old.code
     or new.created_at  <> old.created_at
     or new.coach_id    is distinct from old.coach_id
     or new.redeemed_at is distinct from old.redeemed_at then
    raise exception 'coach_links: only revoked_at may be changed' using errcode = 'check_violation';
  end if;
  return new;
end $$;

-- 2. You can only comment on or like a post you can SEE. The subquery runs under the caller's own
--    posts RLS, so private accounts and blocks are covered by the one existing rule.
drop policy "Users can comment" on public.comments;
create policy "Users can comment" on public.comments for insert to authenticated
  with check ((select auth.uid()) = user_id and exists (select 1 from public.posts p where p.id = post_id));
drop policy "Users can like posts" on public.kudos;
create policy "Users can like posts" on public.kudos for insert to authenticated
  with check ((select auth.uid()) = user_id and exists (select 1 from public.posts p where p.id = post_id));

-- 3. The server owns timestamps (a far-future post sat on top of Explore for everyone), and an
--    edit cannot move a comment to another post.
create or replace function public.server_owned_fields() returns trigger
language plpgsql set search_path to '' as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    if tg_table_name = 'comments' then
      new.id := old.id; new.post_id := old.post_id; new.user_id := old.user_id;
    end if;
  elsif tg_table_name = 'posts' then
    new.created_at := least(coalesce(new.created_at, now()), now());
  else
    new.created_at := now();
    if tg_table_name = 'messages' then new.read_at := null; end if;
  end if;
  return new;
end $$;
revoke execute on function public.server_owned_fields() from public, anon, authenticated;
create trigger trg_server_owned before insert or update on public.posts    for each row execute function public.server_owned_fields();
create trigger trg_server_owned before insert or update on public.comments for each row execute function public.server_owned_fields();
create trigger trg_server_owned before insert or update on public.follows  for each row execute function public.server_owned_fields();
create trigger trg_server_owned before insert on public.messages for each row execute function public.server_owned_fields();
create trigger trg_server_owned before insert on public.kudos    for each row execute function public.server_owned_fields();

-- 4. Anyone could LIST every uploaded photo, private accounts included. A public bucket serves its
--    /public/ URLs without any SELECT policy; this one only matters for listing, upsert and delete,
--    which are own-folder operations.
drop policy "public read images and post-images" on storage.objects;
create policy "images: own folder select" on storage.objects for select to authenticated
  using (bucket_id in ('images','post-images') and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 5. Size limits. Generous; they stop one row from bricking everyone else's feed.
alter table public.comments add constraint comments_text_len check (char_length(text) <= 5000);
alter table public.posts add constraint posts_sizes check (
  char_length(coalesce(caption,'')) <= 5000 and char_length(coalesce(location,'')) <= 300
  and char_length(coalesce(image_url,'')) <= 15000000
  and char_length(coalesce(workout::text,'')) <= 300000);
alter table public.profiles add constraint profiles_sizes check (
  char_length(username) <= 64 and username !~ '[[:space:]@]'
  and char_length(coalesce(name,'')) <= 200 and char_length(coalesce(bio,'')) <= 2000);

-- 6. Signed-out callers write to nothing except crash reports and feedback. RLS already refused
--    these; now the grant does too, so a missing policy is not enough to open a table.
do $$ declare t text; begin
  for t in select c.oid::regclass::text from pg_class c
            where c.relnamespace='public'::regnamespace and c.relkind in ('r','p') loop
    execute format('revoke truncate, references, trigger on %s from anon, authenticated', t);
    if t not in ('client_errors','feedback') then
      execute format('revoke insert, update, delete on %s from anon', t);
    else
      execute format('revoke update, delete on %s from anon, authenticated', t);
    end if;
  end loop;
end $$;

-- 7. THE ROOT CAUSE of public_profiles: every new table, view and function in public was born with
--    full access for everyone. New ones start closed and must be granted on purpose.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;
