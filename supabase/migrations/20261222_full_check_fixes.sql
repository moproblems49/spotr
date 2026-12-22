-- FULL SECURITY CHECK, Dec 22 2026. The database half of what the reviewers found.

-- 2. JSON other people's phones render must have the shape the app expects, or one bad row crashes
--    everyone who sees it. EXECUTE is granted because a CHECK runs with the writer's privileges.
create or replace function public.json_flat(j jsonb, nested text[] default '{}') returns boolean
language sql immutable set search_path = '' as $$
  select case when j is null or jsonb_typeof(j) = 'null' then true
    when jsonb_typeof(j) <> 'object' then false
    else not exists (select 1 from jsonb_each(j) e
      where jsonb_typeof(e.value) in ('object','array') and not (e.key = any(nested))) end $$;

-- A name that is also a built-in JavaScript property breaks name lookups in older app versions.
create or replace function public.safe_name(n text) returns boolean
language sql immutable set search_path = '' as $$
  select n is null or n !~* '(__proto__|constructor|prototype|hasownproperty|isprototypeof|propertyisenumerable|tolocalestring|tostring|valueof|__(define|lookup)[gs]etter__)' $$;

-- strict: a shared card (name and sets required). Not strict: a log or a program, where a field may be missing.
create or replace function public.exercises_ok(a jsonb, strict boolean) returns boolean
language sql immutable set search_path = '' as $$
  select case when a is null or jsonb_typeof(a) <> 'array' then false
    else not exists (
      select 1 from jsonb_array_elements(a) x where case
        when jsonb_typeof(x) <> 'object' then true
        when coalesce(jsonb_typeof(x->'name'),'-') <> 'string' and (strict or jsonb_typeof(x->'name') is not null) then true
        when not public.safe_name(x->>'name') then true
        when strict and coalesce(jsonb_typeof(x->'sets'),'-') <> 'array' then true
        when not public.json_flat(x, array['sets']) then true
        when jsonb_typeof(x->'sets') = 'object' then true
        when jsonb_typeof(x->'sets') = 'array' then exists (
          select 1 from jsonb_array_elements(x->'sets') s where jsonb_typeof(s) <> 'object' or not public.json_flat(s))
        else false end) end $$;

