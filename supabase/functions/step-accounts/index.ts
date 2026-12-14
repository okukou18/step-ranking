// Supabase側で新規登録と番号ログインを受け付けます。画面からの依頼は末尾の「Deno.serve」に届きます。
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const clientOptions = {  // サーバー側に利用者のログイン状態を残さない設定
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
}
const headers = {  // ブラウザとの通信で使う取り決め
  'Access-Control-Allow-Origin': '*',  // GitHub Pagesなど別のサイトからの通信を許可
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',  // 認証の応答をブラウザの通信キャッシュに残さない
  'Content-Type': 'application/json',  // 応答をJSONという形式で返す
}
const projectUrl = Deno.env.get('SUPABASE_URL')  // 接続先はSupabaseの設定から読み取る
// 本人のパスワード認証に使う公開キー
const publicKey = defaultKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')
// アカウント管理用の秘密キーはサーバー内だけで使います。値をファイルや利用者の画面に書かないでください。
const adminKey = defaultKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
const admin = projectUrl && adminKey ? createClient(projectUrl, adminKey, clientOptions) : null
// 登録の再送を見分ける受付番号の書式
const registrationIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

// Supabaseの新旧どちらのキー設定でも動くように、利用できるキーを探します。
function defaultKey(dictionaryName: string, legacyName: string): string | undefined {
  const dictionary = Deno.env.get(dictionaryName)
  if (dictionary) {
    try {
      const key = JSON.parse(dictionary)?.default  // 複数あるときは標準のキーを探す
      if (typeof key === 'string' && key) return key
    } catch {
      // 新しい形式を読み取れなければ、次の行で従来の設定を探します。
    }
  }
  return Deno.env.get(legacyName)  // 従来の名前で登録されているキーを取得
}

function reply(status: number, data: object): Response {  // 処理の結果と通信の状態をまとめて画面側へ送る
  return new Response(JSON.stringify(data), { status, headers })
}

function failure(status: number, error: string): Response {  // 失敗理由の名前を返し、main.jsで日本語に変換
  return reply(status, { error })
}

function signIn(email: string, password: string) {  // Supabaseの認証機能にパスワードの確認を頼む
  // 他の人のログインと混ざらないよう毎回準備する
  const client = createClient(projectUrl!, publicKey!, clientOptions)
  return client.auth.signInWithPassword({ email, password })
}

async function register(displayName: string, password: string, registrationId: string) {  // 新規登録の処理
  // 利用者のメールアドレスを集めずに済むよう、認証用の仮のアドレスを受付番号から作ります。
  const email = registrationId + '@step-ranking.invalid'
  // アカウントを作ると、データベース側でプロフィールも作られる
  const created = await admin!.auth.admin.createUser({
    email,
    password,
    email_confirm: true,  // 確認メールの送信は不要
    user_metadata: { display_name: displayName },  // プロフィールに使う表示名を渡す
  })
  let userId = created.data.user?.id  // 歩数とアカウントを結び付ける内部ID
  if (created.error) {
    if (created.error.status === 429) return failure(429, 'try_again_later')  // 登録の試行回数が多い場合
    // パスワードの強さが不足している場合
    if (created.error.code === 'weak_password') return failure(400, 'invalid_password')
    // 登録済みという理由なら、通信が途切れて同じ登録を再送した可能性があります。
    if (!['email_exists', 'user_already_exists'].includes(created.error.code ?? '')) {
      return failure(503, 'registration_unavailable')
    }

    // 同じ受付番号とパスワードで本人と確認できた場合、最初に発行された番号を返します。
    const retry = await signIn(email, password)
    if (retry.error?.status === 429) return failure(429, 'try_again_later')
    if (retry.error || !retry.data.session) return failure(409, 'registration_conflict')
    userId = retry.data.user.id
    // 本人確認のために一時的に作ったログイン状態を終了
    await admin!.auth.admin.signOut(retry.data.session.access_token, 'local')
  }

  if (!userId) return failure(503, 'registration_unavailable')
  // 内部IDから画面に表示するユーザーIDを取得
  const profile = await admin!.from('profiles').select('user_number').eq('id', userId).single()
  if (profile.error) return failure(503, 'account_setup_required')
  return reply(201, { userNumber: profile.data.user_number })  // 参加者が次回ログインに使う番号を返す
}

