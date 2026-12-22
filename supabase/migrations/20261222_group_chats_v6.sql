-- group_chats_v6_audit3 (Dec 22 2026). Supersedes the same functions in 20261221_group_chats_current.sql.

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
  if me is not null then
    -- Row identity is fixed; the member list keeps its join order (who inherits the group depends
    -- on it), carries no duplicates, and is never null.
    new.id := old.id;
    new.created_at := old.created_at;
    new.member_ids := array(
      select x.v from (select v, min(ord) as o from unnest(coalesce(new.member_ids, '{}'::uuid[])) with ordinality t(v, ord)
                        where v is not null group by v) x
       order by coalesce(array_position(old.member_ids, x.v), 2147483647), x.o);
  end if;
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
  if me is not null and not coalesce(new.created_by = any(new.member_ids), false) then
    raise exception 'The group''s creator must stay a member';
  end if;
  if cardinality(added) > 0 then
    if cardinality(new.member_ids) > 100 then raise exception 'A group can have up to 100 people'; end if;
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
  if cardinality(new.member_ids) > 100 then raise exception 'A group can have up to 100 people'; end if;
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
  -- Deleting a message makes the FK clear reply_to on every reply to it, as an UPDATE of someone
  -- else's row. That is not an edit: allow it only when the quoted message is really gone and
  -- nothing else moved. Refusing it made a replied-to message, and its author's whole account,
  -- impossible to delete.
  if me is distinct from old.user_id
     and not (new.reply_to is null and old.reply_to is not null
              and not exists (select 1 from group_posts p where p.id = old.reply_to)
              and (new.type, new.caption, new.image_url, new.workout)
                  is not distinct from (old.type, old.caption, old.image_url, old.workout)) then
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

CREATE OR REPLACE FUNCTION public.group_post_insert_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  -- The server owns the time and starts a message with no reactions.
  if tg_op = 'INSERT' and (select auth.uid()) is not null then
    new.created_at := now();
    new.reactions := '{}'::jsonb;
  end if;
  if new.reply_to is not null and not exists (select 1 from group_posts p where p.id = new.reply_to and p.group_id = new.group_id) then
    new.reply_to := null;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.remove_user_from_all_groups(p_user uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  n int := 0;
begin
  if p_user is null then
    return 0;
  end if;
  -- LOCAL (third arg true) so the impersonation cannot outlive this statement.
  perform set_config('request.jwt.claims', json_build_object('sub', p_user::text)::text, true);
  -- Groups they created are left to the profile delete trigger (hand over or cascade).
  update groups
     set member_ids = array_remove(member_ids, p_user)
   where member_ids @> array[p_user] and created_by is distinct from p_user;
  get diagnostics n = row_count;
  return n;
end;
$function$
;

-- Every photo a user ever put in any group chat, including groups they have since left (their own
-- rows are invisible to them there, so the app cannot find these). For delete-account only.
CREATE OR REPLACE FUNCTION public.group_image_paths_of(p_user uuid)
 RETURNS SETOF text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.name from storage.objects o
   where p_user is not null and o.bucket_id = 'group-images'
     and (o.owner = p_user or o.owner_id = p_user::text);
$function$
;
revoke all on function public.group_image_paths_of(uuid) from public, anon, authenticated;
grant execute on function public.group_image_paths_of(uuid) to service_role;

create index if not exists group_posts_reply_to_idx on public.group_posts (reply_to) where reply_to is not null;
alter table public.groups add constraint groups_text_size check (
  char_length(name) between 1 and 80 and char_length(coalesce(description, '')) <= 500 and char_length(coalesce(icon, '')) <= 16);
alter table public.group_posts add constraint group_posts_caption_size check (char_length(coalesce(caption, '')) <= 5000);
