// Supabaseのサーバーだけで動く処理。Googleの連携情報をGitHub Pagesに渡しません。
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const callback = 'https://okukou18.github.io/step-ranking/'
const scope = 'https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly'
const clientId = Deno.env.get('GOOGLE_HEALTH_CLIENT_ID')
const secret = Deno.env.get('GOOGLE_HEALTH_CLIENT_SECRET')
const serverKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}')
const db = createClient(Deno.env.get('SUPABASE_URL')!, serverKeys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
})
const headers = {
  'Access-Control-Allow-Origin': new URL(callback).origin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const reply = (data: object, status = 200) => Response.json(data, { headers, status })
const encoder = new TextEncoder()
const bytes = (s: string) => encoder.encode(s)
const base64 = (data: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(data)))
const safe64 = (data: ArrayBuffer) => base64(data).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

// 秘密の値から用途別に異なる鍵を作ります。認可コードは同じ利用者・同じ連携操作でだけ使えます。
async function derive(label: string) {
  const key = await crypto.subtle.importKey('raw', bytes(secret!), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.sign('HMAC', key, bytes(label))
}
const verifier = async (id: string, state: string) => safe64(await derive('google-pkce:' + id + ':' + state))

// 長期の連携に必要な鍵を暗号化します。別の参加者に付け替えても読み戻せません。
async function crypt(id: string, input: string, encrypt: boolean) {
  const key = await crypto.subtle.importKey('raw', await derive('step-ranking:google-health:v1'), 'AES-GCM', false, ['encrypt', 'decrypt'])
  if (encrypt) {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytes(id) }, key, bytes(input))
    return base64(iv.buffer) + '.' + base64(data)
  }
  const [iv, data] = input.split('.').map(s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0)))
  const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: bytes(id) }, key, data)
  return new TextDecoder().decode(raw)
}

// Googleに許可を求めます。ログイン用のメールアドレスやデータの書き込み権限は求めません。
async function begin(id: string, state: string) {
  const challenge = safe64(await crypto.subtle.digest('SHA-256', bytes(await verifier(id, state))))
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: clientId!, redirect_uri: callback, response_type: 'code', scope,
    state, code_challenge: challenge, code_challenge_method: 'S256',
    access_type: 'offline', prompt: 'consent select_account',
  }).toString()
  return reply({ url: url.href })
}

class Revoked extends Error {}  // Google側で有効期限が切れたときは再許可が必要

async function tokens(fields: Record<string, string>) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(6500),
    body: new URLSearchParams({ client_id: clientId!, client_secret: secret!, ...fields }),
  })
  const result = await response.json()
  if (result.error === 'invalid_grant') throw new Revoked()
  if (!response.ok || !result.access_token) throw new Error('token')
  return result
}

// Google Health v4の集計窓口に、日本時間の昨日0時から今日0時の直前までの歩数だけを問い合わせます。
async function yesterdaySteps(day: string, access: string) {
  const start = Date.parse(day + 'T00:00:00+09:00')
  const end = start + 86400000
  const range = { startTime: new Date(start).toISOString(), endTime: new Date(end).toISOString() }
  const response = await fetch('https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:rollUp', {
    method: 'POST', signal: AbortSignal.timeout(7000),
    headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
    body: JSON.stringify({ range, windowSize: '86400s' }),
  })
  if (!response.ok) throw new Error('rollup')
  const data = await response.json()
  const points = data.rollupDataPoints ?? []
  if (!Array.isArray(points) || points.length > 1 || data.nextPageToken) throw new Error('response')
  const row = points[0]
  const count = row?.steps?.countSum
  if (count == null) return null  // 未同期は0歩として扱わない
  if (Date.parse(row.startTime) !== start || Date.parse(row.endTime) !== end ||
      !/^\d+$/.test(String(count)) || Number(count) > 1000000) throw new Error('invalid')
  return Number(count)
}

type Link = { user_id: string; link_id: string; encrypted_token: string }
const fields = 'user_id,link_id,encrypted_token'

