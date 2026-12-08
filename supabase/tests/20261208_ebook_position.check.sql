-- Check for 20261208000000_ebook_position.sql. Runs in a transaction and rolls back.
--   node dbrun.mjs --file supabase/tests/20261208_ebook_position.check.sql
begin;

-- 1. Columns exist with the right types.
do $$ begin
  if (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'user_books'
        and column_name in ('ebook_cfi', 'ebook_fraction', 'ebook_position_at')) <> 3
  then raise exception 'FAIL: ebook position columns missing'; end if;
end $$;

-- 2. A signed-in reader can write them (table-level UPDATE covers new columns).
do $$ begin
  if not has_column_privilege('authenticated', 'public.user_books', 'ebook_cfi', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.user_books', 'ebook_fraction', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.user_books', 'ebook_position_at', 'UPDATE')
  then raise exception 'FAIL: authenticated cannot update the position columns'; end if;
  if has_column_privilege('anon', 'public.user_books', 'ebook_cfi', 'UPDATE')
  then raise exception 'FAIL: anon can update ebook_cfi'; end if;
end $$;

-- 3. The checks bite.
do $$
declare v_id uuid := (select id from public.user_books limit 1);
begin
  if v_id is null then raise notice 'skip: no user_books rows'; return; end if;
  update public.user_books set ebook_cfi = 'epubcfi(/6/4!/4/2)', ebook_fraction = 0.42, ebook_position_at = now() where id = v_id;
  begin
    update public.user_books set ebook_fraction = 1.5 where id = v_id;
    raise exception 'FAIL: fraction 1.5 accepted';
  exception when check_violation then null; end;
  begin
    update public.user_books set ebook_cfi = repeat('x', 2001) where id = v_id;
    raise exception 'FAIL: 2001-char cfi accepted';
  exception when check_violation then null; end;
end $$;

select 'ebook_position: all checks passed' as result;
rollback;