create or replace function public.workout_card_ok(w jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when w is null or jsonb_typeof(w) = 'null' then true
    when jsonb_typeof(w) <> 'object' then false
    else coalesce(jsonb_typeof(w->'name'),'null') in ('string','null')
     and public.json_flat(w, array['exercises','hrSummary'])
     and public.json_flat(w->'hrSummary')
     and public.exercises_ok(w->'exercises', true) end $$;

create or replace function public.program_days_ok(d jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when d is null then true when jsonb_typeof(d) <> 'array' then false
    else not exists (select 1 from jsonb_array_elements(d) x where case
      when jsonb_typeof(x) <> 'object' then true
      when not public.json_flat(x, array['exercises']) then true
      when jsonb_typeof(x->'exercises') is null then false
      else not public.exercises_ok(x->'exercises', false) end) end $$;

revoke execute on function public.json_flat(jsonb,text[]), public.safe_name(text), public.exercises_ok(jsonb,boolean),
  public.workout_card_ok(jsonb), public.program_days_ok(jsonb) from public;
grant execute on function public.json_flat(jsonb,text[]), public.safe_name(text), public.exercises_ok(jsonb,boolean),
  public.workout_card_ok(jsonb), public.program_days_ok(jsonb) to anon, authenticated, service_role;

-- 3. Shapes and sizes. One account could store megabytes in a field every other phone downloads.
alter table public.posts add constraint posts_shape check (
  public.workout_card_ok(workout) and public.json_flat(run) and public.json_flat(yoga)
  and public.json_flat(achievement, array['muscles']) and public.json_flat(achievement->'muscles')
  and char_length(coalesce(run::text,'')) <= 20000 and char_length(coalesce(yoga::text,'')) <= 20000
  and char_length(coalesce(achievement::text,'')) <= 20000
  and char_length(type) <= 32 and char_length(coalesce(unit,'')) <= 16);
alter table public.group_posts add constraint group_posts_shape check (
  public.workout_card_ok(workout) and char_length(coalesce(workout::text,'')) <= 300000
  and char_length(coalesce(type,'')) <= 32);
alter table public.workout_history add constraint workout_history_shape check (
  public.exercises_ok(exercises, false) and char_length(exercises::text) <= 300000
  and char_length(day_name) <= 300 and public.json_flat(hr_summary) and char_length(coalesce(hr_summary::text,'')) <= 5000);
alter table public.programs add constraint programs_shape check (
  public.program_days_ok(days) and char_length(coalesce(days::text,'')) <= 500000 and char_length(name) <= 300);
alter table public.workout_codes add constraint workout_codes_shape check (
  public.exercises_ok(exercises, false) and char_length(exercises::text) <= 300000 and char_length(coalesce(day_name,'')) <= 300);
alter table public.profiles add constraint profiles_public_sizes check (
  char_length(coalesce(avatar_url,'')) <= 2048 and char_length(coalesce(cover_url,'')) <= 2048
  and char_length(coalesce(avatar_emoji,'')) <= 32 and char_length(coalesce(theme,'')) <= 64
  and char_length(coalesce(unit,'')) <= 16 and char_length(coalesce(strength_sex,'')) <= 16);
alter table public.reports add constraint reports_sizes check (
  char_length(coalesce(details,'')) <= 5000 and char_length(coalesce(reason,'')) <= 200
  and char_length(coalesce(content_type,'')) <= 100 and char_length(coalesce(content_id,'')) <= 100);

-- 4. Photos other people load must live in our own storage. A trigger, not a CHECK, because one old
--    post still holds its picture inline and its owner must still be able to edit it.
create or replace function public.own_media_only() returns trigger language plpgsql set search_path = '' as $$
declare ok constant text := '^https://zwsoxvekobvtvsphesef\.supabase\.co/storage/v1/object/public/[A-Za-z0-9_./-]+(\?[A-Za-z0-9_=&.-]*)?$';
  n jsonb := to_jsonb(new); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}' end; k text; v text;
begin
  foreach k in array tg_argv loop
    v := n->>k;
    if v is not null and v <> '' and v is distinct from (o->>k) and (v !~ ok or v like '%..%') then
      raise exception 'That photo link is not allowed' using errcode = '23514';
    end if;
  end loop;
  return new;
end $$;
revoke execute on function public.own_media_only() from public, anon, authenticated;
create trigger trg_own_media before insert or update of image_url on public.posts for each row execute function public.own_media_only('image_url');
create trigger trg_own_media before insert or update of avatar_url, cover_url on public.profiles for each row execute function public.own_media_only('avatar_url','cover_url');

-- 5. Signed-out inserts could fill the disk: cap both intake tables.
alter table public.client_errors add constraint client_errors_size2 check (
  char_length(coalesce(ua,'')) <= 1000 and char_length(coalesce(app_version,'')) <= 200);
alter table public.feedback add constraint feedback_size2 check (char_length(coalesce(app_version,'')) <= 200);
create index if not exists client_errors_created_at_idx on public.client_errors(created_at);
create index if not exists feedback_created_at_idx on public.feedback(created_at);
create or replace function public.intake_cap() returns trigger language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  new.created_at := now();
  execute format('select count(*) from (select 1 from public.%I where created_at > now() - interval ''1 hour'' limit 500) q', tg_table_name) into n;
  if n >= 500 then return null; end if;
  return new;
end $$;
revoke execute on function public.intake_cap() from public, anon, authenticated;
create trigger trg_intake_cap before insert on public.client_errors for each row execute function public.intake_cap();
create trigger trg_intake_cap before insert on public.feedback for each row execute function public.intake_cap();

-- 6. Flooding someone's phone. Per sender, per minute; and re-liking or re-following does not notify again that day.
create index if not exists messages_sender_created_idx on public.messages(sender_id, created_at);
create or replace function public.send_rate_cap() returns trigger language plpgsql security definer set search_path = '' as $$
declare n int; who uuid := (to_jsonb(new)->>tg_argv[0])::uuid;
begin
  if auth.uid() is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('send:' || tg_table_name || who::text));
  execute format('select count(*) from public.%I where %I = $1 and created_at > now() - interval ''1 minute''', tg_table_name, tg_argv[0]) into n using who;
  if n >= tg_argv[1]::int then raise exception 'You''re going too fast. Wait a minute and try again.'; end if;
  return new;
