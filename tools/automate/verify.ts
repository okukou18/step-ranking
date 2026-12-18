// 実機の代わりに、作成したファイルを読み戻して、その中の式と接続をテストする。
// センサー・時計・保存領域はテスト用。実際のAndroidの歩数や省電力動作はここでは検証できない。
import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {toModel} from './src/flo/model'
import ops from './src/data/exprtable.json'
const flow=toModel(readFileSync(process.argv[2]))
const begins=flow.blocks.filter(b=>b.typeId===1072).sort((a,b)=>a.raw.title.localeCompare(b.raw.title))
assert.equal(begins.length,1)
assert.equal(begins[0].raw.parallel,0)
const byId=new Map(flow.blocks.map(b=>[b.id,b]))
const edge=(id,p='onComplete')=>flow.connections.find(t=>t.from===id && t.port===p)?.to
const visited=new Set()

const atomics = {}
const requests=[]
let now=0, code='', response=204, duringSend=null

const logs=[]
const time=(text)=>Date.parse(text+'+09:00')/1000
const jst=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'})
// 必要な演算子だけを評価。未知の命令、定義前の変数、想定外の関数はエラーにする。
function expr(e,v){
 const rule=ops[e._type]
 const x=()=>expr(e.X,v),y=()=>expr(e.Y,v),z=()=>expr(e.Z,v)
 switch(rule.kind){
 case 'number':case 'string':return e.X
 case 'var': assert(e.X in v,'未定義 '+e.X);return v[e.X]
 case 'null':return null
 case 'const':assert.equal(rule.text,'Now');return now
 case 'group':return x()
 case 'list':return e.items.map(i=>expr(i,v))
 case 'map':return Object.fromEntries(e.pairs._kv.map(([key,val])=>[expr(key,v),expr(val,v)]))
 case 'ternary':return x()?y():z()
 case 'prefix':assert.equal(rule.op,'#');return Object.keys(x()).length
 case 'binary':
  switch(rule.op){
  case '[':return x()[y()]??null
  case '++':return String(x())+String(y())
  case '+':return x()+y()
  case '-':return x()-y()
  case '%':return x()%y()
  case '!=':return x()!==y()
  case '=':return x()===y()
  case '&&':return x()&&y()
  case '||':return x()||y()
  case '>':return x()>y()
  case '<':return x()<y()
  case '>=':return x()>=y()
  case '<=':return x()<=y()
  }
  break
 case 'func':
  switch(rule.name){
   case 'floor':return Math.floor(x())
   case 'keys':return Object.keys(x())
   case 'jsonEncode':return JSON.stringify(x())
   case 'split':return x().split(y())
   case 'dateFormat':assert.equal(y(),'yyyy-MM-dd');assert.equal(z(),'Asia/Tokyo');return jst.format(new Date(1000*x()))
  }
 }
 throw Error(JSON.stringify(rule))
}
let timer=null
const fiber=(id,vars={})=>({id,vars,loop:null})
function execute(f,signal=null){
 for(let n=0;f.id && n<3000;n++){
   const b=byId.get(f.id),r=b.raw,v=f.vars
   visited.add(f.id)
   const val=k=>expr(r[k],v)
   let next=edge(f.id)
   switch(b.typeId){
    case 1072:break
    case 1054:
     if (!code) {next=edge(f.id,'onNegative');break}
     assert(new RegExp(val('regex')).test(code))
     v[r.varResultText.X]=code
     next=edge(f.id,'onPositive');break
    case 1412:{
     const list=val('value')
     assert.equal(r.variables._arr.length,list.length)
     r.variables._arr.forEach((name,i)=>{v[name.X]=list[i]})
     break
    }
    case 1263:f.guard=edge(f.id,'onFailure');break
    case 1087:
     assert.equal(val('method'),'POST')
     assert.equal(val('contentType'),'application/json')
     assert.equal(val('url'),'https://cihujznpzlrvbalvnbqe.supabase.co/rest/v1/rpc/receive_automate_steps')
     assert.equal(val('dontRedirect'),1)
     assert.deepEqual(val('headers'),{apikey:code.split(':')[1]})
     const payload=JSON.parse(val('bodyPart'))
     assert.deepEqual(Object.keys(payload).sort(),['daily_steps','sync_key'])
     assert.equal(payload.sync_key,code.split(':')[0])
     requests.push(payload.daily_steps)
     if(duringSend) duringSend()
     if(response===0) next=f.guard
     else v[r.varResponseCode.X]=response
     break
    case 1256:v[r.varAtomic.X]=structuredClone(atomics[r.varAtomic.X]??null);break
    case 1257:atomics[r.varAtomic.X]=structuredClone(v[r.varAtomic.X]);break
    case 1012:v[r.variable.X]=val('value');break
    case 1093:logs.push(val('message'));break
    case 1060:
     assert.equal(r.stopWithParent,1)
     timer=fiber(edge(f.id,'onChildFiber'),structuredClone(v));break
    case 1300:
     if(!signal)return 'wait steps'
     assert.equal(val('minSteps'),1)
     v[r.varStepCount.X]=signal.steps
     v[r.varLastStepTime.X]=signal.at
     signal=null;break
    case 1058:next=edge(f.id,val('expression')?'onPositive':'onNegative');break
    case 1046:f.id=next;return val('duration')
    case 1055:v[r.varDictionary.X][val('key')]=val('value');break
    case 1073:
     if(!f.loop)f.loop=val('container')
     if(f.loop.length){v[r.varEntryValue.X]=f.loop.shift();next=edge(f.id,'onEachElement')}
     else f.loop=null
     break
    default:throw Error(b.entry.name)
   }
   f.id=next
 }
 assert.equal(f.id,undefined,'経路の循環・無限ループ')
 return 'end'
}
// テスト専用の架空のコード。文字列がログに出ないことも確認します。
const demo=(owner,secret)=>owner.repeat(32)+'-'+secret.repeat(64)+':sb_publishable_test'
let sensor
const start=value=>{
  code=value
  sensor=fiber(begins[0].id)
  assert.equal(execute(sensor),'wait steps')
  assert.equal(execute(timer),900)
}
const walk=(steps,at=now)=>assert.equal(execute(sensor,{steps,at}),'wait steps')
const tick=(http,expected)=>{
  const before=requests.length
  response=http
  now+=900
  assert.equal(execute(timer),900)
  assert.equal(requests.length,before+(expected?1:0))
  if(expected)assert.deepEqual(requests.at(-1),expected)
}

