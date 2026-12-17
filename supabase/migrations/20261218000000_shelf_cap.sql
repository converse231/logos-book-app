-- Raise the shelf doc cap from 64 KB to 256 KB.
--
-- A shelf costs ~125 bytes per book (order entry + colour/accent), and the
-- CHECK sees the uncompressed value, so 64 KB ran out at ~500 books: every
-- sync after that failed and other phones stopped getting the layout. The
-- client now also drops books that left the library before saving.
--
-- Additive and idempotent. Check: supabase/tests/20261215_shelf.check.sql

alter table public.users
  drop constraint if exists users_shelf_size;
alter table public.users
  add constraint users_shelf_size
  check (shelf is null or (jsonb_typeof(shelf) = 'object' and pg_column_size(shelf) <= 262144));
