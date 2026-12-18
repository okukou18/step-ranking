import iphoneSql from '../supabase/migrations/20261218000200_iphone.sql?raw'  // iPhone当日分の受信と原本の配布
import { automateSync } from './automate.js'  // Androidの歩数を15分ごとに受け取る設定
import automateSql from '../supabase/migrations/20261218000100_automate.sql?raw'  // 管理者が初回に使うSQL
import { googleHealth } from './google-health.js'  // Androidからの許可と取得
import dialogHtml from './step-sync.html?raw'  // 利用者向けの設定画面と原本の作り方
import setupSql from '../supabase/migrations/20261215000100_step_sync.sql?raw'  // 初めて連携を使う場合の受信設定
import shortcutSql from '../supabase/migrations/20261215000300_shortcuts.sql?raw'  // 原本の共有と直接入力の停止

const byId = id => document.getElementById(id)
// iCloudのショートカットだけを開けるよう、読み書き両方でリンク先を限定します。
const validLink = url => typeof url === 'string' && /^https:\/\/www\.icloud\.com\/shortcuts\/[a-zA-Z0-9]{32}$/.test(url)
const needsReceiver = error => ['PGRST202', '42883'].includes(error?.code)
const needsSharing = error => ['PGRST204', '42703'].includes(error?.code)