async function pull(link: Link, access?: string) {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(Date.now() - 86400000)
  let count: number | null = null
  let result
  try {
    if (!access) {
      const refresh = await crypt(link.user_id, link.encrypted_token, false)
      access = (await tokens({ grant_type: 'refresh_token', refresh_token: refresh })).access_token
    }
    count = await yesterdaySteps(day, access!)
    result = count === null ? 'empty' : 'received'
  } catch (error) {
    result = error instanceof Revoked ? 'revoked' : 'retry'
  }
  // 保存直前にも連携が有効か、日付が合うかをデータベース側で確認します。
  const { data, error } = await db.rpc('save_google_health_day', {
    p_link: link.link_id, p_day: day, p_count: count, p_result: result,
  })
  if (error) throw new Error('save')
  return { day, outcome: data }
}

// 登録直後に一度取得します。以降はサイトを閉じている間も取得できます。
async function finish(id: string, state: string, code: string) {
  const grant = await tokens({
    grant_type: 'authorization_code', code, code_verifier: await verifier(id, state), redirect_uri: callback,
  })
  if (!grant.refresh_token || !grant.scope?.split(' ').includes(scope)) return reply({ error: 'permission' }, 400)
  const { data, error } = await db.from('google_health_links').upsert({
    user_id: id, link_id: crypto.randomUUID(), encrypted_token: await crypt(id, grant.refresh_token, true),
    expires_at: new Date(Date.now() + 180 * 86400000).toISOString(),
    next_attempt: new Date(Date.now() + 600000).toISOString(), last_day: null, outcome: 'pending',
  }).select(fields).single()
  if (error) throw new Error('link')
  return reply(await pull(data, grant.access_token))
}

// 定期実行だけが使える入口です。使い捨ての合言葉を確認してから、待ち時間の長い人を順に処理します。
async function batch(ticket: string) {
  const { data: valid } = await db.rpc('claim_google_health_job', { ticket })
  if (valid !== true) return reply({ error: 'denied' }, 403)
  const now = new Date().toISOString()
  const { data, error } = await db.from('google_health_links').select(fields)
    .gt('expires_at', now).lte('next_attempt', now).order('next_attempt').limit(15)
  if (error) throw new Error('read')
  for (let i = 0; i < data.length; i += 5) {
    await Promise.allSettled(data.slice(i, i + 5).map(link => pull(link)))
  }
  return reply({ ok: true })
}

// 定期実行は合言葉、本人操作はSupabaseの認証で保護します。送信されてきたユーザー番号は使いません。
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST') return reply({ error: 'method' }, 405)
  if (!clientId || !secret) return reply({ error: 'setup' }, 503)
  try {
    const { action, ticket, state, code } = await req.json()
    const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
    if (action === 'batch' && typeof ticket === 'string' && uuid.test(ticket)) return await batch(ticket)
    const jwt = req.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    if (!jwt) return reply({ error: 'login' }, 401)
    const { data: { user }, error } = await db.auth.getUser(jwt)
    if (error || !user) return reply({ error: 'login' }, 401)
    if (action === 'pull') {
      const { data, error } = await db.from('google_health_links').select(fields)
        .eq('user_id', user.id).gt('expires_at', new Date().toISOString()).maybeSingle()
      if (error || !data) return reply({ error: 'inactive' }, 409)
      return reply(await pull(data))
    }
    if (typeof state !== 'string' || !uuid.test(state)) return reply({ error: 'state' }, 400)
    if (action === 'start') return await begin(user.id, state)
    if (action === 'finish' && typeof code === 'string' && code.length > 0 && code.length < 4096) {
      return await finish(user.id, state, code)
    }
    return reply({ error: 'request' }, 400)
  } catch {
    // Googleやデータベースのエラー内容には機密情報が含まれ得るため、そのまま画面やログに出しません。
    return reply({ error: 'connection' }, 502)
  }
})
