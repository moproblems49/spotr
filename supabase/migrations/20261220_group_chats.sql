-- Group chats (Dec 20 2026). APPLIED to production via the Supabase MCP as migrations
-- `group_chats_v1` and `group_chats_v1_leave`; this file is the record, not a pending change.
-- Groups became chats inside Messages. Rows stay in `group_posts`.

-- 1. Read position + mute, owner-only.
create table if not exists public.group_member_state (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_at timestamptz,
  muted boolean not null default false,
  primary key (group_id, user_id)
);
alter table public.group_member_state enable row level security;
create policy gms_select_own on public.group_member_state for select to authenticated
  using (user_id = (select auth.uid()));
create policy gms_insert_own on public.group_member_state for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.groups g where g.id = group_id and (select auth.uid()) = any(g.member_ids)));
create policy gms_update_own on public.group_member_state for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.groups g where g.id = group_id and (select auth.uid()) = any(g.member_ids)));
create policy gms_delete_own on public.group_member_state for delete to authenticated
  using (user_id = (select auth.uid()));
insert into public.group_member_state (group_id, user_id, last_read_at)
select g.id, m, now() from public.groups g, unnest(g.member_ids) m
where exists (select 1 from public.profiles p where p.id = m)
on conflict do nothing;

-- 2. Replies.
alter table public.group_posts add column if not exists reply_to uuid references public.group_posts(id) on delete set null;

-- 3. Membership rules.
create or replace function public.enforce_group_creator_manages() returns trigger
language plpgsql set search_path = public as $$
declare
  me uuid := (select auth.uid());
  added uuid[];
  removed uuid[];
  a uuid;
  heir uuid;
begin
  added := array(select unnest(new.member_ids) except select unnest(old.member_ids));
  removed := array(select unnest(old.member_ids) except select unnest(new.member_ids));
  if me is distinct from old.created_by then
    if new.created_by is distinct from old.created_by then
      raise exception 'Only the group creator can hand the group over';
    end if;
    if cardinality(removed) > 0 and removed is distinct from array[me] then
      raise exception 'Only the group creator can remove other members; members may only leave';
    end if;
    if cardinality(removed) > 0 and cardinality(added) > 0 then
      raise exception 'Leave and add are separate changes';
    end if;
  elsif me = any(removed) and new.created_by = old.created_by then
    heir := (select m.v from unnest(new.member_ids) with ordinality m(v, ord)
              where m.v <> me and exists (select 1 from profiles p where p.id = m.v)
              order by m.ord limit 1);
    if heir is not null then new.created_by := heir; end if;
  end if;
  if cardinality(added) > 0 then
    if me is null or not (me = any(old.member_ids) or me = old.created_by) then
      raise exception 'Only members can add people';
    end if;
    foreach a in array added loop
      if not exists (select 1 from follows f where f.follower_id = me and f.following_id = a and f.status = 'accepted') then
        raise exception 'You can only add people you follow';
      end if;
      if private.is_blocked_between(me, a) then
        raise exception 'You can''t add that person';
      end if;
    end loop;
  end if;
  return new;
end $$;

-- 4. Creating a group.
create or replace function public.enforce_group_insert() returns trigger
language plpgsql set search_path = public as $$
declare me uuid := (select auth.uid()); a uuid;
begin
  if me is null then return new; end if;
  new.member_ids := array(select distinct x from unnest(coalesce(new.member_ids, '{}'::uuid[]) || array[me]) x);
  foreach a in array new.member_ids loop
    if a <> me then
      if not exists (select 1 from follows f where f.follower_id = me and f.following_id = a and f.status = 'accepted') then
        raise exception 'You can only add people you follow';
      end if;
      if private.is_blocked_between(me, a) then raise exception 'You can''t add that person'; end if;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists trg_group_insert_guard on public.groups;
create trigger trg_group_insert_guard before insert on public.groups for each row execute function public.enforce_group_insert();

