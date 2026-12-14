begin;

create table if not exists public.step_visits (  -- サイトを開いた日の記録
  user_id uuid not null references public.profiles(id) on delete cascade,  -- アカウント削除時に消える
  day date not null,
  primary key (user_id, day)  -- 1人につき1日1件
);
alter table public.step_visits enable row level security;
revoke all on public.step_visits from public, anon, authenticated;  -- 表を直接読み書きさせない

-- 本人と日付をサーバーが決定。時刻と端末は保存しない
create or replace function public.record_step_visit()
returns void
language sql security definer set search_path = ''
as $$
  insert into public.step_visits (user_id, day)
  values (auth.uid(), (now() at time zone 'Asia/Tokyo')::date)  -- ログインした人と日本時間の今日
  on conflict do nothing;  -- 同日の再訪問なら追加しない
$$;

create or replace function public.get_step_visits(selected_day date)  -- 訪問一覧の取得
returns table (user_number integer, visited boolean, last_visit date)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_step_admin() then  -- 管理者だけに許可
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  return query
    select p.user_number, bool_or(v.day = selected_day), max(v.day)  -- 番号、指定日の訪問の有無、最終訪問日
    from public.step_visits v
    join public.profiles p on p.id = v.user_id
    group by p.user_number;
end;
$$;

-- Excel用の歩数。0歩も含み、未入力の日は除く
create or replace function public.get_step_export(
  start_day date, end_day date, after_user integer, after_day date
)
returns table (user_number integer, team_name text, day date, step_count integer, daily_goal integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_step_admin() then  -- 管理者だけに許可
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  return query
    select p.user_number, t.name, s.day, s.step_count, g.daily_goal  -- 表示名は出力しない
    from public.profiles p
    join public.steps s on s.user_id = p.id
    left join public.teams t on t.id = p.team_id  -- 現在の所属
    cross join public.settings g  -- 現在の共通目標
    where (start_day is null or s.day >= start_day) and s.day <= end_day  -- 開始日と終了日を含む
      and (after_user is null or (p.user_number, s.day) > (after_user, after_day))  -- 前回の最終行の続きから
    order by p.user_number, s.day
    limit 500;  -- 一度に最大500件
end;
$$;

revoke all on function public.record_step_visit(), public.get_step_visits(date),
  public.get_step_export(date, date, integer, date) from public, anon, authenticated;
-- ログインした人に呼び出しを許可
grant execute on function public.record_step_visit(), public.get_step_visits(date),
  public.get_step_export(date, date, integer, date) to authenticated;

notify pgrst, 'reload schema';  -- Supabaseに更新を知らせる
commit;
