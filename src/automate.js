// 15分ごとの送信はAndroid上のAutomateが担当。サイトは本人の設定コードと受信状況を扱います。
const byId = id => document.getElementById(id)
const jst = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'short', timeStyle: 'short' })

export function automateSync(supabase, projectUrl, publicKey, onSaved, needsReceiver) {
  const state = byId('automate-state')
  const result = byId('automate-result')
  const issue = byId('automate-issue')
  const revoke = byId('automate-revoke')
  const check = byId('automate-check')
  const field = byId('automate-value')
  const copy = byId('automate-copy')
  const options = byId('automate-options')
  const setup = byId('automate-setup')
  const issued = byId('automate-issued')
  let code = ''
  let version = 0  // 連携画面を閉じた後に返った応答は使いません。
  let changing = false

  function busy(value) {
    issue.disabled = check.disabled = revoke.disabled = value
  }

  function reset() {  // 画面の切り替えやログアウトで専用コードを消します。
    version++
    code = field.value = state.textContent = ''
    options.hidden = field.hidden = issued.hidden = true
    setup.open = changing = false
    result.textContent = ''
    busy(false)
  }

  function display(info) {
    const active = info?.active
    let label = '未連携です。下の手順で設定してください。'
    if (active) {
      label = info.last_at
        ? '最終受信 ' + jst.format(new Date(info.last_at)) + '（日本時間）\n' + info.last_day + ' の記録 ' + info.step_count.toLocaleString('ja-JP') + '歩'
        : 'コード発行済み。歩数の受信を待っています。'
      if (info.protected_day) label += '　' + info.protected_day + ' は別の方法で取得した記録を維持しました。'
      label += '\n有効期限 ' + jst.format(new Date(info.expires_at))
    } else {
      if (info) label = '期限が切れています。コードを再発行してください。'
      code = field.value = ''
      field.hidden = issued.hidden = true
    }
    state.textContent = label
    if (options.hidden) byId('automate-install').open = !info
    options.hidden = false
    revoke.hidden = !info
    check.hidden = !active
    setup.open = !active || !!code
    byId('automate-start').hidden = !!code
    issue.textContent = info ? '同意して再発行・コピー' : '同意して設定コードをコピー'
    byId('automate-title').textContent = !active || code ? 'Automate の設定手順' : '設定手順・コードの再発行'
  }

  async function refresh(manual = false) {
    if (changing || byId('automate-panel').hidden || !byId('sync-dialog').open) return
    // 配布ファイルの送信先と違うプロジェクトでは、誤送信防止のため発行しません。
    if (new URL(projectUrl).origin !== 'https://cihujznpzlrvbalvnbqe.supabase.co' ||
      !/^(sb_publishable_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9._-]+)$/.test(publicKey)) {
      state.textContent = 'このサイトの接続設定では配布ファイルを使えません。管理者にご確認ください。'
      return
    }
    const request = ++version
    busy(true)
    if (options.hidden) state.textContent = '受信状況を確認しています…'
    const { data, error } = await supabase.rpc('automate_sync_status')
    if (request !== version) return
    busy(false)
    if (error) {
      state.textContent = needsReceiver(error) ? '管理者が「歩数連携の初期設定」を完了すると使えます。'
        : '受信状況を確認できません。通信を確認して開き直してください。'
      return
    }
    display(data)
    if (manual && data?.last_day) onSaved(data.last_day)  // 受け取った日をランキングでも表示
  }

  async function update(remove) {
    if (changing || (!remove && byId('automate-start').disabled)) return
    if (!revoke.hidden && !confirm(remove
      ? 'Automate からの送信を解除しますか？ 保存済みの歩数は残ります。'
      : '古いコードは無効になります。再発行後は Automate を STOP → START して新しいコードを貼り付けてください。再発行しますか？')) return
    const request = ++version
    changing = true
    busy(true)
    const { data, error } = await supabase.rpc(remove ? 'revoke_automate_sync' : 'create_automate_sync')
    if (request !== version) return
    reset()
    if (error || (!remove && !data)) {
      state.textContent = '処理結果を確認できません。連携画面を開き直してください。'
      return
    }
    if (remove) {
      display(null)
      state.textContent = '連携を解除しました。Automate 側でも STOP を押してください。'
    } else {
      // 送信用の秘密部分とAPIの公開キーを1回で貼り付けられるようまとめます。
      code = data + ':' + publicKey
      options.hidden = issued.hidden = false
      setup.open = true
      byId('automate-start').hidden = true
      revoke.hidden = check.hidden = false
      // 同意した操作に続けてコピーします。端末が自動コピーを拒否したときも再発行は不要です。
      byId('automate-install').open = false
      result.scrollIntoView({ block: 'center' })
      await Promise.all([copyCode(), refresh()])
    }
  }

  async function copyCode() {
    const current = code
    if (!current) return
    try {
      await navigator.clipboard.writeText(current)
      if (current !== code) return
      field.hidden = true
      field.value = ''
      result.textContent = 'コピーしました。Automate に貼り付けてください。'
    } catch {  // クリップボードが使えない場合だけ、手動コピー用の欄を表示します。
      if (current !== code) return
      field.hidden = false
      field.value = current
      field.focus()
      field.select()
      result.textContent = '自動コピーできませんでした。下のコードを長押ししてコピーしてください。'
    }
  }
  copy.onclick = copyCode
  issue.onclick = () => update(false)
  revoke.onclick = () => update(true)
  check.onclick = () => refresh(true)
  return { reset, refresh }
}
