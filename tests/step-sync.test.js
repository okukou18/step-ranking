// 本物の利用者には触れず、テスト用の空のデータベースで連携を確認します。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('iPhoneの今日・昨日の送信と既存データの保護。配布リンクは管理者だけが更新', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const load = async name => db.exec(await readFile('supabase/' + name, 'utf8'))
  const user = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
  const value = async (sql, params) => Object.values((await db.query(sql, params)).rows[0])[0]
  const login = n => db.exec("set role authenticated; set request.jwt.claim.sub = '" + user(n) + "';")
  const phone = () => db.exec("reset role; set role anon; set request.jwt.claim.sub = '';")
  const refused = operation => assert.rejects(operation, { code: '42501' })
  const yesterday = "(now() at time zone 'Asia/Tokyo')::date - 1"
  const send = (key, steps, day = yesterday) =>
    value('select public.receive_step_total($1,' + day + ',$2)', [key, steps])
  const getSteps = () => value('select step_count from public.steps where day = ' + yesterday)
  const status = 'select public.step_sync_status()'
  const create = 'select public.create_step_sync()'
  const revoke = 'select public.revoke_step_sync()'

  // Supabaseが用意する利用者の表と権限を再現。サーバーの時差に依存しないことも確認します。
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
    set timezone='America/Los_Angeles';
  `)
  await load('schema.sql')
  await load('migrations/20261210000100_user_numbers.sql')
  await load('migrations/20261211000100_admin_participants.sql')
  await load('migrations/20261213000100_step_reports.sql')
  await db.exec(`insert into auth.users values
    ('${user(1)}','{"display_name":"参加者A"}'), ('${user(2)}','{"display_name":"参加者B"}')`)
  const migration = 'migrations/20261215000100_step_sync.sql'
  await load(migration)
  await load(migration)  // 初期設定を二度実行しても使える

  // 過去の記録と旧サイトの直接書き込み権限が残る環境から移行します。
  await db.exec(`insert into public.steps(user_id, day, step_count) values ('${user(2)}', ${yesterday}, 0);
    insert into public.admins(user_id) values ('${user(2)}');
    grant insert, update on public.steps to authenticated;`)
  const upgrade = 'migrations/20261215000300_shortcuts.sql'
  await load(upgrade)
  await load(upgrade)  // 2度実行しても記録を消さず、権限も復活しません。
  const link = 'https://www.icloud.com/shortcuts/' + 'a'.repeat(32)
  const setLink = url => db.query('update public.settings set shortcut_url = $1 returning shortcut_url', [url])
  await login(2)
  await assert.rejects(setLink(link + '?key=private'), { code: '23514' })
  await assert.rejects(setLink(link.replace('icloud.com', 'example.com')), { code: '23514' })
  await setLink(link)
  await login(1)
  assert.equal((await setLink(null)).rows.length, 0)  // 一般参加者が配布停止を試みても対象の行がありません。
  assert.equal(await value('select shortcut_url from public.settings'), link)
  assert.equal(await value(`select has_table_privilege('authenticated','public.steps','INSERT, UPDATE')`), false)
  await refused(db.exec('insert into public.steps(user_id,day,step_count) values(auth.uid(),' + yesterday + ',5)'))
  await phone()
  await refused(setLink(null))
  for (const sql of [status, create, revoke, 'select * from public.step_sync_links']) await refused(value(sql))
  await login(1)
  await refused(value('select * from public.step_sync_links'))
  assert.equal(await value(status), null)
  const previous = await value(create)
  const first = await value(create)
  assert.match(first, /^1-[0-9a-f]{64}$/)
  assert.equal((await value(status)).active, true)
  await login(2)
  assert.equal(await value(status), null)
  await value(revoke)  // 別の人の連携には影響しない
  const second = await value(create)
  await setLink(null)  // 管理者は配布停止が可能

  // 古いキー・不正な値・昨日以外の日付を拒否します。
  await phone()
  for (const key of [previous, null, '', first + 'x']) await refused(send(key, 10))
  for (const bad of [-1, 1000001, null]) await assert.rejects(send(first, bad), { code: '22023' })
  for (const day of ['null', yesterday + ' + 1', yesterday + ' - 1']) {
    await assert.rejects(send(first, 2, day), { code: '22023' })
  }

  // 自動取り込みは最初の値を保ち、本人も直接は上書きできません。
  await send(first, 1234)
  await send(first, 1000)
  await send(second, 9999)
  await login(1)
  assert.equal(await getSteps(), 1234)
  assert.equal((await value(status)).saved, true)
  await refused(db.exec('update public.steps set step_count=456 where day=' + yesterday))
  await value(revoke)
  assert.equal(await value(status), null)
  assert.equal(await getSteps(), 1234)
  await phone()
  await refused(send(first, 20))

  // 手入力の0歩が優先され、期限切れやアカウント削除後は送れません。
  await login(2)
  assert.equal(await getSteps(), 0)
  assert.equal((await value(status)).saved, false)
  await db.exec("reset role; update public.step_sync_links set expires_at = now() - interval '1 day'")
  await phone()
  await refused(send(second, 30))
  // 旧版から更新。端末は今日の累計を何度でも送れます。実データには接続しません。
  await db.exec('reset role')
  const iphone = 'migrations/20261218000200_iphone.sql'
  await load(iphone)
  await load(iphone)
  await login(2)
  const publish = url => db.query('update public.settings set today_shortcut_url=$1 returning today_shortcut_url', [url])
  await publish(link)
  await assert.rejects(publish('https://example.org/'), { code: '23514' })
  const adminKey = await value(create)
  await login(1)
  assert.equal((await publish(null)).rows.length, 0)
  const current = await value(create)
  const today = yesterday + ' + 1'
  await phone()
  await refused(value(status))
  await refused(send(first, 500, today))
  await assert.rejects(send(current, 500, today + ' + 1'), { code: '22023' })
  await assert.rejects(send(current, 0, today), { code: '22023' })
  await send(current, 107, today)
  await send(current, 240, today)
  await send(current, 240, today)
  await send(current, 108, today)
  await send(adminKey, 99, today)
  await login(1)
  const result = await value(status)
  assert.equal(result.step_count, 240)
  assert.ok(result.last_at)
  assert.equal(result.last_day, await value('select (' + today + ')::text'))
  await phone()
  await send(current, 3000)
  await login(1)
  assert.equal(await getSteps(), 1234)  // 以前の確定分を保護
  // 翌朝の再送を再現。今日から記録を始めた行だけは昨日の最終合計で更新可能です。
  await db.exec("reset role; update public.steps set iphone_partial=true where user_id='" + user(1) + "' and day=" + yesterday)
  await phone()
  await send(current, 3456)
  await login(1)
  assert.equal(await getSteps(), 3456)
  await value(revoke)
  await phone()
  await refused(send(current, 999, today))
  await db.exec("reset role; delete from auth.users where id='" + user(2) + "'")
  assert.equal(await value('select count(*)::int from public.step_sync_links'), 0)
})
