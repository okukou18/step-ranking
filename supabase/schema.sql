begin;  -- 新規プロジェクト用の初期設定。最後まで成功したらまとめて確定する

create table public.teams (  -- チーム名とチーム番号の一覧
  id bigint generated always as identity primary key,  -- チーム作成時に番号を自動で付ける
  -- 名前は1〜50文字。重複と前後の余分な空白を防ぐ
  name text not null unique check (name = btrim(name) and char_length(name) between 1 and 50)
);

create table public.profiles (  -- 参加者の表示名と現在の所属
  -- ログイン用のアカウントを消すとプロフィールも消える
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 50),  -- 画面に表示する名前
  team_id bigint references public.teams(id) on delete set null  -- チームが消えた場合は未所属にする
);

create index profiles_team_id_idx on public.profiles(team_id);  -- 同じチームの人を探しやすくする

create table public.admins (  -- 管理者として登録した人の内部IDを保存
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table public.settings (  -- 全員で共通の設定
  id boolean primary key default true check (id),  -- trueの1行だけを許可し、設定が複数できるのを防ぐ
  daily_goal integer not null check (daily_goal between 1 and 1000000)  -- 目標は1〜100万歩の整数
);
insert into public.settings (daily_goal) values (10000);  -- 初期値は1万歩。運用中は管理画面から変更

create table public.steps (  -- 毎日の歩数を保存する表
  -- 本人のプロフィールと一緒に歩数も削除される
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,  -- 歩いた日付
  step_count integer not null check (step_count between 0 and 1000000),  -- 0歩も有効な記録。上限は100万歩
  primary key (user_id, day)  -- 同じ人の同じ日は1件だけ。修正時はその行を更新
);
create index steps_day_idx on public.steps(day);  -- 日付を指定した検索を速くする

-- 新しくアカウントが作られたら、同じ内部IDで参加者一覧にも登録します。
create function public.create_step_profile() returns trigger
language plpgsql security definer set search_path = ''  -- この処理の所有者の権限でプロフィールを作成
as $$
begin
  insert into public.profiles (id, display_name)
  -- 登録時の表示名は前後の空白を除いて先頭50文字まで使い、空欄なら「参加者」とします。
  values (new.id, coalesce(nullif(left(btrim(new.raw_user_meta_data ->> 'display_name'), 50), ''), '参加者'));
  return new;
end;
$$;

create trigger create_step_profile_after_signup  -- 新規登録が完了すると、上で定義した処理を自動で呼ぶ
after insert on auth.users for each row execute function public.create_step_profile();

insert into public.profiles (id, display_name)  -- すでに登録されている人のプロフィールも作成
select id, coalesce(nullif(left(btrim(raw_user_meta_data ->> 'display_name'), 50), ''), '参加者')
from auth.users on conflict (id) do nothing;  -- 作成済みの人はそのまま残す

create function public.is_step_admin() returns boolean  -- ログイン中の本人が管理者か確認する処理
language sql stable security definer set search_path = ''
as $$
  -- auth.uid()はログイン中の人の内部ID
  select exists(select 1 from public.admins where user_id = (select auth.uid()));
$$;

-- チーム順位の計算。指定された日の歩数を、参加者の現在の所属ごとに合計します。
create function public.team_ranking(selected_day date)
returns table (team_id bigint, team_name text, total_steps bigint, recorded_members bigint, team_rank bigint)
language sql stable security definer set search_path = ''
as $$
  with totals as (  -- 順位を付ける前に、チームごとの合計と記録人数を出す
    -- 未入力の人は人数に含めません。0歩を保存した人は1人に数えます。
    select t.id, t.name, coalesce(sum(s.step_count), 0) as total, count(s.user_id) as recorded
    from public.teams t  -- 記録がないチームも順位表に残す
    left join public.profiles p on p.team_id = t.id  -- 現在のチームに所属する全員を探す
    left join public.steps s on s.user_id = p.id and s.day = selected_day  -- 選択した日の歩数だけを対応させる
    where (select auth.uid()) is not null  -- ログインしている人にだけ結果を返す
    group by t.id, t.name
  )
  -- 合計の多い順。同点なら1位、1位、3位のように並ぶ
  select id, name, total, recorded, rank() over (order by total desc)
  from totals
  order by total desc, name, id;  -- 同点のチームは名前、番号の順で表示
$$;

-- 誰がどの行を読んだり保存したりできるかを、Supabase側でも確認します。この仕組みをRLSと呼びます。
alter table public.teams enable row level security;
alter table public.profiles enable row level security;
alter table public.admins enable row level security;
alter table public.settings enable row level security;
alter table public.steps enable row level security;

-- まず各表への権限を外し、ログイン済みの人に必要な操作だけを許可します。対象の行は下の条件で制限します。
revoke all on public.teams, public.profiles, public.admins, public.settings, public.steps from public, anon, authenticated;
grant select, insert on public.teams to authenticated;  -- チーム名の参照と新規追加
grant usage on sequence public.teams_id_seq to authenticated;  -- チーム番号の自動採番
grant select on public.profiles, public.settings to authenticated;  -- プロフィールと共通設定の参照
grant update (team_id) on public.profiles to authenticated;  -- 変更対象は所属チームの列だけ
grant update (daily_goal) on public.settings to authenticated;  -- 設定のうち変更できるのは共通目標だけ
grant select, insert, update on public.steps to authenticated;  -- 歩数の参照、入力、修正
-- ブラウザから呼べる処理を、管理者かどうかの確認とチーム順位の取得に絞ります。
revoke all on function public.create_step_profile(), public.is_step_admin(), public.team_ranking(date) from public, anon, authenticated;
grant execute on function public.is_step_admin(), public.team_ranking(date) to authenticated;

-- ログイン済みならチーム一覧を読める
create policy teams_read on public.teams for select to authenticated using (true);
-- チームの追加は管理者だけ
create policy teams_admin_insert on public.teams for insert to authenticated with check ((select public.is_step_admin()));
-- 普通の利用者は自分の情報だけ、管理者は参加者全員を参照
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_step_admin()));
-- 所属を変更できるのは管理者だけ
create policy profiles_admin_update on public.profiles for update to authenticated
  using ((select public.is_step_admin())) with check ((select public.is_step_admin()));
-- 一日目標は全員がログイン後に確認できる
create policy settings_read on public.settings for select to authenticated using (true);
-- 一日目標を変更できるのは管理者だけ
create policy settings_admin_update on public.settings for update to authenticated
  using ((select public.is_step_admin())) with check ((select public.is_step_admin()));
-- 歩数の表から直接読めるのは自分の記録だけ
create policy steps_read on public.steps for select to authenticated using (user_id = (select auth.uid()));
-- 新規入力は本人の分だけ。日本時間で明日以降は禁止
create policy steps_insert on public.steps for insert to authenticated
  with check (user_id = (select auth.uid()) and day <= (now() at time zone 'Asia/Tokyo')::date);
-- 修正前も修正後も本人の記録であることを確認
create policy steps_update on public.steps for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and day <= (now() at time zone 'Asia/Tokyo')::date);

commit;  -- 一連の設定を確定
