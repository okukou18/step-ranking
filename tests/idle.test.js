// 時計を進めて自動ログアウトを確認します。実時間で30分待つ必要はありません。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { idleTimer } from '../src/idle.js'

test('操作で延長し、再読み込みやスマホのスリープだけでは延長しない', t => {
  const handlers = {}
  const storage = new Map()
  const warning = { contains: () => false }
  const events = { addEventListener: (name, handler) => { handlers[name] = handler } }
  globalThis.window = events
  globalThis.document = { ...events, getElementById: () => warning }
  globalThis.localStorage = {
    getItem: name => storage.get(name),
    setItem: (name, value) => storage.set(name, value),
    removeItem: name => storage.delete(name),
  }
  const minute = 60000
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 })
  let expired = 0
  const timer = idleTimer(() => { expired++ })
  timer.start('test', true)
  t.mock.timers.tick(29 * minute)
  assert.equal(warning.hidden, false)
  handlers.click({ isTrusted: true })
  assert.equal(warning.hidden, true)
  t.mock.timers.tick(20 * minute)
  timer.start('test', false)  // 再読み込みを想定し、前回の操作時刻から再開
  t.mock.timers.tick(10 * minute)
  assert.equal(expired, 1)
  assert.equal(timer.start('test', false), false)
  assert.equal(timer.start('test', true), true)  // パスワードで入り直した場合は利用できる
  t.mock.timers.setTime(Date.now() + 31 * minute)
  handlers.pointerdown({ isTrusted: true })  // スリープから戻ってすぐ触っても期限は延びない
  assert.equal(expired, 3)
  timer.start('other', true)
  timer.stop()
  t.mock.timers.tick(31 * minute)
  assert.equal(expired, 3)  // ログアウト後に古いタイマーが動かない
})