// 初期・変化なし・二重検出・送信中に歩いた場合を再現します。
assert.equal(execute(fiber(begins[0].id)),'end')
now=time('2026-12-18T22:45:00')
start(demo('a','b'))
tick(204,null)
walk(107)
assert.equal(execute(sensor,{steps:107,at:now}),1)
assert.equal(execute(sensor),'wait steps')
duringSend=()=>walk(8)
tick(204,{'2026-12-18':107})
duringSend=null
tick(200,{'2026-12-18':115})
tick(204,null)

// 通信できないまま0時をまたいでも、両日の合計を次回にまとめます。
walk(4)
tick(0,{'2026-12-18':119})
assert.match(logs.at(-1),/再送/)
walk(5)
tick(503,{'2026-12-18':119,'2026-12-19':5})
walk(10)
tick(204,{'2026-12-18':119,'2026-12-19':15})
assert.match(logs.at(-1),/送信成功/)
tick(204,null)
walk(9)
tick(401,{'2026-12-19':24})
assert.match(logs.at(-1),/コードを確認/)

// 古いコードの無効化・再起動・別の参加者の開始を再現します。
start(demo('a','c'))
tick(204,{'2026-12-19':24})
start(demo('a','c'))
tick(204,null)
walk(1)
tick(204,{'2026-12-19':25})
start(demo('e','f'))
tick(204,null)
walk(2)
tick(204,{'2026-12-19':2})
assert.equal(visited.size,flow.blocks.length)
assert(!logs.join('').includes('sb_publishable'))
assert(!logs.join('').includes('b'.repeat(64)))
console.log('全ブロック通過。15分間隔、重複、通信失敗、日またぎ、再起動、別の利用者への切り替えを確認')
