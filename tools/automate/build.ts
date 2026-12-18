// Automate Web Builder のソースと一緒に実行します。作り直す手順は docs/automate.md を参照。
// 配布ファイルに利用者のコードは入れず、端末で START を押したときに一度入力してもらいます。
import { writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { createBlock, connect, emptyModel, fromModel, toModel, validateModel } from './src/flo/model'
import { lintFlow } from './src/flo/lint'
import { parseExpression as ex } from './src/flo/exprparse'
import { variableRef as ref, numberLiteral as num, stringLiteral as str, integerBox, renderExpression, isExpression } from './src/flo/expr'

// ブロックの種類・画面上の位置・設定値を指定し、実行する順番に矢印をつなぎます。
const model = emptyModel()
const block = (id, x, y, args = {}) => {
  const b = createBlock(model, id, x, y)
  Object.assign(b.raw, args)
  return b
}
const link = (a, b, port = 'onComplete') => connect(model, a.id, port, b.id)
const seq = (...blocks) => { for (let i = 1; i < blocks.length; i++) link(blocks[i-1], blocks[i]) }
const set = (x, y, name, value) => block(1012, x, y, { variable: ref(name), value: ex(value) })
const unpack = (x, y, names, value) => block(1412, x, y, {
  variables: { _arr: names.map(ref) }, value: ex(value)
})
const test = (x, y, expression) => block(1058, x, y, { expression: ex(expression) })
const log = (x, y, message) => block(1093, x, y, { message: ex(message), whenLogging: num(0) })
const wait = (x, y, seconds) => block(1046, x, y, {
  duration: num(seconds), wakeup: num(0), continuity: integerBox(1)
})
// 端末内の共有変数に、計測した値と送信が済んだ値を別々に保存します。
const load = (x, y, name) => block(1256, x, y, { varAtomic: ref(name) })
const store = (x, y, name) => block(1257, x, y, { varAtomic: ref(name) })
const day = t => 'dateFormat(' + t + ', "yyyy-MM-dd", "Asia/Tokyo")'

const begin = model.blocks[0]
begin.raw.title = '歩数を測定・15分ごとに送信'
begin.raw.parallel = 0  // 二重に開始できないようにします。
const ask = block(1054, 4, 6, {
  title: str('歩数連携の設定コード'), hint: str('サイトからコピーして貼り付け'),
  regex: str('^[a-f0-9]{32}-[a-f0-9]{64}:(sb_publishable_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9._-]+)$'),
  inputType: num(129), startActivity: num(1), varResultText: ref('pairText')
})
const read = load(4, 12, 'stepState')
const lastSent = load(4, 18, 'ackState')
// 先頭は連携ごとに違う識別子。同じ端末で別の人が開始しても前の人の記録は送りません。
const identify = unpack(4, 24, ['pair', 'owner'], '[split(pairText, ":"), split(pairText, "-")[0]]')
const init = unpack(4, 30, ['stepBook', 'lastSeen', 'acked'], '[' +
  'stepState != null && stepState[0] = owner ? stepState[1] : {}, ' +
  'stepState != null && stepState[0] = owner ? stepState[2] : Now - 1, ' +
  'ackState != null && ackState[0] = owner ? ackState[1] : {}]')
const fork = block(1060, 4, 36, { stopWithParent: 1 })
link(begin, ask)
link(ask, read, 'onPositive')  // 入力をキャンセルした場合はここで終了します。
seq(read, lastSent, identify, init, fork)

// 親の処理は測定に専念。Android-Step-Daily と同じくセンサーが返した区間の歩数を足します。
const sensor = block(1300, 4, 42, {
  minSteps: num(1), varStepCount: ref('batchSteps'), varLastStepTime: ref('sensorStamp')
})
const stamp = set(4, 48, 'stepAt', 'sensorStamp != null && sensorStamp > 1500000000 && sensorStamp <= Now + 2 ? sensorStamp : Now')
const fresh = test(4, 54, 'batchSteps != null && batchSteps > 0 && batchSteps = floor(batchSteps) && stepAt > lastSeen')
const pause = wait(15, 54, 1)  // 同じ検出時刻の再通知や不正な値は加算しません。
seq(fork, sensor, stamp, fresh)
link(fresh, pause, 'onNegative')
link(pause, sensor)
const date = set(4, 60, 'dayKey', day('stepAt'))
const put = block(1055, 4, 66, {
  varDictionary: ref('stepBook'), key: ref('dayKey'),
  value: ex('(stepBook[dayKey] = null ? 0 : stepBook[dayKey]) + batchSteps')
})
const prepare = unpack(4, 72, ['stepState', 'lastSeen'], '[[owner, stepBook, stepAt], stepAt]')
const save = store(4, 78, 'stepState')
// 複数歩が日付をまたいでまとめて届いた場合には最後の歩の時刻を使い、端末のログに印を付けます。
const report = log(4, 84, 'dayKey ++ " 日計 " ++ stepBook[dayKey] ++ "歩" ++ (sensorStamp != stepAt || (batchSteps > 1 && (stepAt + 32400) % 86400 < 60) ? " ※時刻要確認" : "")')
link(fresh, date, 'onPositive')
seq(date, put, prepare, save, report, sensor)

// 子の処理は15分に一度。端末を強制的に起こさず、通信に失敗しても計測は続けます。
const tick = wait(28, 36, 15 * 60)
const readTotals = load(28, 42, 'stepState')
// 最後の検出時刻に変化がなければ、過去の日別記録を一件ずつ調べる処理も省略します。
const snapshot = unpack(28, 48, ['totals', 'pending', 'httpCode'],
  '[stepState != null && stepState[0] = owner && (ackState = null || ackState[0] != owner || ackState[2] != stepState[2]) ? stepState[1] : {}, {}, 0]')
const each = block(1073, 28, 54, { container: ex('keys(totals)'), varEntryValue: ref('recordDay') })
const changed = test(41, 54, 'acked[recordDay] = null || totals[recordDay] > acked[recordDay]')
const queue = block(1055, 41, 60, {
  varDictionary: ref('pending'), key: ref('recordDay'), value: ex('totals[recordDay]')
})
const any = test(28, 60, '#pending > 0')
link(fork, tick, 'onChildFiber')
seq(tick, readTotals, snapshot, each, any)
link(each, changed, 'onEachElement')
link(changed, queue, 'onPositive')
link(queue, each)
link(changed, each, 'onNegative')
link(any, tick, 'onNegative')  // 変化がなければネットワーク通信を省きます。

// 秘密部分をURLやログに出さず、送信先はこの研究のSupabaseだけに限定します。
const guard = block(1263, 28, 66, { retryLimit: num(1) })
const send = block(1087, 28, 72, {
  url: str('https://cihujznpzlrvbalvnbqe.supabase.co/rest/v1/rpc/receive_automate_steps'),
  method: str('POST'), contentType: str('application/json'), headers: ex('{"apikey": pair[1]}'),
  bodyPart: ex('jsonEncode({"sync_key": pair[0], "daily_steps": pending})'),
  dontRedirect: num(1), timeout: num(30), saveResponse: num(0), varResponseCode: ref('httpCode')
})
const ok = test(28, 78, 'httpCode >= 200 && httpCode < 300')
const error = log(41, 78, '"送信保留 " ++ (httpCode ? "HTTP " ++ httpCode : "通信できません") ++ (httpCode = 401 || httpCode = 403 ? " 設定コードを確認" : " 次回再送します")')
link(any, guard, 'onPositive')
seq(guard, send, ok)
link(guard, error, 'onFailure')
link(ok, error, 'onNegative')
link(error, tick)
// 成功した時点で、送信前に読み取った値だけに印を付けます。通信中に歩いた分は次回送ります。
const mark = unpack(28, 84, ['acked', 'ackState'], '[totals, stepState]')
const commit = store(28, 90, 'ackState')
const sent = log(28, 96, '"送信成功 " ++ #pending ++ "日分"')
link(ok, mark, 'onPositive')
seq(mark, commit, sent, tick)

// 無料版の上限、設定の不足、書き出し後に壊れた式や矢印がないかを検査します。
assert(model.blocks.length <= 30)
assert.deepEqual(validateModel(model), [])
assert.deepEqual(lintFlow(model), [])
const data = fromModel(model)
const saved = toModel(data)
assert.deepEqual(validateModel(saved), [])
assert.deepEqual(lintFlow(saved), [])
assert.deepEqual(Buffer.from(fromModel(saved)), Buffer.from(data))
const byPort = (a, b) => (a.from + a.port).localeCompare(b.from + b.port)
assert.deepEqual(model.connections.slice().sort(byPort), saved.connections.slice().sort(byPort))
for (const b of saved.blocks) {
  const original = model.blocks.find(t => t.id === b.id)
  for (const [field, val] of Object.entries(original.raw)) {
    if (field.startsWith('on') || (b.typeId === 1055 && field === '_anon9')) continue
    if (isExpression(val)) {
      assert.equal(renderExpression(val), renderExpression(b.raw[field]))
      assert.deepEqual(ex(renderExpression(val)), val)
    } else assert.deepEqual(b.raw[field], val)
  }
}
writeFileSync(process.argv[2], data)
console.log('保存完了', saved.version, saved.blocks.length, 'ブロック', data.length, 'バイト')
