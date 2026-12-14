begin;  -- 参加者にログイン用の数字のユーザーIDを付ける設定

-- 既存の歩数と結び付いた内部IDは残し、画面に表示する短い番号を追加します。
alter table public.profiles
  -- 重複しない番号を自動で割り当てる
  add column if not exists user_number integer generated always as identity unique;

-- 参加者が番号の発行順を操作できないようにする
revoke all on sequence public.profiles_user_number_seq from public, anon, authenticated;
-- Supabase側の登録・ログイン処理で2種類のIDを照合
grant select (id, user_number) on public.profiles to service_role;

commit;  -- 変更を確定
