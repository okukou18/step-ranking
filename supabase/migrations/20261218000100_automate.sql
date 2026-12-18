-- Android の Automate 用。Supabase の SQL Editor で一度実行します。再実行しても記録は残ります。
begin;

-- 既存の歩数・ショートカット・Google の記録は、Automate から上書きできません。
alter table public.steps add column if not exists from_automate boolean not null default false;

-- 個人の送信コードは照合用のハッシュだけを保存。連携を解除すると端末との対応も消えます。
create table if not exists public.automate_links (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  link_id uuid not null default gen_random_uuid(),
  token_hash bytea unique not null,
  first_day date not null default (now() at time zone 'Asia/Tokyo')::date,
  expires_at timestamptz not null,
  last_at timestamptz,
  last_day date,
  protected_day date
);
alter table public.automate_links enable row level security;
revoke all on public.automate_links from public, anon, authenticated;

-- 本人だけが、最後に受け取った時刻と実際にランキングに使われる歩数を確認できます。
create or replace function public.automate_sync_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('active', a.expires_at > now(), 'expires_at', a.expires_at,
    'last_at', a.last_at, 'last_day', a.last_day, 'step_count', s.step_count,
    'protected_day', a.protected_day)
  from public.automate_links a left join public.steps s on s.user_id = a.user_id and s.day = a.last_day
  where a.user_id = auth.uid();
$$;

-- 同じ連携の再発行は、端末内の日計を再利用できるよう識別部分を引き継ぎ、秘密部分を交換します。
create or replace function public.create_automate_sync() returns text
language plpgsql security definer set search_path = '' as $$
declare
  link uuid;
  secret_part text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then raise exception 'ログインしてください' using errcode = '42501'; end if;
  delete from public.automate_links where user_id = auth.uid() and expires_at <= now();
  insert into public.automate_links(user_id, token_hash, expires_at)
    values (auth.uid(), sha256(convert_to(secret_part, 'UTF8')), now() + interval '180 days')
    on conflict (user_id) do update set token_hash = excluded.token_hash, expires_at = excluded.expires_at,
      last_at = null, last_day = null, protected_day = null
    returning link_id into link;
  return replace(link::text, '-', '') || '-' || secret_part;
end;
$$;

-- 解除しても既に受け取った歩数は残します。
create or replace function public.revoke_automate_sync() returns void
language sql security definer set search_path = '' as $$
  delete from public.automate_links where user_id = auth.uid();
$$;

-- 端末は変更があった日だけをまとめて送信します。日付は日本時間で、歩数は加算せず日計として扱います。
create or replace function public.receive_automate_steps(sync_key text, daily_steps jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  link public.automate_links%rowtype;
  today_jst date := (now() at time zone 'Asia/Tokyo')::date;
  item record;
  step_day date;
  protected date;
begin
  -- キーの照合から保存まで同じ行をロックし、再発行・解除と同時に走らないようにします。
  if sync_key ~ '^[0-9a-f]{32}-[0-9a-f]{64}$' then
    select * into link from public.automate_links
      where token_hash = sha256(convert_to(substr(sync_key, 34), 'UTF8'))
        and link_id = left(sync_key, 32)::uuid and expires_at > now() for update;
  end if;
  if link.user_id is null then raise exception '連携コードを確認してください' using errcode = '42501'; end if;
  if jsonb_typeof(daily_steps) is distinct from 'object' or daily_steps = '{}'::jsonb
    or octet_length(daily_steps::text) > 8192 then
    raise exception '送信内容を確認してください' using errcode = '22023';
  end if;
  for item in select key, value from jsonb_each(daily_steps) order by key loop
    -- 連携前・未来・未測定を示す0歩・整数以外の値は、まとめて保存を取り消します。
    if item.key !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or jsonb_typeof(item.value) <> 'number'
      or item.value::text !~ '^[1-9][0-9]{0,6}([.]0+)?$' then
      raise exception '日付と日計を確認してください' using errcode = '22023';
    end if;
    step_day := item.key::date;
    if step_day not between link.first_day and today_jst or item.value::int > 1000000 then
      raise exception '日付か歩数が範囲外です' using errcode = '22023';
    end if;
    -- 再送・順序の逆転があっても、同じ利用者の同じ日は最大1行で、歩数も減りません。
    insert into public.steps(user_id, day, step_count, from_automate)
      values (link.user_id, step_day, item.value::int, true)
      on conflict (user_id, day) do update set step_count = excluded.step_count
        where steps.from_automate and steps.step_count < excluded.step_count;
    if not found and exists (select 1 from public.steps
      where user_id = link.user_id and day = step_day and not from_automate) then
      protected := step_day;
    end if;
  end loop;
  update public.automate_links set last_at = clock_timestamp(), last_day = greatest(last_day, step_day),
    protected_day = protected where user_id = link.user_id;
end;
$$;

-- サイトでの発行・確認・解除にはログインが必要です。端末は送信のみで、他の記録は読めません。
revoke all on function public.automate_sync_status(), public.create_automate_sync(),
  public.revoke_automate_sync(), public.receive_automate_steps(text,jsonb) from public, anon, authenticated;
grant execute on function public.automate_sync_status(), public.create_automate_sync(),
  public.revoke_automate_sync() to authenticated;
grant execute on function public.receive_automate_steps(text,jsonb) to anon;
notify pgrst, 'reload schema';
commit;
