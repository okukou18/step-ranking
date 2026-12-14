// 最後に操作した時刻を同じサイトのタブで共有します。通信や再読み込みだけでは延長しません。
const limit = 30 * 60 * 1000  // 無操作で30分経過すると自動ログアウト

export function idleTimer(expire) {
  let key, timer, lastAction
  const warning = document.getElementById('idle-warning')

  function stop() {  // 利用者が切り替わったときに監視も切り替える
    clearTimeout(timer)
    warning.hidden = true
    key = null
  }

  function check(action = false) {
    if (!key) return
    const now = Date.now()
    // ブラウザが保存を禁止している場合は、このタブを開いている間だけ時刻を覚えます。
    try { lastAction = Number(localStorage.getItem(key)) || lastAction } catch { /* 端末内の時刻を使用 */ }

    // スマホのスリープ中に期限を過ぎていた場合、最初のタップで期限を延ばさないようにします。
    if (lastAction && (now - lastAction >= limit || lastAction > now + 60000)) {
      stop()
      expire()
      return
    }
    if (action || !lastAction) {
      lastAction = now
      try { localStorage.setItem(key, String(now)) } catch { /* このタブだけで計測 */ }
    }
    const remaining = lastAction + limit - now
    warning.hidden = remaining > 60000  // 最後の1分だけお知らせ
    clearTimeout(timer)
    timer = setTimeout(() => check(), warning.hidden ? remaining - 60000 : remaining)
  }

  // タップ・キーボード・スクロールを利用者の操作として数えます。
  for (const event of ['pointerdown', 'keydown', 'input', 'wheel', 'touchmove', 'click']) {
    window.addEventListener(event, e => {
      // 「利用を続ける」を押し終わるまではボタンの下にあるリンクに触れないようにします。
      if (warning.contains(e.target) && e.type !== 'click') return
      if (e.isTrusted && !document.hidden) check(true)
    }, { capture: true, passive: true })
  }
  window.addEventListener('storage', event => { if (event.key === key) check() })
  window.addEventListener('pageshow', () => check())
  window.addEventListener('focus', () => check())
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check() })

  return {
    stop,
    start(id, fresh) {
      stop()
      key = 'step-last-action-' + id
      lastAction = 0
      // IDとパスワードを入力し直したときだけ、過去のタイマーをリセットします。
      if (fresh) {
        try { localStorage.removeItem(key) } catch { /* 保存できない場合はこのタブで開始 */ }
      }
      check(fresh)
      return Boolean(key)
    },
  }
}
