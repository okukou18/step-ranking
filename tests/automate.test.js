// 研究用の本番データに触れず、本人・他の参加者・送信端末の権限をそれぞれ検査します。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('Automate の日計は増加時だけ更新し、圏外・再送・日またぎ・解除・他の連携を扱える', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const run = async file => db.exec(await readFile('supabase/' + file + '.sql', 'utf8'))
  const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
  const value = async (sql, args) => Object.values((await db.query(sql, args)).rows[0])[0]
  const login = n => db.exec("set role authenticated; set request.jwt.claim.sub = '" + id(n) + "';")
  const phone = () => db.exec("reset role; set role anon; set request.jwt.claim.sub = '';")
  const denied = promise => assert.rejects(promise, { code: '42501' })
  const issue = () => value('select public.create_automate_sync()')
  const revoke = () => value('select public.revoke_automate_sync()')
  const status = () => value('select public.automate_sync_status()')
  const send = (key, totals) => value('select public.receive_automate_steps($1,$2)', [key, JSON.stringify(totals)])
  const steps = day => value('select max(step_count) from public.steps where day = $1', [day])
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
    set timezone='America/Los_Angeles';
  `)
  await run('schema')
  await run('migrations/20261210000100_user_numbers')
  const day = n => value("select ((now() at time zone 'Asia/Tokyo')::date + $1::int)::text", [n])
  const [old, yesterday, today, future] = await Promise.all([-2, -1, 0, 1].map(day))
  await db.exec(`
    insert into auth.users values ('${id(1)}','{}'), ('${id(2)}','{}');
    insert into public.steps(user_id, day, step_count) values ('${id(2)}', '${yesterday}', 1234);
  `)
  const migration = 'migrations/20261218000100_automate'
  await run(migration)
  await login(1)
  assert.equal(await status(), null)
  const first = await issue()
  assert.match(first, /^[0-9a-f]{32}-[0-9a-f]{64}$/)
  await denied(value('select * from public.automate_links'))
  await denied(send(first, { [today]: 1 }))
  await login(2)
  assert.equal(await status(), null)
  const second = await issue()
  await db.exec('reset role; update public.automate_links set first_day = first_day - 1')
  await run(migration)  // 再実行しても発行済みの設定コードを壊さない
  await phone()
  await denied(issue())
  await denied(revoke())
  await denied(status())
  await denied(steps(today))
  for (const key of [null, '', 'bad', second.slice(0, 32) + first.slice(32)]) {
    await denied(send(key, { [today]: 12 }))
  }

  // 不正な日付を含む一括送信は、一部だけ保存してしまわないようにします。
  for (const totals of [null, [], {}, { [yesterday]: 2, [future]: 3 }, { [old]: 10 },
    ...[null, -1, 0, '30', 3.7, 1000001].map(n => ({ [today]: n }))]) {
    await assert.rejects(send(first, totals), { code: '22023' })
  }
  await login(1)
  assert.equal(await steps(yesterday), null)
  await phone()
  await send(first, { [yesterday]: 8000, [today]: 107 })
  await send(first, { [today]: 234 })
  await send(first, { [today]: 234 })
  await send(first, { [today]: 99 })
  await send(first, { [yesterday]: 8100 })
  await send(second, { [yesterday]: 9999, [today]: 10 })
  await login(2)
  assert.equal(await steps(yesterday), 1234)  // 他の方法で保存済みの値はそのまま
  assert.equal((await status()).protected_day, yesterday)
  assert.equal(await steps(today), 10)
  await login(1)
  assert.equal(await steps(today), 234)
  assert.equal(await steps(yesterday), 8100)
  const received = await status()
  assert.equal(received.last_day, today)
  assert.equal(received.step_count, 234)
  assert.ok(received.last_at)
  assert.ok(!JSON.stringify(received).includes(first))

  // 再発行で元のコードは無効化。解除後の再連携や別人には端末の履歴を引き継ぎません。
  const renewed = await issue()
  assert.equal(renewed.slice(0, 32), first.slice(0, 32))
  await phone()
  await denied(send(first, { [today]: 240 }))
  await send(renewed, { [today]: 250 })
  await login(1)
  await revoke()
  assert.equal(await status(), null)
  assert.equal(await steps(today), 250)
  assert.notEqual((await issue()).slice(0, 32), first.slice(0, 32))
  await phone()
  await denied(send(renewed, { [today]: 300 }))
  await db.exec("reset role; update public.automate_links set expires_at = now() - interval '1 day'")
  await phone()
  await denied(send(second, { [today]: 300 }))
  await db.exec('reset role; delete from auth.users')
  assert.equal(await value('select count(*)::int from public.automate_links'), 0)
})
