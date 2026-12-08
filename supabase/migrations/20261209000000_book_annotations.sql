-- In-app reader: bookmarks and highlights, synced across a reader's devices.
--
-- Private to their owner (no sharing, so the minors rules don't come into it).
-- A quote shared from a highlight leaves the app as an image the reader makes
-- on purpose, not from this table.
--
-- RLS: own rows only, AND the user_books row must be the reader's own, so an
-- annotation can't be pinned to someone else's book id. Grants are explicit:
-- since 20260928000001 new tables get no client privileges by default.

create table if not exists public.book_annotations (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.users(id) on delete cascade,
  user_book_id  uuid not null references public.user_books(id) on delete cascade,
  kind          text not null check (kind in ('bookmark', 'highlight')),
  cfi           text not null check (char_length(cfi) <= 2000),
  text          text check (text is null or char_length(text) <= 2000),
  color         text not null default 'yellow' check (color in ('yellow', 'coral', 'green', 'lilac')),
  chapter       text check (chapter is null or char_length(chapter) <= 300),
  fraction      real check (fraction is null or (fraction >= 0 and fraction <= 1)),
  created_at    timestamptz not null default now()
);

create index if not exists book_annotations_user_book_idx on public.book_annotations (user_book_id);
create index if not exists book_annotations_user_idx on public.book_annotations (user_id);

alter table public.book_annotations enable row level security;

drop policy if exists own_book_annotations on public.book_annotations;
create policy own_book_annotations on public.book_annotations
  for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.user_books ub where ub.id = user_book_id and ub.user_id = auth.uid())
  );

revoke all on public.book_annotations from public, anon;
grant select, insert, delete on public.book_annotations to authenticated;
