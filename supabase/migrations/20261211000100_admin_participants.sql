begin;

-- 管理者が1人分の月別記録を開く処理
create or replace function public.get_step_participant(target_user_number integer, selected_month date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  participant record;
  earliest_day date;
  latest_day date;
  first_day date;
  records jsonb;
begin
  if not public.is_step_admin() then  -- 管理者以外はここで終了
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select p.id, p.display_name, t.name as team_name,
    -- 対象者が管理者なら削除不可
    not exists (select 1 from public.admins a where a.user_id = p.id) as can_delete
  into participant
  from public.profiles p
  left join public.teams t on t.id = p.team_id
  where p.user_number = target_user_number;  -- 画面の番号で本人を特定

  if not found then  -- 該当者がいなければ空の結果を返す
    return null;
  end if;

  select min(s.day), max(s.day) into earliest_day, latest_day  -- 最初と最後の記録日
  from public.steps s where s.user_id = participant.id;

  -- 指定月、最新の記録月、今月の順で表示月を決める
  first_day := date_trunc('month', coalesce(selected_month, latest_day, (now() at time zone 'Asia/Tokyo')::date)::timestamp)::date;
  select coalesce(jsonb_agg(jsonb_build_object('day', s.day, 'step_count', s.step_count) order by s.day desc), '[]'::jsonb)
  into records
  from public.steps s
  -- 月初から翌月の直前まで
  where s.user_id = participant.id and s.day >= first_day and s.day < first_day + interval '1 month';

  return jsonb_build_object(  -- 参加者情報と月の記録をまとめて返す
    'user_number', target_user_number,
    'display_name', participant.display_name,
    'team_name', participant.team_name,
    'can_delete', participant.can_delete,
    'month', first_day,
    'earliest_month', date_trunc('month', earliest_day::timestamp)::date,  -- 前月に戻れる範囲
    'records', records
  );
end;
$$;

-- 管理者が参加者を削除する処理
create or replace function public.delete_step_participant(target_user_number integer)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  target_id uuid;
begin
  if not public.is_step_admin() then  -- 実行者の権限を再確認
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select u.id into target_id
  from auth.users u
  join public.profiles p on p.id = u.id
  where p.user_number = target_user_number
  for update of u;  -- 処理中は同じ人の変更を待たせる

  if not found then
    return false;  -- 削除済み
  end if;

  if exists (select 1 from public.admins a where a.user_id = target_id) then  -- 管理者の削除を禁止
    raise exception 'Administrator accounts are protected' using errcode = '42501';
  end if;

  delete from auth.users where id = target_id;  -- 歩数と訪問記録も連動して削除
  return found;
end;
$$;

revoke all on function public.get_step_participant(integer, date), public.delete_step_participant(integer)
  from public, anon, authenticated;
-- ログイン済みの人だけ呼び出せる
grant execute on function public.get_step_participant(integer, date), public.delete_step_participant(integer)
  to authenticated;

notify pgrst, 'reload schema';  -- Supabaseに設定の更新を知らせる

commit;
