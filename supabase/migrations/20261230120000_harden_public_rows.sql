-- Hardening for rows one user writes and other people's browsers read.
-- Idempotent. Safe with both the old and the new client.

-- 1. Colours and type names end up in other people's pages. The client now
--    validates them too; these stop a bad value being stored at all, which
--    also protects anyone still running an older copy of the page.
alter table public.activity_public drop constraint if exists activity_public_colour_is_hex;
alter table public.activity_public add constraint activity_public_colour_is_hex
  check (custom_color is null or custom_color ~ '^#[0-9a-fA-F]{6}$');

alter table public.story_public drop constraint if exists story_public_colours_are_hex;
alter table public.story_public add constraint story_public_colours_are_hex
  check (colors is null or array_to_string(colors, ',', '') ~ '^(#[0-9a-fA-F]{6}(,#[0-9a-fA-F]{6})*)?$');

alter table public.story_public drop constraint if exists story_public_types_are_plain;
alter table public.story_public add constraint story_public_types_are_plain
  check (type_counts is null or type_counts::text !~ '[<>]');

-- 2. These policies trusted a path the *writer* chose, so listing someone
--    else's file path in your own profile/photo/relic row granted read access
--    to it. A path only counts when it is in the writer's own folder.
drop policy if exists "read avatar files" on storage.objects;
create policy "read avatar files" on storage.objects for select
  using (bucket_id = 'photos' and exists (
    select 1 from public.profiles p
    where p.avatar_path = objects.name
      and p.id::text = (storage.foldername(objects.name))[1]));

drop policy if exists "public activity photo files" on storage.objects;
create policy "public activity photo files" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and exists (
    select 1 from public.activity_photos ph
    join public.activity_public p on p.user_id = ph.user_id and p.activity_id = ph.activity_id
    where ph.storage_path = objects.name
      and ph.user_id::text = (storage.foldername(objects.name))[1]));

drop policy if exists "public relic photo files" on storage.objects;
create policy "public relic photo files" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and exists (
    select 1 from public.story_public sp
    where objects.name = any (sp.photos)
      and sp.user_id::text = (storage.foldername(objects.name))[1]));