export function stepSync(supabase, projectUrl, publicKey, editorUrl, onSaved) {
  // このHTMLは同梱した固定の説明文です。利用者の入力やキーはHTMLに混ぜません。
  document.body.insertAdjacentHTML('beforeend', dialogHtml)
  const dialog = byId('sync-dialog')
  const google = googleHealth(supabase, onSaved)
  const automate = automateSync(supabase, projectUrl, publicKey, onSaved, needsReceiver)
  const state = byId('sync-state')
  const issue = byId('sync-issue')
  const revoke = byId('sync-revoke')
  const consent = byId('sync-agree')
  const feedback = byId('sync-feedback')
  const check = byId('sync-check')
  const legacy = byId('legacy-revoke')
  const template = byId('shortcut-link')
  const form = byId('shortcut-form')
  const urlField = byId('shortcut-url')
  let version = 0  // 画面を閉じた後や別アカウントの応答を無視するための番号
  let checking = 0  // 確認中に再発行した場合は、古い確認結果を使いません。
  let key = ''  // 個人のキーは発行直後の画面だけで使います。
  let selected = /Android/i.test(navigator.userAgent) ? 'automate' : 'ios'
  let googleLoaded = false
  // 昨日用だけの環境でも引き続き利用できるよう、今日用の設定は別に読みます。
  const readToday = () => supabase.from('settings').select('today_shortcut_url').eq('id', true).single()
  const todayLink = byId('iphone-link')
  const readLink = () => supabase.from('settings').select('shortcut_url').eq('id', true).single()

  // AndroidではAutomateを先に表示。Googleの許可画面から戻ったときはGoogleを選びます。
  function platform(name) {
    if (selected === 'automate' && name !== selected) automate.reset()
    selected = name
    for (const [key, button, panel] of [
      ['ios', 'ios-choice', 'direct-link'],
      ['automate', 'automate-choice', 'automate-panel'],
      ['google', 'android-choice', 'google-panel'],
    ]) {
      byId(button).setAttribute('aria-pressed', String(name === key))
      byId(panel).hidden = name !== key
    }
    if (name === 'automate') void automate.refresh()
    if (name === 'google' && !googleLoaded) {
      googleLoaded = true
      void google.show()
    }
  }

  function forgetKey() {  // 画面やコピー用の欄からキーを消します。
    key = ''
    byId('sync-value').value = ''
    byId('sync-value').hidden = byId('sync-issued').hidden = true
    consent.checked = false
    issue.disabled = true
    feedback.textContent = ''
  }

  function reset() {  // ログアウト・画面移動・閉じる操作の後は、個人ごとの状態を持ち越しません。
    version++
    checking++
    automate.reset()
    google.reset()
    googleLoaded = false
    forgetKey()
    busy(false)
    state.textContent = byId('legacy-feedback').textContent = ''
    byId('sync-options').hidden = byId('legacy-key').hidden = true
    byId('sync-setup').hidden = byId('shortcut-setup').hidden = true
    byId('sync-sql-details').open = false
    byId('sql-copy-result').textContent = ''
    byId('sync-admin-error').textContent = byId('shortcut-status').textContent = ''
    urlField.value = ''
    form.querySelector('button').disabled = false
    byId('iphone-url').value = byId('iphone-status').textContent = ''
    byId('iphone-form').hidden = byId('iphone-run').hidden = todayLink.hidden = true
    byId('iphone-form').querySelector('button').disabled = false
    todayLink.removeAttribute('href')
    template.removeAttribute('href')
    template.hidden = true
    for (const element of dialog.querySelectorAll('details')) element.open = false
    dialog.close()
  }

  function showStatus(info) {  // キーの発行と、歩数が実際に届いたことを分けて表示します。
    let label = '未連携'
    if (info) {
      const end = new Date(info.expires_at).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' })
      label = info.active ? 'キー発行済み（期限 ' + end + '）' : '期限切れです。再発行してください。'
      // 最終受信の対象日と保存済みの歩数を表示。通信失敗時に古い結果と区別できます。
      if (info.last_day) {
        label += '　' + info.last_day + (info.saved ? ' の歩数を取り込みました。' : ' は記録済みです。')
        if (info.step_count != null) label += ' 保存値 ' + info.step_count.toLocaleString('ja-JP') + '歩'
        if (info.last_at) label += '　最終受信 ' + new Date(info.last_at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })
      } else if (info.active) label += '　受信を待っています。'
    }
    if (key && !info?.active) forgetKey()
    state.textContent = label
    byId('legacy-key').hidden = !info?.active
    revoke.hidden = byId('stop-info').hidden = !info
    byId('first-sync').hidden = !!info?.active
    byId('ios-guide').hidden = !info?.active
    byId('install-title').textContent = key ? '2　ショートカットを追加' : 'ショートカットの追加方法'
    byId('run-title').textContent = key ? '3　送信と確認' : '送信と確認'
    byId('sync-options').hidden = false
    byId('sync-permission').hidden = !!key
    issue.textContent = info ? '連携キーを再発行' : '連携キーを発行'
    byId('key-title').textContent = info ? 'キーを紛失した場合の再発行' : '1　連携キーを発行'
    // 連携済みの人には送信結果を先に見せ、再発行は下に移します。
    const permission = byId('sync-permission')
    if (info?.active && permission.previousElementSibling !== byId('ios-guide')) byId('ios-guide').after(permission)
    if (!info?.active && permission.previousElementSibling) byId('sync-options').prepend(permission)
  }

  function busy(value) {  // 発行と解除を同時に押せないようにします。
    revoke.disabled = legacy.disabled = consent.disabled = check.disabled = value
    issue.disabled = value || !consent.checked
  }

  async function refresh(manualCheck = false) {  // 画面に戻ったときにも、発行したキーを消さずに受信結果を確認
    if (!dialog.open || consent.disabled) return
    const request = ++checking
    check.disabled = true
    const { data, error } = await supabase.rpc('step_sync_status')
    if (request !== checking) return
    check.disabled = false
    if (error) {
      state.textContent = needsReceiver(error) ? '管理者による受信設定を待っています。'
        : '連携状況を取得できません。通信を確認して開き直してください。'
      if (manualCheck) feedback.textContent = state.textContent
      return
    }
    showStatus(data)
    if (manualCheck) {
      feedback.textContent = ''
      if (data?.last_day) onSaved(data.last_day)
      state.scrollIntoView({ block: 'center' })
    }
  }

  async function loadTemplate() {  // 原本が未登録でもショートカットを自分で設定できます。
    const request = version
    const [{ data, error }, current] = await Promise.all([readLink(), readToday()])
    if (request !== version) return
    byId('iphone-run').hidden = !!current.error
    byId('iphone-mode').textContent = current.error
      ? '昨日用が使えます。今日用は管理者の受信設定後に利用できます。'
      : 'ヘルスケアから今日の累計を送信できます。翌朝は昨日用で夜の分も反映できます。'
    if (validLink(current.data?.today_shortcut_url)) {
      todayLink.href = current.data.today_shortcut_url
      todayLink.hidden = false
    }
    if (validLink(data?.shortcut_url)) {
      template.href = data.shortcut_url
      template.hidden = false
    } else if (todayLink.hidden) {
      byId('no-template').hidden = false
      byId('no-template').textContent = error && !needsSharing(error)
        ? 'リンクを読み込めません。通信を確認し、開き直してください。'
        : '共有リンクはまだありません。管理者に確認するか、下の作り方で準備できます。'
    }
  }

  function open(returning = false) {
    // Googleから戻った場合は、認可の結果を受け取る処理が状態確認を担当します。
    googleLoaded = returning
    byId('no-template').hidden = true
    state.textContent = '連携状況を確認しています…'
    dialog.showModal()
    platform(returning ? 'google' : selected)
    dialog.scrollTop = 0
    void refresh()
    void loadTemplate()
  }
  document.querySelectorAll('.open-sync').forEach(button => button.onclick = () => open())
  byId('sync-close').onclick = () => dialog.close()
  // 直接閉じた場合だけ状態を消します。画面移動直後に届いた古いclose通知は無視します。
  dialog.onclose = () => { if (!dialog.open && !byId('dashboard').hidden) reset() }
  byId('ios-choice').onclick = () => platform('ios')
  byId('android-choice').onclick = () => platform('google')
  byId('automate-choice').onclick = () => platform('automate')
  consent.onchange = () => { issue.disabled = !consent.checked }
  check.onclick = () => refresh(true)

  async function update(remove) {  // 旧Androidアプリも同じキーを使うため、両方の画面に解除ボタンがあります。
    if (!remove && !consent.checked) return
    if (!revoke.hidden && !confirm(remove ? 'ショートカットと旧アプリからの送信を停止しますか？ 過去の歩数は残ります。' : '古いキーでの送信は停止します。再発行しますか？')) return
    const request = ++checking
    busy(true)
    const message = selected === 'google' ? byId('legacy-feedback') : feedback
    message.textContent = '処理中…'
    const { data, error } = await supabase.rpc(remove ? 'revoke_step_sync' : 'create_step_sync')
    if (request !== checking) return
    busy(false)
    if (error || (!remove && !data)) {
      message.textContent = '処理を確認できませんでした。連携画面を開き直してください。'
      return
    }
    forgetKey()
    if (remove) {
      showStatus(null)
      state.textContent = message.textContent = '連携キーを無効にしました。'
    } else {
      key = data  // このキーは共有リンク、端末の保存領域、ログには含めません。
      byId('sync-issued').hidden = revoke.hidden = byId('legacy-key').hidden = false
      byId('ios-guide').hidden = byId('stop-info').hidden = false
      byId('install-title').textContent = '2　ショートカットを追加'
      byId('run-title').textContent = '3　送信と確認'
      byId('sync-permission').hidden = true
      byId('install-guide').open = true
      state.textContent = 'ユーザーID ' + key.split('-')[0] + ' のキーを発行しました。'
      byId('legacy-feedback').textContent = ''
    }
  }
  issue.onclick = () => update(false)
  revoke.onclick = legacy.onclick = () => update(true)

  // 初期設定が足りない場合だけ該当するSQLを表示。既存の連携を作り直さずに更新できます。
  async function checkAdmin() {
    const request = version
    const [receiver, sharing, mobile, iphone] = await Promise.all([
      supabase.rpc('step_sync_status'), readLink(), supabase.rpc('automate_sync_status'), readToday(),
    ])
    if (request !== version) return
    const sql = [needsReceiver(receiver.error) && setupSql, needsSharing(sharing.error) && shortcutSql,
      needsReceiver(mobile.error) && automateSql, needsSharing(iphone.error) && iphoneSql].filter(Boolean).join('\n')
    byId('sync-setup').hidden = !sql
    if (sql) {
      const url = editorUrl(sql.replace(/^\s*--.*$/gm, ''))  // 長いリンクを避けるため説明だけ省略
      byId('sync-setup-link').hidden = !url
      if (url) byId('sync-setup-link').href = url
      // SQL本体を含まない短いURLも用意し、長いリンクを扱えないブラウザに対応します。
      byId('sync-editor').hidden = !url
      if (url) byId('sync-editor').href = url.split('?')[0]
      if (byId('sync-sql').value !== sql) byId('sql-copy-result').textContent = ''
      byId('sync-sql').value = sql
    }
    if (!iphone.error && byId('iphone-form').hidden) {
      byId('iphone-url').value = iphone.data.today_shortcut_url ?? ''
      byId('iphone-form').hidden = false
    }
    if ((iphone.error && !needsSharing(iphone.error)) || (mobile.error && !needsReceiver(mobile.error)) || (receiver.error && !needsReceiver(receiver.error)) || (sharing.error && !needsSharing(sharing.error))) {
      byId('sync-admin-error').textContent = '歩数連携の設定が確認できません。ページを更新してください。'
    }
    if (!receiver.error && !sharing.error && byId('shortcut-setup').hidden) {
      urlField.value = sharing.data.shortcut_url ?? ''
      byId('shortcut-setup').hidden = false
    }
  }

  // 今日用と昨日用の共有リンクは個別に保存し、編集権限はSupabaseでも確認します。
  form.onsubmit = event => saveTemplate(event, 'shortcut', 'shortcut_url')
  byId('iphone-form').onsubmit = event => saveTemplate(event, 'iphone', 'today_shortcut_url')
  async function saveTemplate(event, prefix, column) {
    event.preventDefault()
    const message = byId(prefix + '-status')
    const submit = event.currentTarget.querySelector('button')
    if (byId('admin').hidden || submit.disabled) return
    const link = byId(prefix + '-url').value.trim()
    if (link && !validLink(link)) {
      message.textContent = '「iCloudリンクをコピー」で取得したショートカットのURLを貼ってください。'
      return
    }
    const request = version
    submit.disabled = true
    message.textContent = '保存中…'
    const { error } = await supabase.from('settings').update({ [column]: link || null })
      .eq('id', true).select(column).single()
    if (request !== version) return
    submit.disabled = false
    message.textContent = error ? '保存できませんでした。権限と通信を確認してください。'
      : link ? '共有リンクを保存しました。' : '配布を停止しました。'
  }

  async function copy(text, button, field) {  // コピーできない端末では文字を選択して表示します。
    const request = version
    if (!text) return
    if (field) field.hidden = true
    const label = button.textContent
    button.disabled = true
    try {
      await navigator.clipboard.writeText(text)
      button.textContent = 'コピーしました'
    } catch {
      if (request !== version || (button.id === 'copy-key' && text !== key)) return
      if (field) {
        field.hidden = false
        field.value = text
        field.focus()
        field.select()
      }
      button.textContent = '下の文字を選択してコピーしてください'
    } finally {
      setTimeout(() => { button.textContent = label; button.disabled = false }, 1800)
    }
  }
  // コピーの結果と次の操作を画面に残します。拒否時には全文を選択して表示します。
  byId('copy-sql').onclick = async () => {
    const field = byId('sync-sql')
    const message = byId('sql-copy-result')
    const sql = field.value
    const request = version
    if (!sql) return
    message.textContent = 'コピーしています…'
    try {
      await navigator.clipboard.writeText(sql)
      if (request === version && sql === field.value) message.textContent = 'コピーしました。次は②を押してください。'
    } catch {
      if (request !== version || sql !== field.value) return
      byId('sync-sql-details').open = true
      field.focus()
      field.select()
      message.textContent = '自動コピーができません。選択したSQLを長押しして「コピー」、または Ctrl+C を押してください。'
    }
  }
  byId('copy-key').onclick = event => copy(key, event.currentTarget, byId('sync-value'))

  // 作り方を2か所に表示。原本に使う公開情報と、個人の連携キーは別々に扱います。
  const endpoint = new URL('/rest/v1/rpc/receive_step_total', projectUrl)
  dialog.querySelector('.sync-host').textContent = endpoint.host
  for (const id of ['participant-recipe', 'admin-recipe']) {
    const target = byId(id)
    target.append(byId('recipe').content.cloneNode(true))
    const field = target.querySelector('textarea')
    target.querySelector('.copy-url').onclick = event => copy(endpoint.href, event.currentTarget, field)
    target.querySelector('.copy-public').onclick = event => copy(publicKey, event.currentTarget, field)
  }

  return {
    checkAdmin, reset,
    refresh: () => selected === 'automate' ? automate.refresh() : refresh(),
    resume: userId => google.resume(userId, () => open(true)),  // Googleから戻った端末ではAndroid側を表示
  }
}