async function login(userNumber: number, password: string) {  // 数字のユーザーIDとパスワードでログイン
  // まず画面に入力された番号から、Supabaseがアカウントに付けた内部IDを探します。
  const profile = await admin!.from('profiles').select('id').eq('user_number', userNumber).maybeSingle()
  if (profile.error) return failure(503, 'account_setup_required')
  // 番号がない場合もパスワードが違う場合も同じ案内にする
  if (!profile.data) return failure(401, 'invalid_credentials')

  const account = await admin!.auth.admin.getUserById(profile.data.id)  // 内部IDで登録してあるアカウントを取得
  if (account.error && account.error.status !== 404) return failure(503, 'login_unavailable')
  const email = account.data.user?.email  // 認証に使うアドレスはサーバー内で参照
  if (!email) return failure(401, 'invalid_credentials')

  // 登録済みのアカウントで認証し、以前の歩数や管理者権限をそのまま使えるようにします。
  const signedIn = await signIn(email, password)
  if (signedIn.error?.status === 429) return failure(429, 'try_again_later')
  if (signedIn.error && (signedIn.error.status ?? 500) >= 500) return failure(503, 'login_unavailable')
  if (!signedIn.data.session) return failure(401, 'invalid_credentials')  // 認証に失敗したら終了

  // 本人確認の証明と、それを更新するための情報を本人のブラウザに返します。
  const { access_token, refresh_token } = signedIn.data.session
  return reply(200, { access_token, refresh_token })
}

// ここが受付です。届いた依頼を調べ、登録ならregister、ログインならloginへ進みます。
Deno.serve(async (request) => {
  // ブラウザからの通信前の確認に応答する
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  // 実際の登録とログインはPOSTという送信方法だけを受け付ける
  if (request.method !== 'POST') return failure(405, 'method_not_allowed')
  // 接続設定が不足している場合はここで止める
  if (!admin || !publicKey) return failure(503, 'account_setup_required')

  let input: unknown
  try {
    input = await request.json()  // ブラウザから届いた入力内容を読み取る
  } catch {
    return failure(400, 'invalid_request')
  }
  if (!input || typeof input !== 'object') return failure(400, 'invalid_request')
  const { action, displayName, userNumber, password, registrationId } = input as Record<string, unknown>
  // パスワードが空なら受け付けない
  if (typeof password !== 'string' || !password) return failure(400, 'invalid_password')

  if (action === 'register') {  // 新規登録の入力チェック
    // 表示名は前後の空白を除いて1〜50文字
    if (typeof displayName !== 'string' || !displayName.trim() || displayName.trim().length > 50) {
      return failure(400, 'invalid_name')
    }
    // 受付番号の書式を確認
    if (typeof registrationId !== 'string' || !registrationIdPattern.test(registrationId)) {
      return failure(400, 'invalid_request')
    }
    // パスワードは8文字以上。文字によってデータ量が異なるので上限は72バイト
    if (Array.from(password).length < 8 || new TextEncoder().encode(password).length > 72) {
      return failure(400, 'invalid_password')
    }
    return await register(displayName.trim(), password, registrationId)  // 入力内容を確認できたら登録を実行
  }

  // ログインに使える番号は、データベースに保存できる範囲の正の整数に限ります。
  if (action === 'login' && typeof userNumber === 'number' && Number.isInteger(userNumber)
      && userNumber > 0 && userNumber <= 2_147_483_647) {
    return await login(userNumber, password)
  }
  return failure(400, 'invalid_request')  // 登録にもログインにも当てはまらない依頼を拒否
})
