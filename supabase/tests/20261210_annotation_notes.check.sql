-- Check for 20261210000000_annotation_notes.sql. Runs in a transaction and rolls back.
--   node dbrun.mjs --file supabase/tests/20261210_annotation_notes.check.sql
begin;

-- 1. Privileges: the note column is writable, nothing else is.
do $$ begin
  if not has_column_privilege('authenticated', 'public.book_annotations', 'note', 'UPDATE')
  then raise exception 'FAIL: authenticated cannot update note'; end if;
  if has_column_privilege('authenticated', 'public.book_annotations', 'cfi', 'UPDATE')
     or has_column_privilege('authenticated', 'public.book_annotations', 'text', 'UPDATE')
     or has_column_privilege('authenticated', 'public.book_annotations', 'user_book_id', 'UPDATE')
     or has_column_privilege('authenticated', 'public.book_annotations', 'user_id', 'UPDATE')
  then raise exception 'FAIL: a column other than note is updatable'; end if;
  if has_column_privilege('anon', 'public.book_annotations', 'note', 'UPDATE')
  then raise exception 'FAIL: anon can update note'; end if;
end $$;

-- 2. As a real reader: own note saves; another reader's row is untouched; the
--    length cap holds.
do $$
declare
  v_mine   public.user_books%rowtype;
  v_theirs public.user_books%rowtype;
  v_id uuid; v_other uuid; v_note text; v_n int;
begin
  select * into v_mine from public.user_books limit 1;
  select * into v_theirs from public.user_books where user_id <> v_mine.user_id limit 1;
  if v_mine.id is null or v_theirs.id is null then raise notice 'skip RLS: need two readers with books'; return; end if;

  insert into public.book_annotations (user_id, user_book_id, kind, cfi, text)
    values (v_theirs.user_id, v_theirs.id, 'highlight', 'epubcfi(/6/2!/4/2)', 'not yours') returning id into v_other;

  perform set_config('request.jwt.claims', json_build_object('sub', v_mine.user_id, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into public.book_annotations (user_id, user_book_id, kind, cfi, text)
    values (v_mine.user_id, v_mine.id, 'highlight', 'epubcfi(/6/4!/4/2,/1:0,/1:20)', 'a line') returning id into v_id;

  update public.book_annotations set note = 'Reminds me of chapter two.' where id = v_id;
  select note into v_note from public.book_annotations where id = v_id;
  if v_note is distinct from 'Reminds me of chapter two.' then raise exception 'FAIL: own note not saved'; end if;

  update public.book_annotations set note = 'hijack' where id = v_other;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FAIL: updated another reader''s highlight'; end if;

  begin
    update public.book_annotations set cfi = 'epubcfi(/6/8)' where id = v_id;
    raise exception 'FAIL: cfi was updatable';
  exception when insufficient_privilege then null; end;

  begin
    update public.book_annotations set note = repeat('x', 2001) where id = v_id;
    raise exception 'FAIL: 2001-char note accepted';
  exception when check_violation then null; end;

  reset role;
  select note into v_note from public.book_annotations where id = v_other;
  if v_note is not null then raise exception 'FAIL: other reader''s note changed'; end if;
end $$;

select 'annotation_notes: all checks passed' as result;
rollback;
