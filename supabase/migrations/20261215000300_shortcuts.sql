-- 既存の歩数を残し、本人の画面から歩数表へ直接書き込む権限を外します。
-- 連携専用の関数は、送信者や日付を確認した後に引き続き保存できます。
begin;
revoke insert, update, delete on public.steps from public, anon, authenticated;

-- 参加者に配る原本のリンクだけを共有します。個人の連携キーを含むURLは登録できません。
alter table public.settings add column if not exists shortcut_url text
  check (shortcut_url is null or shortcut_url ~ '^https://www[.]icloud[.]com/shortcuts/[a-zA-Z0-9]{32}$');

-- 共通の目標歩数と同じく、既存の行レベルセキュリティで管理者だけが更新できます。
grant update (shortcut_url) on public.settings to authenticated;
notify pgrst, 'reload schema';
commit;
