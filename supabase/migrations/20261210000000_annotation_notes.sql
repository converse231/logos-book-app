-- In-app reader: a private note on a highlight.
--
-- Additive. The existing FOR ALL policy (own rows, own book) already governs
-- UPDATE; the grant is on the NOTE COLUMN only, so a client can write a note
-- but cannot move a highlight, change its text, or re-point it at another book.
-- Since 20260928000001 nothing gets client privileges by default.

alter table public.book_annotations
  add column if not exists note text check (note is null or char_length(note) <= 2000);

grant update (note) on public.book_annotations to authenticated;
