// この番号は連携を始めたタブでのみ保持します。Googleの長期の鍵はブラウザに渡しません。
const pendingKey = 'step-ranking-google-health'
const byId = id => document.getElementById(id)

// Googleの認可コードをSupabaseのログイン用コードと混同しないよう、画面の初期化より先に取り出します。
function readReturn() {
  const params = new URLSearchParams(location.search)
  if (!params.has('state') || (!params.has('code') && !params.has('error'))) return null
  history.replaceState(null, '', location.pathname)
  try {
    const pending = JSON.parse(sessionStorage.getItem(pendingKey))
    sessionStorage.removeItem(pendingKey)
    if (pending?.state === params.get('state') && Date.now() - pending.started < 10 * 60 * 1000) {
      return { ...pending, code: params.get('code') }
    }
  } catch { /* 保存が禁止された端末では連携をやり直します */ }
  return { invalid: true }
}
let returned = readReturn()

const results = {
  saved: 'の歩数を取り込みました。「昨日」で確認できます。',
  existing: 'は記録済みのため、歩数を変更していません。',
  empty: 'の歩数がGoogle Healthにありません。同期を確認してから、もう一度お試しください。',
  retry: 'の歩数を取得できませんでした。Googleの設定や接続を確認してください。',
  pending: '初回の取り込みを待っています。',
}

// Google Healthへの接続。スマホから直接送るほうの連携とは独立して使えます。
export function googleHealth(supabase, onSaved) {
  const status = byId('google-state')
  const consent = byId('google-agree')
  const controls = byId('google-controls')
  const connect = byId('google-connect')
  let version = 0  // 画面を閉じたり別の人がログインしたりしたら古い応答は無視します。

  function reset() {
    version++
    controls.hidden = true
    status.textContent = ''
    consent.checked = false
    connect.disabled = true
    byId('direct-link').open = false
    byId('google-panel').querySelector('details').open = false
  }

  async function show(note = '') {
    const current = ++version
    status.textContent = '連携状況を確認しています…'
    const { data, error } = await supabase.rpc('google_health_status')
    if (current !== version) return
    if (error) {
      controls.hidden = true
      status.textContent = ['PGRST202', '42883'].includes(error.code)
        ? '管理者によるGoogle連携の設定待ちです。'
        : '連携状況を確認できません。開き直してください。'
      return
    }
    controls.hidden = false
    byId('google-linked').hidden = !data?.active
    byId('google-start').hidden = !!data?.active
    consent.checked = false
    connect.disabled = true
    if (note) status.textContent = note
    else if (!data) status.textContent = '未連携'
    else if (!data.active) status.textContent = '許可が切れました。再度連携してください。'
    else {
      const expires = new Date(data.expires_at).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' })
      status.textContent = '連携中（期限 ' + expires + '）　' + (data.last_day ?? '') + (results[data.outcome] ?? '')
    }
  }

  async function perform(action, fields = {}) {
    const current = ++version
    controls.hidden = true
    status.textContent = action === 'start' ? 'Googleの許可画面を開きます…' : '連携を確認しています…'
    try {
      if (action === 'disconnect') {
        const { error } = await supabase.rpc('disconnect_google_health')
        if (error) throw error
        if (current === version) await show('このサイトの連携を解除しました。Google側の許可は接続管理から取り消せます。')
        return
      }
      const { data, error } = await supabase.functions.invoke('google-health', { body: { action, ...fields } })
      if (current !== version) return
      if (error) throw error
      if (action === 'start') {
        const dest = new URL(data.url)
        if (dest.origin !== 'https://accounts.google.com' || dest.searchParams.get('state') !== fields.state) throw new Error()
        location.assign(dest.href)
        return
      }
      await show()
      if (current === version && data.outcome === 'saved') onSaved()
    } catch {
      if (current !== version) return
      await show(action === 'start' ? '許可画面を開けません。管理者にGoogle連携の設定を確認してください。'
        : '処理を完了できませんでした。連携状況を確認して、もう一度お試しください。')
    }
  }

  consent.onchange = () => { connect.disabled = !consent.checked }
  connect.onclick = async () => {
    if (!consent.checked) return
    const current = version
    const { data: { session } } = await supabase.auth.getSession()
    if (!session || version !== current) return
    const state = crypto.randomUUID()
    try {
      sessionStorage.setItem(pendingKey, JSON.stringify({ state, user: session.user.id, started: Date.now() }))
    } catch {
      status.textContent = 'ブラウザでサイトデータの保存を許可してから、もう一度お試しください。'
      return
    }
    await perform('start', { state })
  }
  byId('google-pull').onclick = () => perform('pull')
  byId('google-disconnect').onclick = () => {
    if (confirm('Google Healthからの取得を停止しますか？ 過去の歩数は残ります。')) void perform('disconnect')
  }

  // 初期設定の内容は管理者がボタンを押したときだけ読み込みます。
  for (const kind of ['sql', 'function']) {
    const button = byId('google-copy-' + kind)
    const original = button.textContent
    button.onclick = async () => {
      const field = byId('google-copy-text')
      try {
        const source = kind === 'sql'
          ? await import('../supabase/migrations/20261215000200_google_health.sql?raw')
          : await import('../supabase/functions/google-health/index.ts?raw')
        field.hidden = true
        try {
          await navigator.clipboard.writeText(source.default)
          button.textContent = 'コピーしました'
        } catch {
          field.value = source.default
          field.hidden = false
          field.focus()
          field.select()
          button.textContent = '選択した内容をコピーしてください'
        }
      } catch {
        button.textContent = '読み込みに失敗しました'
      }
      setTimeout(() => { button.textContent = original }, 3000)
    }
  }

  return {
    reset, show,
    // 許可を始めた本人・タブ・時間の条件がそろったときだけ、認可コードをサーバーに渡します。
    resume(userId, open) {
      if (!returned) return
      const response = returned
      returned = null
      if (!userId) return
      open()
      if (response.invalid || response.user !== userId) {
        void show('連携したアカウントを確認できません。最初からお試しください。')
      } else if (!response.code) {
        void show('Googleの許可をキャンセルしました。')
      } else {
        void perform('finish', { code: response.code, state: response.state })
      }
    },
  }
}
