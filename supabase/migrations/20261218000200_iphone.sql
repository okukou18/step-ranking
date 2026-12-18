-- iPhoneで当日分の途中経過を送れるようにします。既存の連携キーと昨日用の共有リンクは維持します。
begin;
alter table public.settings add column if not exists today_shortcut_url text
  check (today_shortcut_url is null or today_shortcut_url ~ '^https://www[.]icloud[.]com/shortcuts/[a-zA-Z0-9]{32}$');
-- settingsの更新は既存の行レベルセキュリティで管理者に限定されています。
grant update (today_shortcut_url) on public.settings to authenticated;
alter table public.steps add column if not exists iphone_partial boolean not null default false;
alter table public.step_sync_links add column if not exists last_at timestamptz;

-- 既存のショートカットも同じ送信先を使えるよう、引数は変えません。
create or replace function public.receive_step_total(sync_key text, step_day date, step_count integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  today_jst date := (now() at time zone 'Asia/Tokyo')::date;
  accepted boolean;
begin
  select user_id into owner_id from public.step_sync_links
    where token_hash = sha256(convert_to(sync_key, 'UTF8')) and expires_at > now()
    for update;
  if owner_id is null then
    raise exception '連携キーを確認してください' using errcode = '42501';
  end if;
  if step_day is null or step_day not in (today_jst, today_jst - 1)
    or $3 is null or $3 not between 0 and 1000000 or (step_day = today_jst and $3 = 0) then
    raise exception '日本時間の今日または昨日の歩数を確認してください' using errcode = '22023';
  end if;

  -- 今日から記録した日だけ、翌日まで大きい方の日計を採用。既存の確定値や他の送信元は上書きしません。
  insert into public.steps(user_id, day, step_count, iphone_partial)
    values (owner_id, step_day, $3, step_day = today_jst)
    on conflict (user_id, day) do update set step_count = excluded.step_count
      where steps.iphone_partial and steps.step_count < excluded.step_count;
  accepted := found;
  update public.step_sync_links set last_at = clock_timestamp(),
    saved = accepted or (last_day is not distinct from step_day and saved is true),
    last_day = step_day where user_id = owner_id;
end;
$$;

-- 確認画面にはログインした本人の最終受信日時と保存済みの値だけを返します。
create or replace function public.step_sync_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('active', l.expires_at > now(), 'expires_at', l.expires_at,
    'last_day', l.last_day, 'saved', l.saved, 'step_count', s.step_count,
    'last_at', case when l.last_day is not null then l.last_at end)
  from public.step_sync_links l left join public.steps s on s.user_id = l.user_id and s.day = l.last_day
  where l.user_id = auth.uid();
$$;
revoke all on function public.step_sync_status(), public.receive_step_total(text,date,integer)
  from public, anon, authenticated;
grant execute on function public.step_sync_status() to authenticated;
grant execute on function public.receive_step_total(text,date,integer) to anon;
notify pgrst, 'reload schema';
commit;
