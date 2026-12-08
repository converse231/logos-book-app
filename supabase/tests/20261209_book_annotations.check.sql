-- Check for 20261209000000_book_annotations.sql. Runs in a transaction and rolls back.
--   node dbrun.mjs --file supabase/tests/20261209_book_annotations.check.sql
begin;

-- 1. Privileges: authenticated can read/add/delete (not update); anon nothing.
do $$ begin
  if not has_table_privilege('authenticated', 'public.book_annotations', 'SELECT')
     or not has_table_privilege('authenticated', 'public.book_annotations', 'INSERT')
     or not has_table_privilege('authenticated', 'public.book_annotations', 'DELETE')
  then raise exception 'FAIL: authenticated is missing a privilege'; end if;
  if has_table_privilege('authenticated', 'public.book_annotations', 'UPDATE')
  then raise exception 'FAIL: authenticated can UPDATE (not needed)'; end if;
  if has_table_privilege('anon', 'public.book_annotations', 'SELECT')
     or has_table_privilege('anon', 'public.book_annotations', 'INSERT')
  then raise exception 'FAIL: anon has access'; end if;
end $$;

-- 2. RLS as a real reader: own book works; someone else's book and someone
--    else's rows are refused / invisible.
do $$
declare
  v_mine   public.user_books%rowtype;
  v_theirs public.user_books%rowtype;
  v_n int;
begin
  select * into v_mine from public.user_books limit 1;
  select * into v_theirs from public.user_books where user_id <> v_mine.user_id limit 1;
  if v_mine.id is null or v_theirs.id is null then raise notice 'skip RLS: need two readers with books'; return; end if;

  -- the other reader's highlight, inserted as owner (bypasses RLS)
  insert into public.book_annotations (user_id, user_book_id, kind, cfi, text)
    values (v_theirs.user_id, v_theirs.id, 'highlight', 'epubcfi(/6/2!/4/2)', 'not yours');

  perform set_config('request.jwt.claims', json_build_object('sub', v_mine.user_id, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into public.book_annotations (user_id, user_book_id, kind, cfi, text, chapter, fraction)
    values (v_mine.user_id, v_mine.id, 'highlight', 'epubcfi(/6/4!/4/2,/1:0,/1:20)', 'a line worth keeping', 'One', 0.1);
  insert into public.book_annotations (user_id, user_book_id, kind, cfi)
    values (v_mine.user_id, v_mine.id, 'bookmark', 'epubcfi(/6/4!/4/2/1:0)');

  select count(*) into v_n from public.book_annotations;
  if v_n <> 2 then raise exception 'FAIL: reader sees % rows, expected 2 (own only)', v_n; end if;

  begin
    insert into public.book_annotations (user_id, user_book_id, kind, cfi)
      values (v_mine.user_id, v_theirs.id, 'bookmark', 'epubcfi(/6/2!/4/2)');
    raise exception 'FAIL: annotation pinned to another reader''s book';
  exception when insufficient_privilege then null; end;

  begin
    insert into public.book_annotations (user_id, user_book_id, kind, cfi)
      values (v_mine.user_id, v_mine.id, 'note', 'epubcfi(/6/2!/4/2)');
    raise exception 'FAIL: unknown kind accepted';
  exception when check_violation then null; end;

  delete from public.book_annotations where kind = 'bookmark';
  select count(*) into v_n from public.book_annotations;
  if v_n <> 1 then raise exception 'FAIL: delete did not remove own bookmark'; end if;

  reset role;
end $$;

select 'book_annotations: all checks passed' as result;
rollback;
