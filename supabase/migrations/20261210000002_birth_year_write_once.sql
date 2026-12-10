-- complete_onboarding(): birth_year is write-once (found by the 2026-12-10
-- release audit). An onboarded 15-year-old could call the RPC again with
-- p_birth_year = 1990; the ON CONFLICT update overwrote birth_year, the age
-- trigger cleared is_minor, and public reviews unlocked. Column grants do not
-- stop it because the function is SECURITY DEFINER. Only that one line changes;
-- the rest is the live definition, read back with pg_get_functiondef.

CREATE OR REPLACE FUNCTION public.complete_onboarding(p_birth_year smallint, p_display_name text, p_genres text[], p_goal_books integer, p_theme theme_pref DEFAULT 'system'::theme_pref, p_avatar_url text DEFAULT NULL::text, p_tz_offset_min integer DEFAULT 0, p_tz_name text DEFAULT 'UTC'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_age integer;
  v_row public.users%rowtype;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;

  -- ── Validate before anything is written ───────────────────────────────────
  if p_birth_year is null then
    raise exception 'AGE_REQUIRED';
  end if;
  v_age := extract(year from now())::int - p_birth_year;
  if v_age < 13 then
    raise exception 'AGE_INELIGIBLE';
  end if;
  if p_display_name is null or btrim(p_display_name) = '' then
    raise exception 'NAME_REQUIRED';
  end if;
  if p_goal_books is null or p_goal_books < 1 then
    raise exception 'GOAL_REQUIRED';
  end if;

  -- ── Identity + prefs + the completion stamp, together or not at all ───────
  -- On first insert trg_set_age_flags fills is_minor/is_under_13 from
  -- birth_year, and trg_provision_user seeds streaks + notification_settings.
  insert into public.users as u (
    id, birth_year, display_name, avatar_url, genre_prefs, theme,
    timezone_offset_minutes, timezone_name, onboarding_completed_at
  ) values (
    v_uid, p_birth_year, btrim(p_display_name), p_avatar_url,
    coalesce(p_genres, '{}'), p_theme, p_tz_offset_min, p_tz_name, now()
  )
  on conflict (id) do update set
    -- Set once. Re-calling this with another year used to clear is_minor
    -- (trg_set_age_flags recomputes it) and unlock public reviews for a minor.
    birth_year              = coalesce(u.birth_year, excluded.birth_year),
    display_name            = excluded.display_name,
    -- A resumed funnel may not re-upload the photo; don't wipe one already set.
    avatar_url              = coalesce(excluded.avatar_url, u.avatar_url),
    genre_prefs             = excluded.genre_prefs,
    theme                   = excluded.theme,
    timezone_offset_minutes = excluded.timezone_offset_minutes,
    timezone_name           = excluded.timezone_name,
    -- Re-running must not move the original completion date.
    onboarding_completed_at = coalesce(u.onboarding_completed_at, excluded.onboarding_completed_at),
    updated_at              = now()
  returning * into v_row;

  insert into public.reading_goals (user_id, year, goal_books)
  values (v_uid, extract(year from now())::smallint, p_goal_books)
  on conflict (user_id, year) do update
    set goal_books = excluded.goal_books, updated_at = now();

  return to_jsonb(v_row);
end; $function$;
