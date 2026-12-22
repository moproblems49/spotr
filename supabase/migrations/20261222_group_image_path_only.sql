-- LIVE since Dec 22 2026.
-- A group photo path is requested with the VIEWER's own token, so a crafted "../" path could make
-- everyone who opened the chat call another endpoint.
alter table public.group_posts drop constraint if exists group_posts_image_path;
alter table public.group_posts add constraint group_posts_image_path check (
  image_url is null
  or image_url ~ ('^' || group_id::text || '/[A-Za-z0-9_-]+\.[A-Za-z0-9]{1,8}$')
  or image_url ~ '^https://zwsoxvekobvtvsphesef\.supabase\.co/storage/v1/object/public/(images|post-images)/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+\.[A-Za-z0-9]{1,8}$'
);

