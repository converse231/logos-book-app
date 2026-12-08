-- In-app EPUB reader: where the reader is in a book, synced across devices.
--
-- The EPUB file itself never leaves the phone (owner decision 2026-12-08), so a
-- second device opens its own copy of the file at this position.
--   ebook_cfi          foliate/EPUB CFI of the last position (opaque to us)
--   ebook_fraction     0–1 through the book, for showing progress without the file
--   ebook_position_at  when it was saved, so the newer of local vs server wins
--
-- Additive. No new grant needed: authenticated already holds table-level UPDATE
-- on user_books (one of the nine client-written tables kept by
-- 20260826000002), which covers new columns. The checks keep it bounded.

alter table public.user_books
  add column if not exists ebook_cfi text,
  add column if not exists ebook_fraction real,
  add column if not exists ebook_position_at timestamptz;

do $$ begin
  alter table public.user_books
    add constraint user_books_ebook_cfi_len check (ebook_cfi is null or char_length(ebook_cfi) <= 2000);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.user_books
    add constraint user_books_ebook_fraction_range check (ebook_fraction is null or (ebook_fraction >= 0 and ebook_fraction <= 1));
exception when duplicate_object then null; end $$;
