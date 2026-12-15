// テスト専用のデータベースで連携設定・自動取得・解除が安全に動くことを確認します。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('Google Healthの権限、前日の集計、二重登録防止、定期実行、解除', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const userA = crypto.randomUUID()
  const userB = crypto.randomUUID()
  const day = "(now() at time zone 'Asia/Tokyo')::date - 1"
  const value = async (sql, params) => Object.values((await db.query(sql, params)).rows[0])[0]
  const login = id => db.exec("set role authenticated; set request.jwt.claim.sub = '" + id + "';")
  const denied = op => assert.rejects(op, { code: '42501' })
  const status = () => value('select public.google_health_status()')
  const disconnect = () => value('select public.disconnect_google_health()')
  const save = (link, count, result = 'received', date = day) =>
    value('select public.save_google_health_day($1,' + date + ',$2,$3)', [link, count, result])
  const claim = ticket => value('select public.claim_google_health_job($1)', [ticket])

  // 定期実行と外部送信の窓口だけを置き換え、テスト中の外部通信を防ぎます。
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create schema cron;
    create function cron.schedule(text,text,text) returns text language sql as $$ select $3 $$;
    create schema net;
    create table test_posts (body jsonb);
    create function net.http_post(url text, body jsonb, timeout_milliseconds int)
      returns void language sql as $$ insert into test_posts values($2) $$;
  `)
  await db.exec(await readFile('supabase/schema.sql', 'utf8'))
  await db.exec(`insert into auth.users values
    ('${userA}','{"display_name":"参加者A"}'), ('${userB}','{"display_name":"参加者B"}')`)
  const migration = (await readFile('supabase/migrations/20261215000200_google_health.sql', 'utf8'))
    .replace(/^create extension .*;$/gm, '')
  await db.exec(migration)
  await db.exec(migration)
  // 共有設定を追加し、利用者が歩数を直接変更できない状態でテストします。
  await db.exec(await readFile('supabase/migrations/20261215000300_shortcuts.sql', 'utf8'))
  const job = migration.split('$job$')[1].replace("(now() at time zone 'Asia/Tokyo')::time", "time '07:00'")
  await db.exec(job)
  assert.equal(await value('select count(*)::int from test_posts'), 0)

  // サイトから鍵の読み出しや定期実行を直接行うことはできません。
  await db.exec('set role anon')
  await denied(status())
  await denied(disconnect())
  await login(userA)
  await denied(value('select * from public.google_health_links'))
  await denied(value('select * from public.google_health_job'))
  await denied(claim('test'))
  await denied(save(crypto.randomUUID(), 50))
  await db.exec('set role service_role')
  const link = await value("insert into public.google_health_links(user_id,encrypted_token) values($1,'test') returning link_id", [userA])
  await db.exec('reset role')
  await db.exec(job)
  const ticket = await value("select body->>'ticket' from test_posts")
  await db.exec('set role service_role')
  assert.equal(await claim('test'), false)
  assert.equal(await claim(ticket), true)
  assert.equal(await claim(ticket), false)
  await assert.rejects(save(link, 1000001), { code: '22023' })
  await assert.rejects(save(link, 0, 'received', day + ' + 1'), { code: '22023' })
  assert.equal(await save(link, null, 'empty'), 'empty')
  await login(userA)
  assert.equal(await value('select count(*)::int from public.steps'), 0)
  assert.equal((await status()).outcome, 'empty')
  await login(userB)
  assert.equal(await status(), null)
  await disconnect()
  await db.exec('set role service_role')
  assert.equal(await save(link, 1234), 'saved')
  assert.equal(await save(link, 4567), 'saved')
  await login(userA)
  assert.equal(await value('select step_count from public.steps'), 1234)
  await denied(db.exec('update public.steps set step_count = 0'))
  // 過去に記録された0歩をテストデータとして用意し、その後の再連携でも保たれるか確認します。
  await db.exec('reset role; update public.steps set step_count = 0')
  await login(userA)
  await disconnect()
  assert.equal(await status(), null)
  await db.exec('set role service_role')
  assert.equal(await save(link, 8888), 'inactive')  // 解除前の通信が遅れても保存しない
  const next = await value("insert into public.google_health_links(user_id,encrypted_token) values($1,'test') returning link_id", [userA])
  assert.equal(await save(next, 321), 'existing')
  assert.equal(await save(next, null, 'revoked'), 'revoked')
  assert.equal(await value('select encrypted_token from public.google_health_links'), '')
  await login(userA)
  assert.equal((await status()).active, false)
  assert.equal(await value('select step_count from public.steps'), 0)
})