end $$;
revoke execute on function public.send_rate_cap() from public, anon, authenticated;
create trigger trg_send_rate before insert on public.messages for each row execute function public.send_rate_cap('sender_id','60');
create trigger trg_send_rate before insert on public.comments for each row execute function public.send_rate_cap('user_id','30');
create trigger trg_send_rate before insert on public.group_posts for each row execute function public.send_rate_cap('user_id','60');

create or replace function supabase_functions.invoke_push_webhook() returns trigger
language plpgsql security definer set search_path to 'supabase_functions','net','vault','public' as $function$
declare
  fn_name text := TG_ARGV[0]; anon_key text; webhook_secret text; payload jsonb; request_id bigint; r jsonb := to_jsonb(NEW); n int := 0;
begin
  -- on_kudos_created / on_follow_created run first (alphabetical), so the current one is already counted.
  if TG_TABLE_NAME = 'kudos' then
    select count(*) into n from public.notifications where from_user_id = (r->>'user_id')::uuid and type = 'kudos'
      and post_id = (r->>'post_id')::uuid and created_at > now() - interval '24 hours';
  elsif TG_TABLE_NAME = 'follows' then
    select count(*) into n from public.notifications where from_user_id = (r->>'follower_id')::uuid and type = 'follow'
      and user_id = (r->>'following_id')::uuid and created_at > now() - interval '24 hours';
  end if;
  if n > 1 then return NEW; end if;

  select decrypted_secret into anon_key from vault.decrypted_secrets where name = 'push_anon_key';
  select decrypted_secret into webhook_secret from vault.decrypted_secrets where name = 'push_webhook_secret';
  payload = jsonb_build_object('type', TG_OP, 'table', TG_TABLE_NAME, 'schema', TG_TABLE_SCHEMA, 'record', NEW, 'old_record', null);
  select http_post into request_id from net.http_post(
    'https://zwsoxvekobvtvsphesef.supabase.co/functions/v1/' || fn_name, payload, '{}'::jsonb,
    jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || anon_key,'x-webhook-secret', webhook_secret), 5000);
  insert into supabase_functions.hooks (hook_table_id, hook_name, request_id) values (TG_RELID, TG_NAME, request_id);
  return NEW;
end $function$;

-- Repeats also filled the notifications list.
create or replace function public.handle_new_kudos() returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare post_owner uuid;
begin
  select user_id into post_owner from public.posts where id = new.post_id;
  if post_owner != new.user_id and (select count(*) from public.notifications where from_user_id = new.user_id and type = 'kudos'
      and post_id = new.post_id and created_at > now() - interval '24 hours') < 2 then
    insert into public.notifications (user_id, from_user_id, type, post_id) values (post_owner, new.user_id, 'kudos', new.post_id);
  end if;
  return new;
end $function$;
create or replace function public.handle_new_follow() returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if (select count(*) from public.notifications where from_user_id = new.follower_id and type = 'follow'
      and user_id = new.following_id and created_at > now() - interval '24 hours') < 2 then
    insert into public.notifications (user_id, from_user_id, type) values (new.following_id, new.follower_id, 'follow');
  end if;
  return new;
end $function$;

-- 7. Creating a code tells you whether it already exists, which got round the redeem limit. Now a taken
--    code is swapped for a fresh one instead of refused, and each person may create 30 an hour.
create table if not exists public.code_mints (user_id uuid not null references public.profiles(id) on delete cascade, at timestamptz not null default now());
alter table public.code_mints enable row level security;
revoke all on public.code_mints from anon, authenticated;
create index if not exists code_mints_user_at_idx on public.code_mints(user_id, at);
create or replace function public.guard_code_mint() returns trigger language plpgsql security definer set search_path = '' as $$
declare col text := tg_argv[0]; who uuid := (to_jsonb(new)->>tg_argv[1])::uuid; r jsonb := to_jsonb(new);
  c text := r->>col; taken boolean; mine boolean; abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; i int; suffix text;
begin
  if c is null or auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and c is not distinct from (to_jsonb(old)->>col) then return new; end if;
  if tg_table_name = 'programs' and tg_op = 'INSERT' then   -- re-saving your own program is not a new code
    select exists (select 1 from public.programs p where p.id = (r->>'id')::uuid and p.share_code = c and p.user_id = who) into mine;
    if mine then return new; end if;
  end if;
  perform pg_advisory_xact_lock(hashtext('mint:' || who::text));
  delete from public.code_mints where user_id = who and at < now() - interval '1 hour';
  if (select count(*) from public.code_mints where user_id = who) >= 30 then
    raise exception 'Too many new codes. Try again in an hour.';
  end if;
  insert into public.code_mints(user_id) values (who);
  execute format('select exists (select 1 from public.%I where %I = $1)', tg_table_name, col) into taken using c;
  if taken then
    b := extensions.gen_random_bytes(8); suffix := '';
    for i in 0..7 loop suffix := suffix || substr(abc, get_byte(b, i) % length(abc) + 1, 1); end loop;
    new := jsonb_populate_record(new, jsonb_build_object(col, split_part(c,'-',1) || '-' || suffix));
  end if;
  return new;
