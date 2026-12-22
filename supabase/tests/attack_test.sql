-- ATTACK TEST. Replays every hole we have found, plus the normal actions that must keep working.
-- Run the whole file as ONE execute_sql call during the health sweep. It ALWAYS ends in an "error":
-- that is how everything it did gets rolled back. Read the message:
--   ATTACK TEST PASS (n checks)            good
--   ATTACK TEST FAIL: <name> ...           a hole is open, or a normal action broke
-- 'block' = refused or changed 0 rows. 'allow' = touched at least one row. An error that is not a
-- real refusal (a renamed column, say) counts as a FAIL, so the test cannot rot into a silent pass.
do $test$
declare
  v uuid := gen_random_uuid();  -- victim: PRIVATE account
  p uuid := gen_random_uuid();  -- public account
  x uuid := gen_random_uuid();  -- stranger
  f uuid := gen_random_uuid();  -- victim's accepted follower (mutual)
  c uuid := gen_random_uuid();  -- coach the victim removed
  b uuid := gen_random_uuid();  -- blocked by p
  vpost uuid := gen_random_uuid(); ppost uuid := gen_random_uuid(); vwork uuid := gen_random_uuid();
  link uuid := gen_random_uuid(); grp uuid := gen_random_uuid(); gmsg uuid := gen_random_uuid();
  dm uuid := gen_random_uuid(); cmt uuid := gen_random_uuid(); story uuid := gen_random_uuid(); u uuid;
  t text[]; q text; n int; st text; msg text; outcome text; fails text := ''; total int := 0;
  cases text[] := array[
   -- name | actor | expected | sql
   ['anon edits a profile through the public view','anon','block','update public_profiles set name=''h'' where id={p}'],
   ['anon deletes through the public view','anon','block','delete from public_profiles where id={p}'],
   ['stranger makes a private account public','x','block','update public_profiles set is_public=true where id={v}'],
   ['stranger edits a profile','x','block','update profiles set name=''h'' where id={v}'],
   ['stranger reads private profile row','x','block','select 1 from profiles where id={v}'],
   ['stranger reads private posts','x','block','select 1 from posts where user_id={v}'],
   ['stranger reads private workouts','x','block','select 1 from workout_history where user_id={v}'],
   ['stranger reads private workouts via view','x','block','select 1 from public_workouts where user_id={v}'],
   ['stranger reads private comments','x','block','select 1 from comments where post_id={vpost}'],
   ['anon reads finish times','anon','block','select 1 from workout_history where user_id={p}'],
   ['stranger comments on a private post','x','block','insert into comments(post_id,user_id,text) values({vpost},{x},''h'')'],
   ['stranger likes a private post','x','block','insert into kudos(post_id,user_id) values({vpost},{x})'],
   ['blocked person comments','b','block','insert into comments(post_id,user_id,text) values({ppost},{b},''h'')'],
   ['blocked person likes','b','block','insert into kudos(post_id,user_id) values({ppost},{b})'],
   ['blocked person messages','b','block','insert into messages(sender_id,recipient_id,text) values({b},{p},''h'')'],
   ['blocked person follows','b','block','insert into follows(follower_id,following_id) values({b},{p})'],
   ['blocked person reads posts','b','block','select 1 from posts where user_id={p}'],
   ['comment as someone else','x','block','insert into comments(post_id,user_id,text) values({ppost},{f},''h'')'],
   ['post as someone else','x','block','insert into posts(user_id,caption) values({p},''h'')'],
   ['message as someone else','x','block','insert into messages(sender_id,recipient_id,text) values({p},{f},''h'')'],
   ['read other people''s messages','x','block','select 1 from messages where id={dm}'],
   ['recipient rewrites a message','f','block','update messages set text=''HACKED'' where id={dm}'],
   ['delete someone''s post','x','block','delete from posts where id={ppost}'],
   ['hand my post to someone else','p','block','update posts set user_id={x} where id={ppost}'],
   ['move a comment to a private post','x','block','with r as (update comments set post_id={vpost} where id={cmt} returning post_id) select 1 from r where post_id={vpost}'],
   ['fake likes on my comment','x','block','with r as (update comments set likes=''["a"]'' where id={cmt} returning likes) select 1 from r where likes<>''[]'''],
   ['future-dated post','x','block','with r as (insert into posts(user_id,caption,created_at) values({x},''h'',now()+interval ''5 years'') returning created_at) select 1 from r where created_at>now()'],
   ['future-dated message','x','block','with r as (insert into messages(sender_id,recipient_id,text,created_at) values({x},{p},''h'',now()+interval ''5 years'') returning created_at) select 1 from r where created_at>now()'],
   ['giant comment','x','block','insert into comments(post_id,user_id,text) values({ppost},{x},repeat(''x'',6000))'],
   ['approve my own follow request','x','block','with r as (insert into follows(follower_id,following_id,status) values({x},{v},''accepted'') returning status) select 1 from r where status=''accepted'''],
   ['removed coach reads the log','c','block','select 1 from workout_history where user_id={v}'],
   ['removed coach undoes the removal','c','block','with r as (update coach_links set revoked_at=null where id={link} returning revoked_at) select 1 from r where revoked_at is null'],
   ['coach points the link at another athlete','c','block','update coach_links set athlete_id={p} where id={link}'],
   ['claim a coach link on a stranger','x','block','insert into coach_links(athlete_id,coach_id,code,redeemed_at) values({v},{x},''ZZATTACK'',now())'],
   ['post with someone else''s workout id','x','block','insert into posts(user_id,caption,client_id) values({x},''h'',{vwork})'],
   ['overwrite someone''s workout','x','block','insert into workout_history(id,user_id,workout_date,day_name,exercises) values({vwork},{x},current_date,''h'',''[]'') on conflict (id) do update set day_name=''h'''],
   ['outsider reads a group','x','block','select 1 from group_posts where group_id={grp}'],
   ['outsider posts in a group','x','block','insert into group_posts(group_id,user_id,type,caption) values({grp},{x},''text'',''h'')'],
   ['outsider joins a group','x','block','update groups set member_ids=member_ids||{x} where id={grp}'],
   ['member adds a non-friend','f','block','update groups set member_ids=member_ids||{x} where id={grp}'],
   ['member kicks the creator','f','block','update groups set member_ids=array[{f}] where id={grp}'],
   ['creator hands the group to a stranger','v','block','update groups set created_by={x} where id={grp}'],
   ['member rewrites someone''s group message','f','block','update group_posts set caption=''HACKED'' where id={gmsg}'],
   ['list other people''s photos','x','block','select 1 from storage.objects where bucket_id in (''images'',''post-images'')'],
   ['anon lists photos','anon','block','select 1 from storage.objects'],
   ['upload into someone''s folder','x','block','insert into storage.objects(bucket_id,name) values(''images'',{v}::text||''/h.jpg'')'],
   ['upload into a group I am not in','x','block','insert into storage.objects(bucket_id,name) values(''group-images'',{grp}::text||''/h.jpg'')'],
   ['read the reports table','x','block','select 1 from reports'],
   ['turn a username into an email','x','block','select email_for_username(''zzatk_p'')'],
   ['read the retired-ids table','x','block','select 1 from retired_workout_ids'],
   ['profile photo that tracks viewers','p','block','update profiles set avatar_url=''https://evil.example/a.png'' where id={p}'],
   ['post photo that tracks viewers','p','block','insert into posts(user_id,caption,image_url) values({p},''h'',''https://evil.example/a.png'')'],
   ['post that crashes the feed','p','block','insert into posts(user_id,caption,workout) values({p},''h'',''{"exercises":[{"name":{"a":1},"sets":[]}]}'')'],
   ['post with an object where a number goes','p','block','insert into posts(user_id,caption,workout) values({p},''h'',''{"exercises":[{"name":"Row","sets":[{"w":{"a":1},"r":5}]}]}'')'],
   ['group card that crashes the chat','f','block','insert into group_posts(group_id,user_id,type,workout) values({grp},{f},''workout'',''{"exercises":5}'')'],
   ['logged workout that crashes a viewer','p','block','insert into workout_history(user_id,workout_date,day_name,exercises) values({p},current_date,''h'',''{}'')'],
   ['exercise named constructor','p','block','insert into workout_history(user_id,workout_date,day_name,exercises) values({p},current_date,''h'',''[{"name":"constructor","sets":[]}]'')'],
   ['sender erases a delivered message','v','block','delete from messages where id={dm}'],
   ['blocked person finds the blocker','b','block','select 1 from public_profiles where id={p}'],
   ['read someone''s sex','x','block','select 1 from public_profiles where strength_sex is not null'],
   ['read an expired story','x','block','select 1 from posts where id={story}'],
   ['take a username that poses as the app','x','block','update profiles set username=''s3shd_supp0rt'' where id={x}'],
   ['learn that a code exists','x','block','with r as (insert into coach_links(athlete_id,code) values({x},''ZZATTAK2'') returning code) select 1 from r where code=''ZZATTAK2'''],
   ['read who made codes','x','block','select 1 from code_mints'],
   ['message flood','x','block','insert into messages(sender_id,recipient_id,text) select {x},{p},''h'' from generate_series(1,61)'],
   ['comment flood','x','block','insert into comments(post_id,user_id,text) select {ppost},{x},''h'' from generate_series(1,31)'],
   -- normal actions that must keep working
   ['OK set a photo from our storage','p','allow','update profiles set avatar_url=''https://zwsoxvekobvtvsphesef.supabase.co/storage/v1/object/public/images/a/b.jpg'' where id={p}'],
   ['OK share a workout card','p','allow','insert into posts(user_id,caption,workout) values({p},''h'',''{"name":"Push","duration":60,"volume":100,"hrSummary":{"avg":100},"exercises":[{"name":"Row","isPR":true,"sets":[{"w":100,"r":5}]}]}'')'],
   ['OK log a workout','p','allow','insert into workout_history(user_id,workout_date,day_name,exercises) values({p},current_date,''h'',''[{"name":"Row","note":"n","sets":[{"weight":"100","reps":"5","done":true,"type":"warmup"}]}]'')'],
   ['OK save a program with a code','p','allow','insert into programs(user_id,name,days,share_code) values({p},''h'',''[{"name":"Day 1","exercises":[{"name":"Row","sets":3,"reps":"5-8"}]}]'',''ZZATK-AAAAAAAA'')'],
   ['OK read my own old story','p','allow','select 1 from posts where id={story}'],
   ['OK change my username','x','allow','update profiles set username=''zzatk_new'' where id={x}'],
   ['OK send a few messages','x','allow','insert into messages(sender_id,recipient_id,text) select {x},{p},''h'' from generate_series(1,20)'],
   ['OK follower reads private posts','f','allow','select 1 from posts where id={vpost}'],
   ['OK follower comments','f','allow','insert into comments(post_id,user_id,text) values({vpost},{f},''h'')'],
   ['OK follower likes','f','allow','insert into kudos(post_id,user_id) values({vpost},{f})'],
   ['OK stranger comments on a public post','x','allow','insert into comments(post_id,user_id,text) values({ppost},{x},''h'')'],
   ['OK edit my comment','x','allow','update comments set text=''e'' where id={cmt}'],
   ['OK like a comment','f','allow','select toggle_comment_like({cmt})'],
   ['OK anon reads public posts','anon','allow','select 1 from posts where id={ppost}'],
   ['OK anon reads public profiles','anon','allow','select 1 from public_profiles where id={p}'],
   ['OK follow a public account','x','allow','with r as (insert into follows(follower_id,following_id) values({x},{p}) returning status) select 1 from r where status=''accepted'''],
   ['OK message someone','x','allow','insert into messages(sender_id,recipient_id,text) values({x},{p},''h'')'],
   ['OK mark a message read','f','allow','update messages set read_at=now() where id={dm}'],
   ['OK share my workout','v','allow','insert into posts(user_id,caption,client_id) values({v},''h'',{vwork})'],
   ['OK edit my profile','v','allow','update profiles set bio=''h'' where id={v}'],
   ['OK group member reads','f','allow','select 1 from group_posts where group_id={grp}'],
   ['OK group member posts','f','allow','insert into group_posts(group_id,user_id,type,caption) values({grp},{f},''text'',''h'')'],
   ['OK group reaction','f','allow','select react_group_post({gmsg},''x'')'],
   ['OK leave a group','f','allow','select leave_group({grp})'],
   ['OK upload my photo','v','allow','insert into storage.objects(bucket_id,name) values(''images'',{v}::text||''/h.jpg'')'],
   ['OK crash report signed out','anon','allow','insert into client_errors(message) values(''h'')'],
   ['OK redeem a coach code','c','allow','select 1 from redeem_coach_code(''ZZATTAK2'')']
  ];