-- 5. Post edits: content author-only (incl. reply_to); a reaction change touches only your own key.
create or replace function public.enforce_group_post_author_edit() returns trigger
language plpgsql set search_path = public as $$
declare me uuid := (select auth.uid());
begin
  if me is distinct from old.user_id then
    if (new.id, new.group_id, new.user_id, new.type, new.caption, new.image_url, new.workout, new.created_at, new.reply_to)
       is distinct from
       (old.id, old.group_id, old.user_id, old.type, old.caption, old.image_url, old.workout, old.created_at, old.reply_to)
    then
      raise exception 'Only the author can edit a group post''s content';
    end if;
  end if;
  if me is not null and new.reactions is distinct from old.reactions then
    if (coalesce(new.reactions, '{}'::jsonb) - me::text) is distinct from (coalesce(old.reactions, '{}'::jsonb) - me::text) then
      raise exception 'You can only change your own reaction';
    end if;
    if new.reactions ? me::text and (jsonb_typeof(new.reactions -> me::text) <> 'string' or length(new.reactions ->> me::text) > 16) then
      raise exception 'Bad reaction';
    end if;
  end if;
  return new;
end $$;

create or replace function public.group_post_insert_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.reply_to is not null and not exists (select 1 from group_posts p where p.id = new.reply_to and p.group_id = new.group_id) then
    new.reply_to := null;
  end if;
  return new;
end $$;
drop trigger if exists trg_group_post_insert_guard on public.group_posts;
create trigger trg_group_post_insert_guard before insert on public.group_posts for each row execute function public.group_post_insert_guard();

revoke all on function public.enforce_group_insert() from public, anon, authenticated;
revoke all on function public.group_post_insert_guard() from public, anon, authenticated;
revoke all on function public.enforce_group_creator_manages() from public, anon, authenticated;
revoke all on function public.enforce_group_post_author_edit() from public, anon, authenticated;

