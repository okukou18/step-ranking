-- Google Health 用です。端末から直接送る連携とは独立して設定できます。
begin;

-- Googleに再接続する鍵はサーバーが暗号化してから保存。本人やサイト管理者にも返しません。
create table if not exists public.google_health_links (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  link_id uuid not null unique default gen_random_uuid(),
  encrypted_token text not null,
  expires_at timestamptz not null default now() + interval '180 days',
  next_attempt timestamptz not null default now(),
  last_day date,
  outcome text not null default 'pending'
);
alter table public.google_health_links enable row level security;
revoke all on public.google_health_links from public, anon, authenticated;
grant select, insert, update, delete on public.google_health_links to service_role;

-- 連携画面には自分の状態だけを返します。本人以外のIDは指定できません。
create or replace function public.google_health_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('active', expires_at > now(), 'expires_at', expires_at,
    'last_day', last_day, 'outcome', outcome)
  from public.google_health_links where user_id = auth.uid();
$$;

-- サーバー側の鍵を消すと自動取得が止まります。過去の歩数は残します。
create or replace function public.disconnect_google_health() returns void
language sql security definer set search_path = '' as $$
  delete from public.google_health_links where user_id = auth.uid();
$$;
revoke all on function public.google_health_status(), public.disconnect_google_health() from public, anon;
grant execute on function public.google_health_status(), public.disconnect_google_health() to authenticated;

-- 取得中に解除・再登録した人の古い応答は破棄。本人の手入力や別の連携があれば優先します。
create or replace function public.save_google_health_day(
  p_link uuid, p_day date, p_count integer, p_result text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  target public.google_health_links%rowtype;
  outcome_text text := p_result;
begin
  select * into target from public.google_health_links
    where link_id = p_link and expires_at > now() for update;
  if not found then return 'inactive'; end if;
  if p_day is distinct from (now() at time zone 'Asia/Tokyo')::date - 1
    or p_result is null or p_result not in ('received','empty','retry','revoked')
    or (p_result = 'received' and (p_count is null or p_count not between 0 and 1000000)) then
    raise exception '前日の合計歩数を確認してください' using errcode = '22023';
  end if;
  if p_result = 'received' then
    insert into public.steps(user_id, day, step_count) values (target.user_id, p_day, p_count)
      on conflict (user_id, day) do nothing;
    if found or (target.last_day = p_day and target.outcome = 'saved') then
      outcome_text := 'saved';
    else
      outcome_text := 'existing';
    end if;
  end if;
  -- 同期がまだなら3時間後に再試行。成功時は次の朝6時まで待ちます。
  update public.google_health_links set last_day = p_day, outcome = outcome_text,
    next_attempt = case when outcome_text in ('saved','existing') then
      ((p_day + 2) + time '06:00') at time zone 'Asia/Tokyo'
      else now() + interval '3 hours' end,
    expires_at = case when outcome_text = 'revoked' then now() else expires_at end,
    encrypted_token = case when outcome_text = 'revoked' then '' else encrypted_token end
    where link_id = p_link;
  return outcome_text;
end;
$$;
revoke all on function public.save_google_health_day(uuid,date,integer,text) from public, anon, authenticated;
grant execute on function public.save_google_health_day(uuid,date,integer,text) to service_role;

-- 定期実行の依頼は、毎回違う使い捨ての合言葉で照合します。コード内に秘密鍵は書きません。
create table if not exists public.google_health_job (
  singleton boolean primary key default true check (singleton),
  ticket_hash bytea not null,
  valid_until timestamptz not null
);
alter table public.google_health_job enable row level security;
revoke all on public.google_health_job from public, anon, authenticated;

create or replace function public.claim_google_health_job(ticket text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.google_health_job
    where valid_until > now() and ticket_hash = sha256(convert_to(ticket, 'UTF8'));
  return found;
end;
$$;
revoke all on function public.claim_google_health_job(text) from public, anon, authenticated;
grant execute on function public.claim_google_health_job(text) to service_role;

-- Supabaseの定期実行機能で、サイトが閉じていても昨日の歩数を取得します。
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.schedule('step-ranking-google-health', '*/10 * * * *', $job$
  do $run$
  declare
    ticket text := gen_random_uuid()::text;
  begin
    -- 期限を過ぎた鍵を消します。再設定が必要という表示は残します。
    update public.google_health_links set encrypted_token = ''
      where expires_at <= now() and encrypted_token <> '';
    if (now() at time zone 'Asia/Tokyo')::time >= time '06:00'
      and exists(select 1 from public.google_health_links where expires_at > now() and next_attempt <= now()) then
      insert into public.google_health_job (ticket_hash, valid_until)
        values (sha256(convert_to(ticket,'UTF8')), now() + interval '2 minutes')
        on conflict (singleton) do update set ticket_hash = excluded.ticket_hash, valid_until = excluded.valid_until;
      perform net.http_post(
        url := 'https://cihujznpzlrvbalvnbqe.supabase.co/functions/v1/google-health',
        body := jsonb_build_object('action','batch','ticket',ticket),
        timeout_milliseconds := 60000
      );
    end if;
  end;
  $run$;
$job$);
notify pgrst, 'reload schema';
commit;
