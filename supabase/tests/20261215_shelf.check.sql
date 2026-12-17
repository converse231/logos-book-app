-- Rolled back. Run: node dbrun.mjs --file supabase/tests/20261215_shelf.check.sql
-- A reader can write their own shelf and nothing else; the size cap holds.
begin;

do $$
declare
  me uuid := (select id from public.users order by created_at limit 1);
  other uuid := (select id from public.users where id <> me order by created_at limit 1);
  n int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;

  update public.users set shelf = '{"v":1,"finish":"oak"}' where id = me;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL own shelf not written'; end if;
  raise notice 'ok own shelf written';

  update public.users set shelf = '{"v":1}' where id = other;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL wrote another reader''s shelf'; end if;
  raise notice 'ok other shelf untouched (RLS)';

  begin
    update public.users set shelf = jsonb_build_object('x', repeat('a', 300000)) where id = me;
    raise exception 'FAIL oversized shelf accepted';
  exception when check_violation then raise notice 'ok size cap';
  end;

  begin
    update public.users set shelf = '[1,2]' where id = me;
    raise exception 'FAIL array shelf accepted';
  exception when check_violation then raise notice 'ok object only';
  end;

  begin
    update public.users set fireflies = 99999 where id = me;
    raise exception 'FAIL fireflies writable';
  exception when insufficient_privilege then raise notice 'ok fireflies still locked';
  end;
end $$;

rollback;