-- 6. Atomic reaction.
create or replace function public.react_group_post(p_post uuid, p_emoji text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := (select auth.uid()); r jsonb;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if p_emoji is not null and (length(p_emoji) = 0 or length(p_emoji) > 16) then raise exception 'Bad reaction'; end if;
  update group_posts gp
     set reactions = case when p_emoji is null then coalesce(gp.reactions, '{}'::jsonb) - me::text
                          else coalesce(gp.reactions, '{}'::jsonb) || jsonb_build_object(me::text, p_emoji) end
   where gp.id = p_post
     and exists (select 1 from groups g where g.id = gp.group_id and me = any(g.member_ids))
  returning gp.reactions into r;
  if not found then raise exception 'Message not found'; end if;
  return r;
end $$;
revoke all on function public.react_group_post(uuid, text) from public, anon;
grant execute on function public.react_group_post(uuid, text) to authenticated;

-- 7. Inbox rows.
create or replace function public.group_inbox() returns table (
  group_id uuid, last_id uuid, last_user_id uuid, last_type text, last_caption text,
  last_at timestamptz, unread int, muted boolean)
language sql stable security invoker set search_path = public as $$
  select g.id, lp.id, lp.user_id, lp.type, left(lp.caption, 200), lp.created_at,
         (select count(*)::int from group_posts p
           where p.group_id = g.id
             and p.user_id is not null and p.user_id <> (select auth.uid())
             and p.created_at > coalesce(s.last_read_at, now() - interval '24 hours')
             and not private.is_blocked_between((select auth.uid()), p.user_id)),
         coalesce(s.muted, false)
    from groups g
    left join group_member_state s on s.group_id = g.id and s.user_id = (select auth.uid())
    left join lateral (
      select p.id, p.user_id, p.type, p.caption, p.created_at from group_posts p
       where p.group_id = g.id
         and (p.user_id is null or not private.is_blocked_between((select auth.uid()), p.user_id))
       order by p.created_at desc limit 1) lp on true
   where (select auth.uid()) = any(g.member_ids);
$$;
revoke all on function public.group_inbox() from public, anon;
grant execute on function public.group_inbox() to authenticated;

-- 8. "Seen by".
create or replace function public.group_read_state(p_group uuid) returns table (user_id uuid, last_read_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.user_id, s.last_read_at
    from group_member_state s join groups g on g.id = s.group_id
   where s.group_id = p_group
     and (select auth.uid()) = any(g.member_ids)
     and s.user_id = any(g.member_ids);
$$;
revoke all on function public.group_read_state(uuid) from public, anon;
grant execute on function public.group_read_state(uuid) to authenticated;

-- 9. Push.
drop trigger if exists send_group_post_push_trigger on public.group_posts;
create trigger send_group_post_push_trigger after insert on public.group_posts
  for each row execute function supabase_functions.invoke_push_webhook('send-message-push');

-- 10. Leaving (group_chats_v1_leave).
create or replace function public.leave_group(p_group uuid) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := (select auth.uid()); g record;
begin
  if me is null then raise exception 'Not signed in'; end if;
  select id, member_ids, created_by into g from groups where id = p_group for update;
  if not found or not (me = any(g.member_ids) or me = g.created_by) then raise exception 'Not a member'; end if;
  if not exists (select 1 from unnest(g.member_ids) m where m <> me) then
    return 'last_member';
  end if;
  update groups set member_ids = array_remove(member_ids, me) where id = p_group;
  delete from group_member_state where group_id = p_group and user_id = me;
  return 'left';
end $$;
revoke all on function public.leave_group(uuid) from public, anon;
grant execute on function public.leave_group(uuid) to authenticated;

-- ── group_chats_v2_audit (applied Dec 20 2026, after a cold-context audit) ──────────────────
-- (a) enforce_group_post_author_edit: id/group_id/user_id/created_at/client_id immutable for
--     EVERYONE incl. the author (an author could re-attribute their own message to another member).
-- (b) enforce_group_insert keeps member order (it decides handover) and pins created_by := me.
-- (c) add_group_members(p_group, p_ids[]) / remove_group_member(p_group, p_user): membership is
--     computed on the server's locked row, never a stale phone copy (a creator removing someone
--     used to silently kick a person another member had just added). The membership trigger still
--     runs with the caller's auth.uid().
-- (d) leave_group: "last_member" counts only LIVE co-members.
-- (e) mark_group_read(p_group): last_read_at = server now(), not the phone clock.
-- (f) group_inbox() also returns name/description/created_by/member_ids so a group you were just
--     added to appears before the next full refresh.
-- Full text: see the migration `group_chats_v2_audit` in the Supabase migration history.

-- ── group_chats_v3_mutual (applied Dec 20 2026) ─────────────────────────────────────────────
-- Mo's call: only people you FOLLOW EACH OTHER with can be added (create or add). Both
-- enforce_group_creator_manages and enforce_group_insert now require accepted follows in BOTH
-- directions: 'You can only add people who follow you back'. Full text in the migration history.

-- ============================================================================================
-- group_chats_v4_creator_lock (Dec 21 2026, applied live): the creator may change created_by only
-- while leaving and only to a remaining member; every signed-in edit keeps the creator a member;
-- the reply_to guard also runs on UPDATE.  (Full function text: see the live definition of
-- public.enforce_group_creator_manages — the v4 body adds the `elsif new.created_by is distinct
-- from old.created_by` branch and the final "creator must stay a member" check.)
drop trigger if exists trg_group_post_insert_guard on public.group_posts;
create trigger trg_group_post_insert_guard before insert or update of reply_to, group_id on public.group_posts
  for each row execute function group_post_insert_guard();

-- group_chats_v5_reactions_object (Dec 21 2026, applied live)
update public.group_posts set reactions = '{}'::jsonb where reactions is not null and jsonb_typeof(reactions) <> 'object';
alter table public.group_posts alter column reactions set default '{}'::jsonb;
alter table public.group_posts add constraint group_posts_reactions_object check (reactions is null or jsonb_typeof(reactions) = 'object');
-- react_group_post now coerces a non-object reactions value to '{}' before || / -.
