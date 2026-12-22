-- Group chats: the CURRENT live definitions (Dec 21 2026), dumped with pg_get_functiondef after
-- migrations group_chats_v1, v1_leave, v2_audit, v3_mutual, v4_creator_lock, v5_reactions_object.
-- 20261220_group_chats.sql records v1 in full and the later steps only as summaries; this file
-- is the source of truth for the functions below. Replaying the older file alone would put back
-- the pre-audit triggers.
-- Functions changed again on Dec 22 2026: see 20261222_group_chats_v6.sql, which wins.

CREATE OR REPLACE FUNCTION public.add_group_members(p_group uuid, p_ids uuid[])
 RETURNS uuid[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := (select auth.uid()); g record; out_ids uuid[];
begin
  if me is null then raise exception 'Not signed in'; end if;
  select id, member_ids, created_by into g from groups where id = p_group for update;
  if not found or not (me = any(g.member_ids)) then raise exception 'Not a member'; end if;
  update groups set member_ids = array(
      select v from (select v, min(ord) o from unnest(g.member_ids || coalesce(p_ids, '{}'::uuid[])) with ordinality t(v, ord) group by v) x order by o)
   where id = p_group returning member_ids into out_ids;
  return out_ids;
end $function$
;

CREATE OR REPLACE FUNCTION public.enforce_group_creator_manages()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
  elsif new.created_by is distinct from old.created_by then
    -- The creator may hand the group over only while leaving it, and only to a member who stays.
    if new.created_by is null or not (new.created_by = any(new.member_ids))
       or not (new.created_by = any(old.member_ids)) or me = any(new.member_ids) then
      raise exception 'The group can only be handed to a remaining member when you leave';
    end if;
  elsif me = any(removed) then
    heir := (select m.v from unnest(new.member_ids) with ordinality m(v, ord)
              where m.v <> me and exists (select 1 from profiles p where p.id = m.v)
              order by m.ord limit 1);
    if heir is not null then new.created_by := heir; end if;
  end if;
  -- Signed-in edits must leave the creator inside the group.
  if me is not null and not (new.created_by = any(new.member_ids)) then
    raise exception 'The group''s creator must stay a member';
  end if;
  if cardinality(added) > 0 then
    if me is null or not (me = any(old.member_ids) or me = old.created_by) then
      raise exception 'Only members can add people';
    end if;
    foreach a in array added loop
      if not exists (select 1 from follows f where f.follower_id = me and f.following_id = a and f.status = 'accepted')
         or not exists (select 1 from follows f where f.follower_id = a and f.following_id = me and f.status = 'accepted') then
        raise exception 'You can only add people who follow you back';
      end if;
      if private.is_blocked_between(me, a) then
        raise exception 'You can''t add that person';
      end if;
    end loop;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.enforce_group_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare me uuid := (select auth.uid()); a uuid;
begin
  if me is null then return new; end if;
  new.created_by := me;
  new.member_ids := array(
    select v from (select v, min(ord) o from unnest(array[me] || coalesce(new.member_ids, '{}'::uuid[])) with ordinality t(v, ord) group by v) x
    order by o);
  foreach a in array new.member_ids loop
    if a <> me then
      if not exists (select 1 from follows f where f.follower_id = me and f.following_id = a and f.status = 'accepted')
         or not exists (select 1 from follows f where f.follower_id = a and f.following_id = me and f.status = 'accepted') then
        raise exception 'You can only add people who follow you back';
      end if;
      if private.is_blocked_between(me, a) then raise exception 'You can''t add that person'; end if;
    end if;
  end loop;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.enforce_group_post_author_edit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare me uuid := (select auth.uid());
begin
  if me is not null and (new.id, new.group_id, new.user_id, new.created_at, new.client_id)
     is distinct from (old.id, old.group_id, old.user_id, old.created_at, old.client_id) then
    raise exception 'A message''s author, group and time cannot change';
  end if;
  if me is distinct from old.user_id then
    if (new.type, new.caption, new.image_url, new.workout, new.reply_to)
       is distinct from (old.type, old.caption, old.image_url, old.workout, old.reply_to) then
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
end $function$
;

CREATE OR REPLACE FUNCTION public.group_inbox()
 RETURNS TABLE(group_id uuid, name text, description text, created_by uuid, member_ids uuid[], last_id uuid, last_user_id uuid, last_type text, last_caption text, last_at timestamp with time zone, unread integer, muted boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select g.id, g.name, g.description, g.created_by, g.member_ids,
         lp.id, lp.user_id, lp.type, left(lp.caption, 200), lp.created_at,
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
$function$
;

CREATE OR REPLACE FUNCTION public.group_post_insert_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.reply_to is not null and not exists (select 1 from group_posts p where p.id = new.reply_to and p.group_id = new.group_id) then
    new.reply_to := null;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.group_read_state(p_group uuid)
 RETURNS TABLE(user_id uuid, last_read_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select s.user_id, s.last_read_at
    from group_member_state s join groups g on g.id = s.group_id
   where s.group_id = p_group
     and (select auth.uid()) = any(g.member_ids)
     and s.user_id = any(g.member_ids);
$function$
;

CREATE OR REPLACE FUNCTION public.leave_group(p_group uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := (select auth.uid()); g record;
begin
  if me is null then raise exception 'Not signed in'; end if;
  select id, member_ids, created_by into g from groups where id = p_group for update;
  if not found or not (me = any(g.member_ids) or me = g.created_by) then raise exception 'Not a member'; end if;
  if not exists (select 1 from unnest(g.member_ids) m where m <> me and exists (select 1 from profiles p where p.id = m)) then
    return 'last_member';
  end if;
  update groups set member_ids = array_remove(member_ids, me) where id = p_group;
  delete from group_member_state where group_id = p_group and user_id = me;
  return 'left';
end $function$
;

CREATE OR REPLACE FUNCTION public.mark_group_read(p_group uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := (select auth.uid());
begin
  if me is null or not exists (select 1 from groups g where g.id = p_group and me = any(g.member_ids)) then return; end if;
  insert into group_member_state (group_id, user_id, last_read_at) values (p_group, me, now())
  on conflict (group_id, user_id) do update set last_read_at = now();
end $function$
;

CREATE OR REPLACE FUNCTION public.react_group_post(p_post uuid, p_emoji text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := (select auth.uid()); r jsonb;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if p_emoji is not null and (length(p_emoji) = 0 or length(p_emoji) > 16) then raise exception 'Bad reaction'; end if;
  update group_posts gp
     set reactions = case when p_emoji is null then (case when jsonb_typeof(gp.reactions) = 'object' then gp.reactions else '{}'::jsonb end) - me::text
                          else (case when jsonb_typeof(gp.reactions) = 'object' then gp.reactions else '{}'::jsonb end) || jsonb_build_object(me::text, p_emoji) end
   where gp.id = p_post
     and exists (select 1 from groups g where g.id = gp.group_id and me = any(g.member_ids))
  returning gp.reactions into r;
  if not found then raise exception 'Message not found'; end if;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION public.remove_group_member(p_group uuid, p_user uuid)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := (select auth.uid()); g record; out_ids uuid[];
begin
  if me is null then raise exception 'Not signed in'; end if;
  select id, member_ids, created_by into g from groups where id = p_group for update;
  if not found or me is distinct from g.created_by then raise exception 'Only the group creator can remove people'; end if;
  if p_user = me then raise exception 'Use leave_group to leave'; end if;
  update groups set member_ids = array_remove(member_ids, p_user) where id = p_group returning member_ids into out_ids;
  delete from group_member_state where group_id = p_group and user_id = p_user;
  return out_ids;
end $function$
;

-- RPC grants: signed-in users only.
revoke all on function public.add_group_members(uuid, uuid[]) from public, anon;
revoke all on function public.remove_group_member(uuid, uuid) from public, anon;
revoke all on function public.leave_group(uuid) from public, anon;
revoke all on function public.mark_group_read(uuid) from public, anon;
revoke all on function public.react_group_post(uuid, text) from public, anon;
revoke all on function public.group_read_state(uuid) from public, anon;
revoke all on function public.group_inbox() from public, anon;
grant execute on function public.add_group_members(uuid, uuid[]) to authenticated;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;
grant execute on function public.leave_group(uuid) to authenticated;
grant execute on function public.mark_group_read(uuid) to authenticated;
grant execute on function public.react_group_post(uuid, text) to authenticated;
grant execute on function public.group_read_state(uuid) to authenticated;
grant execute on function public.group_inbox() to authenticated;
