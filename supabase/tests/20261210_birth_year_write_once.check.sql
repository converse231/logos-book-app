-- Rolled back. A minor who already finished onboarding cannot re-call
-- complete_onboarding() with an adult birth year to clear is_minor.
begin;
create temp table _out(line text) on commit drop;
grant insert, select on _out to authenticated;

-- a throwaway auth user; the users row comes from complete_onboarding itself
insert into auth.users (id, instance_id, aud, role, email)
values ('00000000-0000-4000-8000-0000000b1717', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'by-check@example.invalid');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000b1717","role":"authenticated"}';

do $$
declare v_year smallint := (extract(year from now())::int - 15)::smallint; r public.users%rowtype;
begin
  perform public.complete_onboarding(v_year, 'Teen', array['fantasy'], 12);
  select * into r from public.users where id = auth.uid();
  insert into _out values (case when r.is_minor then 'ok' else 'FAIL' end || ' first run sets is_minor');

  perform public.complete_onboarding(1990::smallint, 'Teen', array['fantasy'], 12);
  select * into r from public.users where id = auth.uid();
  insert into _out values (case when r.birth_year = v_year then 'ok' else 'FAIL' end || ' re-run keeps birth_year ' || r.birth_year);
  insert into _out values (case when r.is_minor then 'ok' else 'FAIL' end || ' re-run keeps is_minor');
end $$;

reset role;
select string_agg(line, E'\n') as out from _out;
rollback;
