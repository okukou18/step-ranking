import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const clientOptions = {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
}
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json',
}
const projectUrl = Deno.env.get('SUPABASE_URL')
const publicKey = defaultKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')
const adminKey = defaultKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
const admin = projectUrl && adminKey ? createClient(projectUrl, adminKey, clientOptions) : null
const registrationIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function defaultKey(dictionaryName: string, legacyName: string): string | undefined {
  const dictionary = Deno.env.get(dictionaryName)
  if (dictionary) {
    try {
      const key = JSON.parse(dictionary)?.default
      if (typeof key === 'string' && key) return key
    } catch {
      // Use the legacy binding when the named keys are unavailable.
    }
  }
  return Deno.env.get(legacyName)
}

function reply(status: number, data: object): Response {
  return new Response(JSON.stringify(data), { status, headers })
}

function failure(status: number, error: string): Response {
  return reply(status, { error })
}

function signIn(email: string, password: string) {
  const client = createClient(projectUrl!, publicKey!, clientOptions)
  return client.auth.signInWithPassword({ email, password })
}

async function register(displayName: string, password: string, registrationId: string) {
  // The app uses a generated Auth alias so participants never need to provide an address.
  const email = registrationId + '@step-ranking.invalid'
  const created = await admin!.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: displayName },
  })
  let userId = created.data.user?.id
  if (created.error) {
    if (created.error.status === 429) return failure(429, 'try_again_later')
    if (created.error.code === 'weak_password') return failure(400, 'invalid_password')
    if (!['email_exists', 'user_already_exists'].includes(created.error.code ?? '')) {
      return failure(503, 'registration_unavailable')
    }

    // A retry can recover the same number if the account was created before the response was lost.
    const retry = await signIn(email, password)
    if (retry.error?.status === 429) return failure(429, 'try_again_later')
    if (retry.error || !retry.data.session) return failure(409, 'registration_conflict')
    userId = retry.data.user.id
    await admin!.auth.admin.signOut(retry.data.session.access_token, 'local')
  }

  if (!userId) return failure(503, 'registration_unavailable')
  const profile = await admin!.from('profiles').select('user_number').eq('id', userId).single()
  if (profile.error) return failure(503, 'account_setup_required')
  return reply(201, { userNumber: profile.data.user_number })
}

async function login(userNumber: number, password: string) {
  const profile = await admin!.from('profiles').select('id').eq('user_number', userNumber).maybeSingle()
  if (profile.error) return failure(503, 'account_setup_required')
  if (!profile.data) return failure(401, 'invalid_credentials')

  const account = await admin!.auth.admin.getUserById(profile.data.id)
  if (account.error && account.error.status !== 404) return failure(503, 'login_unavailable')
  const email = account.data.user?.email
  if (!email) return failure(401, 'invalid_credentials')

  // The existing Auth account owns the UUID used by step records and admin permissions.
  const signedIn = await signIn(email, password)
  if (signedIn.error?.status === 429) return failure(429, 'try_again_later')
  if (signedIn.error && (signedIn.error.status ?? 500) >= 500) return failure(503, 'login_unavailable')
  if (!signedIn.data.session) return failure(401, 'invalid_credentials')

  const { access_token, refresh_token } = signedIn.data.session
  return reply(200, { access_token, refresh_token })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return failure(405, 'method_not_allowed')
  if (!admin || !publicKey) return failure(503, 'account_setup_required')

  let input: unknown
  try {
    input = await request.json()
  } catch {
    return failure(400, 'invalid_request')
  }
  if (!input || typeof input !== 'object') return failure(400, 'invalid_request')
  const { action, displayName, userNumber, password, registrationId } = input as Record<string, unknown>
  if (typeof password !== 'string' || !password) return failure(400, 'invalid_password')

  if (action === 'register') {
    if (typeof displayName !== 'string' || !displayName.trim() || displayName.trim().length > 50) {
      return failure(400, 'invalid_name')
    }
    if (typeof registrationId !== 'string' || !registrationIdPattern.test(registrationId)) {
      return failure(400, 'invalid_request')
    }
    if (Array.from(password).length < 8 || new TextEncoder().encode(password).length > 72) {
      return failure(400, 'invalid_password')
    }
    return await register(displayName.trim(), password, registrationId)
  }

  if (action === 'login' && typeof userNumber === 'number' && Number.isInteger(userNumber)
      && userNumber > 0 && userNumber <= 2_147_483_647) {
    return await login(userNumber, password)
  }
  return failure(400, 'invalid_request')
})
