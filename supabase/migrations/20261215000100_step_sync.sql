-- スマホから日本時間の昨日の合計歩数だけを受け取る初期設定です。再実行しても連携を消しません。
begin;

-- 利用者ごとに有効な連携は1つです。照合用の値だけを保存し、元のキーは保存しません。
create table if not exists public.step_sync_links (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  token_hash bytea unique not null,
  expires_at timestamptz not null,
  last_day date,
  saved boolean
);
alter table public.step_sync_links enable row level security;
-- サイトや端末はこの表を直接読み書きできません。以下の手続きを通します。
revoke all on public.step_sync_links from public, anon, authenticated;

-- ログイン中の本人に限り、期限と最後に受け取った日の結果を表示します。
create or replace function public.step_sync_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('active', expires_at > now(), 'expires_at', expires_at,
                            'last_day', last_day, 'saved', saved)
  from public.step_sync_links where user_id = auth.uid();
$$;

-- 本人が同意してボタンを押したら、ユーザー番号と推測できない乱数を組み合わせます。
create or replace function public.create_step_sync() returns text
language plpgsql security definer set search_path = '' as $$
declare
  new_key text;
begin
  select user_number::text || '-' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
    into strict new_key from public.profiles where id = auth.uid();
  -- 再発行で古いキーは無効になります。照合用の値は一方向の変換で作ります。
  insert into public.step_sync_links(user_id, token_hash, expires_at)
    values (auth.uid(), sha256(convert_to(new_key, 'UTF8')), now() + interval '180 days')
    on conflict (user_id) do update set token_hash = excluded.token_hash,
      expires_at = excluded.expires_at, last_day = null, saved = null;
  return new_key;
end;
$$;

-- 解除しても過去の歩数は残します。
create or replace function public.revoke_step_sync() returns void
language sql security definer set search_path = '' as $$
  delete from public.step_sync_links where user_id = auth.uid();
$$;

-- ログアウト中もスマホから呼べる送信専用の窓口です。既存の歩数などの個人情報は返しません。
create or replace function public.receive_step_total(sync_key text, step_day date, step_count integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  added boolean;
begin
  -- 送信先の利用者を決めるのは、サーバーで照合した有効なキーだけです。
  select user_id into owner_id from public.step_sync_links
    where token_hash = sha256(convert_to(sync_key, 'UTF8')) and expires_at > now()
    for update;
  if owner_id is null then
    raise exception '連携キーを確認してください' using errcode = '42501';
  end if;
  if step_day is distinct from (now() at time zone 'Asia/Tokyo')::date - 1
    or step_count is null or step_count not between 0 and 1000000 then
    raise exception '昨日の合計歩数を確認してください' using errcode = '22023';
  end if;

  -- 同じ日の再送や手入力済みの記録は、0歩の場合も含めて上書きしません。
  insert into public.steps (user_id, day, step_count) values (owner_id, step_day, $3)
    on conflict (user_id, day) do nothing;
  added := found;
  -- 同じ日に再送があっても、最初に保存できたという表示は残します。
  update public.step_sync_links set last_day = step_day,
    saved = added or (last_day is not distinct from step_day and saved is true)
    where user_id = owner_id;
end;
$$;

-- 発行・状態確認・解除はログイン中の本人専用。端末はキーを使って送信することだけができます。
revoke all on function public.step_sync_status(), public.create_step_sync(), public.revoke_step_sync(),
  public.receive_step_total(text,date,integer) from public, anon, authenticated;
grant execute on function public.step_sync_status(), public.create_step_sync(), public.revoke_step_sync() to authenticated;
grant execute on function public.receive_step_total(text,date,integer) to anon;
notify pgrst, 'reload schema';
commit;
