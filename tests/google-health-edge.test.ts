// GoogleやSupabaseの実データを使わずに認可とAPIの呼び出しをテストします。
import assert from 'node:assert/strict'

Deno.test('Googleの許可・過去1日分の取得・再取得・取り消しを模擬する', async () => {
  const scope = 'https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly'
  const id = crypto.randomUUID()
  const state = crypto.randomUUID()
  const values: Record<string, string> = {
    SUPABASE_URL: 'https://localtest.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-service',
    SUPABASE_SECRET_KEYS: '{}', GOOGLE_HEALTH_CLIENT_ID: 'test-client', GOOGLE_HEALTH_CLIENT_SECRET: 'test-secret',
  }
  const env = Deno.env.get
  const serve = Deno.serve
  const fetch = globalThis.fetch
  let handler: (req: Request) => Promise<Response>
  let saved: Record<string, unknown> = {}
  let challenge = ''
  let mode = 'ok'
  const attempts: string[] = []
  const failures: unknown[] = []
  try {
    // テスト処理の中だけサーバーを置き換え、外部通信をすべて捕捉します。
    Deno.env.get = key => values[key]
    Deno.serve = ((callback: typeof handler) => { handler = callback }) as typeof Deno.serve
    globalThis.fetch = async (input, options) => {
      try {
        const req = new Request(input, options)
        const url = new URL(req.url)
        if (url.host === 'localtest.supabase.co') {
          if (url.pathname === '/auth/v1/user') {
            assert.equal(req.headers.get('Authorization'), 'Bearer test-user')
            return Response.json({ id })
          }
          if (url.pathname === '/rest/v1/google_health_links') {
            if (req.method === 'POST') {
              saved = await req.json()
              assert.equal(saved.user_id, id)
              assert.ok(!JSON.stringify(saved).includes('test-refresh'))
            } else {
              assert.equal(url.searchParams.get('user_id'), 'eq.' + id)
              return Response.json([saved])
            }
            return Response.json(saved)
          }
          if (url.pathname === '/rest/v1/rpc/claim_google_health_job') return Response.json(false)
          if (url.pathname === '/rest/v1/rpc/save_google_health_day') {
            const row = await req.json()
            assert.equal(row.p_link, saved.link_id)
            assert.equal(row.p_day, new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(Date.now() - 86400000))
            assert.equal(row.p_count, mode === 'ok' ? 8765 : mode === 'zero' ? 0 : null)
            attempts.push(row.p_result)
            return Response.json(row.p_result === 'received' ? 'saved' : row.p_result)
          }
        }
        if (req.url === 'https://oauth2.googleapis.com/token') {
          const body = new URLSearchParams(await req.text())
          if (body.get('grant_type') === 'authorization_code') {
            const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.get('code_verifier')!))
            assert.equal(challenge, btoa(String.fromCharCode(...new Uint8Array(hash))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, ''))
            assert.equal(body.get('redirect_uri'), 'https://okukou18.github.io/step-ranking/')
          } else {
            assert.equal(body.get('refresh_token'), 'test-refresh')
            if (mode === 'revoked') return Response.json({ error: 'invalid_grant' }, { status: 400 })
          }
          return Response.json({ scope, access_token: 'test-access', refresh_token: 'test-refresh' })
        }
        assert.equal(req.url, 'https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:rollUp')
        assert.equal(req.headers.get('Authorization'), 'Bearer test-access')
        const { range, windowSize } = await req.json()
        assert.equal(windowSize, '86400s')
        assert.equal(Date.parse(range.endTime) - Date.parse(range.startTime), 86400000)
        assert.ok(range.startTime.endsWith('T15:00:00.000Z'))
        if (mode === 'empty') return Response.json({})
        if (mode === 'bad') range.startTime = range.endTime
        return Response.json({ rollupDataPoints: [{ ...range, steps: { countSum: mode === 'zero' ? '0' : '8765' } }] })
      } catch (error) {
        failures.push(error)
        throw error
      }
    }
    await import('../supabase/functions/google-health/index.ts')
    const call = async (body: object, auth = true) => {
      const response = await handler(new Request('https://localtest.supabase.co/functions/v1/google-health', {
        method: 'POST', headers: auth ? { Authorization: 'Bearer test-user' } : {}, body: JSON.stringify(body),
      }))
      if (failures.length) throw failures[0]
      const data = await response.json()
      assert.ok(!/test-(refresh|access|secret|service)/.test(JSON.stringify(data)))
      return { status: response.status, data }
    }
    assert.equal((await call({ action: 'start', state }, false)).status, 401)
    assert.equal((await call({ action: 'batch', ticket: state }, false)).status, 403)
    const url = new URL((await call({ action: 'start', state })).data.url)
    assert.equal(url.searchParams.get('scope'), scope)
    assert.equal(url.searchParams.get('state'), state)
    challenge = url.searchParams.get('code_challenge')!
    assert.equal((await call({ action: 'finish', code: 'test', state, user_id: 'other' })).data.outcome, 'saved')
    for (mode of ['zero', 'empty', 'bad', 'revoked']) await call({ action: 'pull' })
    assert.deepEqual(attempts, ['received', 'received', 'empty', 'retry', 'revoked'])
  } finally {
    globalThis.fetch = fetch
    Deno.serve = serve
    Deno.env.get = env
  }
})
