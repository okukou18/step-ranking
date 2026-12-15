import { googleHealth } from './google-health.js'  // Googleからの読み取り許可と自動取得
import dialogHtml from './step-sync.html?raw'  // スマホ別の設定方法と同意欄
import setupSql from '../supabase/migrations/20261215000100_step_sync.sql?raw'  // 管理者が一度だけ実行する初期設定

export function stepSync(supabase, projectUrl, publicKey, editorUrl, onSaved) {
  // このHTMLは同梱した固定の説明文です。利用者の入力やキーはHTMLに混ぜません。
  document.body.insertAdjacentHTML('beforeend', dialogHtml)
  const byId = id => document.getElementById(id)
  const dialog = byId('sync-dialog')
  const google = googleHealth(supabase, onSaved)
  const state = byId('sync-state')
  const issue = byId('sync-issue')
  const revoke = byId('sync-revoke')
  const consent = byId('sync-agree')
  const feedback = byId('sync-feedback')
  let version = 0  // 閉じた画面や別の人の通信結果を表示しないための番号
  let key = ''
  let android = /Android/i.test(navigator.userAgent)

  function platform(useAndroid) {  // 選んだ端末と手順、ボタン名をそろえる
    android = useAndroid
    byId('ios-choice').setAttribute('aria-pressed', String(!android))
    byId('android-choice').setAttribute('aria-pressed', String(android))
    byId('ios-guide').hidden = android
    byId('android-guide').hidden = !android
    byId('copy-key').dataset.label = byId('copy-key').textContent = android ? 'Android用の設定をコピー' : '連携キーをコピー'
    byId('platform-info').textContent = android
      ? 'Android 14以降のヘルスコネクトを使います。自動送信は15以降の対応端末で利用できます。'
      : '標準の「ショートカット」でヘルスケアの歩数を集計します。下に設定手順があります。'
    byId('sync-value').value = ''
    byId('sync-value').hidden = true
    feedback.textContent = ''
    byId('copy-url').textContent = '送信先をコピー'
    byId('copy-public').textContent = '公開キーをコピー'
  }

  function clear() {  // 端末のブラウザにはキーを保存しない
    version++
    key = ''
    consent.disabled = consent.checked = false
    issue.disabled = true
    byId('sync-issued').hidden = byId('sync-options').hidden = true
    byId('sync-permission').hidden = false
    platform(android)
    state.textContent = ''
  }

  function showStatus(info) {  // ログインした本人にだけ表示する連携状況
    let label = '未連携'
    if (info) {
      const end = new Date(info.expires_at).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' })
      label = info.active ? 'キー発行済み（期限 ' + end + '）' : '期限切れです。再発行してください。'
      label += info.last_day
        ? '　' + info.last_day + (info.saved ? ' の歩数を取り込みました。' : ' は記録済みのため変更していません。')
        : '　スマホからの送信はまだありません。'
    }
    state.textContent = label
    revoke.hidden = !info
    revoke.disabled = false
    issue.textContent = info ? '連携キーを再発行' : '連携キーを発行'
    byId('sync-options').hidden = false
  }

  // 管理画面では未設定のときだけ準備手順を表示。利用者の画面では手入力を妨げません。
  async function check(admin = false) {
    const request = version
    const { data, error } = await supabase.rpc('step_sync_status')
    if (request !== version) return
    const missing = error?.code === 'PGRST202' || error?.code === '42883'
    if (admin) {
      byId('sync-setup').hidden = !missing
      if (!missing) return
      const url = editorUrl(setupSql.replace(/^\s*--.*$/gm, ''))  // 長いリンクを避けるため説明だけ省く
      byId('sync-setup-link').hidden = !url
      if (url) byId('sync-setup-link').href = url
      byId('sync-sql').textContent = setupSql
    } else if (error) {
      state.textContent = missing
        ? '管理者による初期設定が必要です。今は手入力をお使いください。'
        : '連携状況を取得できません。通信を確認して開き直してください。'
    } else showStatus(data)
  }

  function open() {
    google.reset()
    clear()
    state.textContent = '連携状況を確認しています…'
    dialog.showModal()
    dialog.scrollTop = 0
    void check()
  }
  document.querySelectorAll('.open-sync').forEach(button => button.onclick = () => {
    open()
    void google.show()
  })
  byId('sync-close').onclick = () => dialog.close()
  dialog.onclose = () => {
    google.reset()
    clear()
  }
  byId('ios-choice').onclick = () => platform(false)
  byId('android-choice').onclick = () => platform(true)
  consent.onchange = () => { issue.disabled = !consent.checked }

  async function update(remove) {
    if (!remove && !consent.checked) return
    if (!revoke.hidden && !confirm(remove ? 'スマホからの送信を停止しますか？' : '古い連携キーは使えなくなります。再発行しますか？')) return
    const request = ++version
    issue.disabled = revoke.disabled = consent.disabled = true
    feedback.textContent = '処理中…'
    const { data, error } = await supabase.rpc(remove ? 'revoke_step_sync' : 'create_step_sync')
    if (request !== version) return
    consent.disabled = revoke.disabled = false
    issue.disabled = !consent.checked
    if (error) {
      feedback.textContent = '処理を確認できませんでした。連携画面を開き直してください。'
      return
    }
    clear()
    if (remove) {
      showStatus(null)
      state.textContent = '連携を解除しました。'
    } else {
      key = data  // 発行直後だけ、本人が自分のスマホにコピーできる
      byId('sync-options').hidden = byId('sync-issued').hidden = revoke.hidden = false
      byId('sync-permission').hidden = true
      state.textContent = 'ユーザーID ' + key.split('-')[0] + ' のキーを発行しました。下の手順で設定してください。'
    }
  }
  issue.onclick = () => update(false)
  revoke.onclick = () => update(true)

  async function copy(text, button) {  // クリップボードが使えない端末では手動でコピーできるようにする
    const request = version
    const field = byId('sync-value')
    field.hidden = true
    field.value = ''
    try {
      await navigator.clipboard.writeText(text)
      if (request !== version) return
      if (!button.dataset.label) button.dataset.label = button.textContent
      const label = button.dataset.label
      button.textContent = 'コピーしました'
      clearTimeout(button.restoreTimer)
      button.restoreTimer = setTimeout(() => {
        if (button.textContent === 'コピーしました') button.textContent = label
      }, 1600)
    } catch {
      if (request !== version || !dialog.open) {
        if (button.id === 'copy-sql') button.textContent = '下のSQLを選択してコピーしてください'
        return
      }
      field.hidden = false
      field.value = text
      field.focus()
      field.select()
      feedback.textContent = '選択した文字を長押ししてコピーしてください。'
    }
  }
  byId('copy-sql').onclick = event => copy(setupSql, event.currentTarget)
  byId('copy-key').onclick = event => copy(android ? JSON.stringify({ sync_key: key, apikey: publicKey }) : key, event.currentTarget)
  byId('copy-public').onclick = event => copy(publicKey, event.currentTarget)
  byId('copy-url').onclick = event => copy(new URL('/rest/v1/rpc/receive_step_total', projectUrl).href, event.currentTarget)

  return {
    checkAdmin: () => check(true),
    resume: userId => google.resume(userId, open),
    reset() {
      google.reset()
      dialog.close()
      clear()
      byId('sync-setup').hidden = true
    },
  }
}
