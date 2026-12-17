-- The bookshelf (app/shelf.tsx): one layout document per reader.
--
-- Plank, wall, order, decor and per-book size/pose, as jsonb the client owns
-- (lib/shelf/shelf.ts ShelfDoc; cleanShelf() validates it on read). Spine PHOTOS
-- are not here: they stay on the phone, like EPUB files.
--
-- public.users has column-level UPDATE grants since 20260826000001, so the new
-- column is writable only because of the grant below. Nothing server-owned
-- (fireflies, level, is_minor …) becomes writable.
--
-- Additive and idempotent. Check: supabase/tests/20261215_shelf.check.sql

alter table public.users
  add column if not exists shelf jsonb;

alter table public.users
  drop constraint if exists users_shelf_size;
alter table public.users
  add constraint users_shelf_size
  check (shelf is null or (jsonb_typeof(shelf) = 'object' and pg_column_size(shelf) <= 65536));

grant update (shelf) on public.users to authenticated;