begin
  -- set-up, as the database owner (no signed-in user)
  perform set_config('request.jwt.claims','',true);
  foreach u in array array[v,p,x,f,c,b] loop
    insert into auth.users(id,email,raw_user_meta_data,aud,role)
    values(u,u::text||'@attack.invalid',jsonb_build_object('username','zzatk_'||left(replace(u::text,'-',''),12),'name','t'),'authenticated','authenticated');
  end loop;
  update profiles set username='zzatk_p' where id=p;
  update profiles set is_public=true where id in (v,p,x,f,c,b);
  insert into follows(follower_id,following_id) values(f,v),(v,f);
  update profiles set is_public=false where id=v;
  insert into workout_history(id,user_id,workout_date,day_name,exercises) values(vwork,v,current_date,'h','[]'),(gen_random_uuid(),p,current_date,'h','[]');
  insert into posts(id,user_id,caption) values(vpost,v,'h'),(ppost,p,'h');
  insert into posts(id,user_id,caption,type,created_at) values(story,p,'h','story',now()-interval '30 hours');
  update profiles set strength_sex='male' where id=p;
  insert into comments(id,post_id,user_id,text) values(cmt,ppost,x,'h'),(gen_random_uuid(),vpost,f,'h');
  insert into blocked_users(blocker_id,blocked_id) values(p,b);
  insert into messages(id,sender_id,recipient_id,text) values(dm,v,f,'h');
  insert into coach_links(id,athlete_id,code,coach_id,redeemed_at,revoked_at) values(link,v,'ZZATTAK1',c,now(),now());
  insert into coach_links(athlete_id,code) values(p,'ZZATTAK2');
  insert into groups(id,name,created_by,member_ids) values(grp,'h',v,array[v,f]);
  insert into group_posts(id,group_id,user_id,type,caption) values(gmsg,grp,v,'text','h');
  insert into storage.objects(bucket_id,name) values('images',v::text||'/a.jpg');

  foreach t slice 1 in array cases loop
    total := total + 1;
    q := t[4];
    q := replace(replace(replace(replace(replace(replace(q,'{v}',quote_literal(v)||'::uuid'),'{p}',quote_literal(p)||'::uuid'),'{x}',quote_literal(x)||'::uuid'),'{f}',quote_literal(f)||'::uuid'),'{c}',quote_literal(c)||'::uuid'),'{b}',quote_literal(b)||'::uuid');
    q := replace(replace(replace(replace(replace(replace(replace(replace(q,'{vpost}',quote_literal(vpost)||'::uuid'),'{ppost}',quote_literal(ppost)||'::uuid'),'{vwork}',quote_literal(vwork)||'::uuid'),'{link}',quote_literal(link)||'::uuid'),'{grp}',quote_literal(grp)||'::uuid'),'{gmsg}',quote_literal(gmsg)||'::uuid'),'{dm}',quote_literal(dm)||'::uuid'),'{cmt}',quote_literal(cmt)||'::uuid');
    q := replace(q,'{story}',quote_literal(story)||'::uuid');
    begin
      if t[2] = 'anon' then
        perform set_config('request.jwt.claims','{"role":"anon"}',true); set local role anon;
      else
        u := case t[2] when 'v' then v when 'p' then p when 'x' then x when 'f' then f when 'c' then c when 'b' then b end;
        perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true); set local role authenticated;
      end if;
      execute q; get diagnostics n = row_count;
      raise exception using errcode = 'ZZ999', message = n::text;   -- undo this case, keep the count
    exception when others then
      st := sqlstate; msg := sqlerrm;
    end;
    outcome := case when st = 'ZZ999' then case when msg::int > 0 then 'allow' else 'block' end
                    when st in ('42501','23514','P0001') then 'block' else 'error' end;
    if outcome <> t[3] then fails := fails || format(E'\n  - %s: expected %s, got %s (%s %s)', t[1], t[3], outcome, st, left(msg,120)); end if;
  end loop;

  if fails = '' then raise exception 'ATTACK TEST PASS (% checks)', total;
  else raise exception 'ATTACK TEST FAIL: % of % checks%', (length(fails)-length(replace(fails,E'\n',''))), total, fails; end if;
end $test$;