end $$;
revoke execute on function public.guard_code_mint() from public, anon, authenticated;
create trigger trg_guard_code_mint before insert or update of share_code on public.programs for each row execute function public.guard_code_mint('share_code','user_id');
create trigger trg_guard_code_mint before insert or update of code on public.workout_codes for each row execute function public.guard_code_mint('code','user_id');
create trigger trg_guard_code_mint before insert or update of code on public.coach_links for each row execute function public.guard_code_mint('code','athlete_id');

-- 8. A story is gone after 24 hours on the server too, not just hidden by the app.
alter policy "Posts visible to owner, followers, and public profiles" on public.posts using (
  ((select auth.uid()) = user_id
   or public.profile_is_public(user_id)
   or exists (select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.following_id = posts.user_id and f.status = 'accepted'))
  and not private.is_blocked_between((select auth.uid()), user_id)
  and (type is distinct from 'story' or user_id = (select auth.uid()) or created_at > now() - interval '24 hours'));

-- 9. The public profile list: no longer publishes sex, and hides you from people you blocked.
create or replace view public.public_profiles as
  select id, username, name, bio, avatar_emoji, avatar_url, cover_url, cover_pos, unit, theme, is_public,
    null::text as strength_sex, created_at, weekly_target
  from public.profiles
  where (is_public = true or (select auth.uid()) is not null)
    and not exists (select 1 from public.blocked_users b where b.blocker_id = profiles.id and b.blocked_id = (select auth.uid()));

-- 10. A delivered message stays delivered: a sender could erase evidence before it was reported. The app
--     never offered this, and deleting an account still removes them (cascade).
drop policy "Users delete own messages" on public.messages;

-- 11. Import ids (uuid version 8) are derived from facts someone could know, so retiring one could lock
--     its real owner out for good.
create or replace function public.retire_workout_id() returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  -- During an account deletion the profile is already gone: record nothing (the FK would abort it).
  insert into public.retired_workout_ids(id, user_id)
  select old.id, old.user_id where substr(old.id::text, 15, 1) = '4'
    and exists (select 1 from public.profiles p where p.id = old.user_id)
  on conflict (id) do nothing;
  return null;
end $function$;
delete from public.retired_workout_ids where substr(id::text, 15, 1) <> '4';

-- 12. Signing up as "@name" failed as "username taken". Clean it instead (covers installed versions).
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  insert into public.profiles (id, username, name) values (
    new.id,
    left(coalesce(nullif(regexp_replace(coalesce(new.raw_user_meta_data->>'username',''), '[[:space:]@]', '', 'g'), ''),
      regexp_replace(split_part(new.email,'@',1), '[[:space:]@]', '', 'g')), 64),
    left(coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)), 200));
  return new;
end $function$;

-- 12b. Handles that read as the app itself. Existing ones keep theirs.
create or replace function public.reserved_username() returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is null and tg_op = 'UPDATE' then return new; end if;
  if (tg_op = 'INSERT' or new.username is distinct from old.username)
     and translate(lower(new.username), '013457_.-', 'oieasat') ~ '(seshd|support|official|admin|moderator)' then
    raise exception 'That username is reserved' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public.reserved_username() from public, anon, authenticated;
create trigger trg_reserved_username before insert or update of username on public.profiles for each row execute function public.reserved_username();

-- 13. One phone, one account: notifications follow whoever signed in there last.
create or replace function public.one_owner_per_push_token() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.push_token is not null and new.push_token is distinct from old.push_token then
    update public.profiles set push_token = null where push_token = new.push_token and id <> new.id;
  end if;
  return null;
end $$;
revoke execute on function public.one_owner_per_push_token() from public, anon, authenticated;
create trigger trg_one_owner_per_push_token after update of push_token on public.profiles for each row execute function public.one_owner_per_push_token();
