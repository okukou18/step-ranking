import { createClient } from '@supabase/supabase-js'  // Supabaseと通信するための道具
import { idleTimer } from './idle.js'  // 無操作時間の計測
import { stepSync } from './step-sync.js'  // スマホからの歩数連携
import './style.css'  // 画面の配色や配置を読み込む
import { dailyRate, renderStepHistory } from './step-chart.js'  // 達成率の計算とグラフの描画
// 管理画面の初期設定で表示するSQL（データベースへの指示書）を、文字として読み込みます。
import participantManagementSql from '../supabase/migrations/20261211000100_admin_participants.sql?raw'
// Excel出力と訪問記録の設定用
import reportSql from '../supabase/migrations/20261213000100_step_reports.sql?raw'

const byId = (id) => document.getElementById(id)  // index.htmlの同じidを持つ部品を探す
const number = new Intl.NumberFormat('ja-JP')  // 10000を「10,000」のように桁区切りで表示
// 今日を日本時間の「年-月-日」で表す
const tokyoDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' })
// 「2026年12月」のような見出しに使う
const monthFormat = new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: 'long', timeZone: 'UTC' })
const adminMemberPath = '#admin/member/'  // 末尾にユーザーIDを付けると個人の記録が開く
const dateField = byId('date')  // 利用者が選んだ記録日
const stepsForm = byId('steps-form')  // 歩数の入力欄と保存ボタンをまとめた部分
const stepsButton = stepsForm.querySelector('button')  // 「歩数を保存」ボタン
const authForm = byId('auth-form')  // ログインと新規登録で共用する入力欄
const countField = stepsForm.elements.count  // 入力した歩数を読み取る場所

const projectUrl = import.meta.env.VITE_SUPABASE_URL  // 接続先のURL
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY  // ブラウザで使える公開キー
// 両方の設定がある場合に接続を準備
const supabase = projectUrl && publishableKey ? createClient(projectUrl, publishableKey) : null

const sync = supabase && stepSync(supabase, projectUrl, publishableKey, supabaseSqlEditorUrl, () => {
  // 入力途中の歩数は消さず、保存の確認ができたときだけ合計やグラフを読み直します。
  if (user && !byId('dashboard').hidden && !savingSteps && !editingSteps) void render()
})
const idle = idleTimer(() => void timeoutLogout())
let signingIn = false  // パスワードを入力したログインと、ページ再読み込みによる復帰を区別する
let timedOut = false  // 自動ログアウト処理中に古いログイン情報を復元しない
let user  // ログインしている本人の情報
let authRequest = 0  // アカウントが変わった後に古い応答を無視するための番号
let isAdmin = false  // 管理者と確認できたときだけtrueになる
let signup = false  // trueなら新規登録、falseならログイン
let registrationId  // 同じ登録の再送かどうかを見分ける番号
let screenRequest = 0  // 日付や画面を切り替えるたびに増える読み込み番号
let editingSteps = false  // 手入力中の内容を自動取得で消さないための印
let savingSteps = false  // 保存ボタンの連打による二重送信を防ぐ
let loadedDay = null  // 歩数の読み込みが終わった日付
let memberMonth = null  // 管理者が確認している年月
let viewedMember = null  // 詳細画面で開いている参加者
let deletingMember = false  // 削除の処理中かどうか
let visit  // 誰の何日分の訪問を送ったか覚えておく
let visitRequest = 0  // 最後に選んだ確認日の結果だけを表示するための番号
let exportingSteps = false  // Excelを作成中かどうか

// 保存の結果やエラーを、指定した場所に表示します。
function status(id, message = '', error = false) {
  const node = byId(id)
  node.textContent = message  // 画面に見せるメッセージ
  node.classList.toggle('error', error)  // エラーなら文字を赤くする
  if (id === 'notice') node.hidden = !message  // お知らせが空のときは枠も隠す
}

function today() {
  return tokyoDate.format(new Date())  // 日本時間の今日を返す
}

function yesterday() {
  const date = new Date(today() + 'T00:00:00Z')  // 今日の日付を使って日数を計算する準備
  date.setUTCDate(date.getUTCDate() - 1)  // 月初や年初でも正しい前日に戻る
  return date.toISOString().slice(0, 10)  // 時刻を除き、日付の10文字だけを返す
}

// 名前や歩数を載せる部品を作ります。例として「li」は順位表の1行です。
function rowText(tag, value, className) {
  const element = document.createElement(tag)
  element.textContent = value  // 名前に記号があっても文字として表示
  if (className) element.className = className  // style.cssにある見た目の指定を適用
  return element
}

function result({ data, error }) {  // Supabaseから届いた結果を確認
  if (error) throw error  // 失敗したら処理を止め、呼び出し元のエラー対応に移る
  return data  // 成功したら必要なデータを渡す
}

// SupabaseのSQL入力画面を開くリンクを作ります。実行には管理アカウントでの操作が必要です。
function supabaseSqlEditorUrl(sql) {
  // 接続先のURLからプロジェクトを識別する文字列を取り出す
  const projectRef = new URL(projectUrl).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1]
  if (!projectRef) return null  // リンクを作れないときは画面にあるSQLを使う
  const url = new URL('https://supabase.com/dashboard/project/' + projectRef + '/sql/new')
  url.searchParams.set('content', sql)  // 開いたときにSQLが入力済みになるようにする
  url.searchParams.set('skip', 'true')
  return url.href
}

function updateDateButtons() {  // 選択した日付に合わせてボタンの見た目も更新
  dateField.max = today()  // 明日以降は入力できないようにする
  byId('today').setAttribute('aria-pressed', String(dateField.value === today()))
  byId('yesterday').setAttribute('aria-pressed', String(dateField.value === yesterday()))
}

function updateStepsForm() {  // 入力欄と保存ボタンの使える状態をそろえる
  // 別の日を読み込み中、または保存中なら操作を止める
  const unavailable = loadedDay !== dateField.value || savingSteps
  stepsButton.disabled = unavailable
  countField.disabled = unavailable
}

// チームの順位はSupabaseの「team_ranking」で決まります。ここでは受け取った順に表示します。
function renderRanking(teams, ownTeam) {
  const rows = teams.map((team) => {  // チームごとに1行ずつ作る
    const row = document.createElement('li')
    const mine = team.team_id === ownTeam  // 自分の所属チームかどうかを番号で判定
    if (mine) row.classList.add('mine')  // 該当する行の背景に色を付ける
    const label = rowText('span', team.team_name, 'team-name')
    // 合計に含まれた人数と、自分の所属チームの目印を付けます。
    label.append(rowText('small', (mine ? '自分のチーム · ' : '') + number.format(team.recorded_members) + '人が記録', 'team-detail'))
    // 左から順位、チーム名、合計歩数を並べます。
    row.append(rowText('span', team.team_rank + '位', 'rank'), label, rowText('strong', number.format(team.total_steps) + ' 歩'))
    return row
  })
  byId('ranking-list').replaceChildren(...rows)  // 別の日の順位が混ざらないよう一覧を入れ替える
  const empty = byId('ranking-empty')
  empty.textContent = 'チームはまだ登録されていません。'
  empty.hidden = rows.length > 0  // 1チームでもあれば「未登録」の案内を隠す
}

// 自分の記録を読み、選択した月の合計と、記録を始めてからの累計を別々に求めます。
async function loadStepTotals(request, userId, day) {
  const month = day.slice(0, 7)  // 「2026-12-14」なら「2026-12」
  byId('step-month-label').textContent = month
    ? monthFormat.format(new Date(day + 'T00:00:00Z')) + 'の合計'
    : '選択月の合計'
  byId('step-month-total').textContent = '—'  // 読み込み中は前の月の数値を隠す
  byId('step-cumulative-total').textContent = '—'
  status('step-totals-status')

  let lastDay  // 前回の読み込みで最後に取得した日付
  const monthRecords = []  // 月合計とグラフの両方に使う記録
  let cumulativeTotal = 0  // 全期間の歩数をここに足していく
  try {
    while (true) {
      // 歩数の表から日付と歩数を取得
      let query = supabase.from('steps').select('day,step_count', { count: 'exact' })
        .eq('user_id', userId).order('day').limit(500)  // 本人の記録だけを古い順に最大500件ずつ読む
      if (lastDay) query = query.gt('day', lastDay)  // 次は前回の最終日の翌日以降を読む

      const response = await query
      if (request !== screenRequest) return  // 日付を選び直した場合は古い結果を表示しない
      const entries = result(response)
      for (const entry of entries) {
        cumulativeTotal += entry.step_count  // どの月の記録も累計には含める
        if (entry.day.startsWith(month + '-')) monthRecords.push(entry)  // 選択月に限ってグラフ用にも残す
      }
      if (!entries.length || entries.length === response.count) break  // 残りをすべて取得できたら終了
      lastDay = entries.at(-1).day
    }

    // 選択月の歩数を0から順番に足し合わせる
    const monthTotal = monthRecords.reduce((sum, entry) => sum + entry.step_count, 0)
    byId('step-month-total').textContent = month ? number.format(monthTotal) + ' 歩' : '—'
    byId('step-cumulative-total').textContent = number.format(cumulativeTotal) + ' 歩'
    return monthRecords  // 取得済みの記録をグラフで再利用
  } catch {
    if (request === screenRequest) status('step-totals-status', '歩数の合計を読み込めませんでした。', true)
  }
}

// 利用者のダッシュボード。ログイン直後、記録日を変えたとき、歩数を保存した後に呼び出します。
async function loadDashboard(request) {
  updateDateButtons()
  editingSteps = false
  loadedDay = null  // 読み込みが終わるまで誤った日付での保存を防ぐ
  updateStepsForm()
  // 前に選んだ日の歩数・達成度・順位をいったん消す
  countField.value = ''
  byId('percent').textContent = '—'
  byId('progress').value = 0
  byId('goal-ring').style.setProperty('--filled', '0%')
  byId('day-total').textContent = '—'
  byId('day-unit').hidden = true
  byId('day-caption').textContent = dateField.value === today() ? '今日の歩数'
    : dateField.value === yesterday() ? '昨日の歩数' : '選択日の歩数'
  for (const id of ['greeting', 'account-number', 'my-team', 'goal-label', 'step-summary']) byId(id).textContent = ''
  byId('ranking-list').replaceChildren()
  byId('ranking-empty').hidden = true
  const day = dateField.value  // 集計の基準となる日付
  const validDay = dateField.validity.valid  // 空欄や未来の日付を確認
  const userId = user.id  // Supabaseが本人を識別する内部ID
  byId('my-trend').hidden = true
  const totals = loadStepTotals(request, userId, validDay ? day : '')  // 合計の計算を先に開始しておく
  byId('ranking-date').textContent = day
  if (!validDay) return

  // 表示に必要な4種類のデータを同時に問い合わせます。
  const [profile, settings, entry, teams] = (await Promise.all([
    // 本人の表示名、所属とユーザーID
    supabase.from('profiles').select('display_name,team_id,user_number').eq('id', userId).single(),
    supabase.from('settings').select('daily_goal').eq('id', true).single(),  // 全員共通の一日目標
    // 選択した日の自分の歩数。未入力なら記録はなし
    supabase.from('steps').select('step_count').eq('user_id', userId).eq('day', day).maybeSingle(),
    supabase.rpc('team_ranking', { selected_day: day }),  // 選択日の全チームの順位
  ])).map(result)
  if (request !== screenRequest) return

  byId('greeting').textContent = profile.display_name + ' さん'
  byId('account-number').textContent = 'ユーザーID ' + profile.user_number
  const ownTeam = teams.find((team) => team.team_id === profile.team_id)  // 順位表の中から自分のチームを探す
  byId('my-team').textContent = ownTeam ? ownTeam.team_name + ' · ' + ownTeam.team_rank + '位' : 'チーム未所属'
  const percentage = dailyRate(entry?.step_count ?? 0, settings.daily_goal)  // 達成率の計算はstep-chart.jsにある
  byId('percent').textContent = entry ? number.format(percentage) : '—'  // 0歩は0％、未入力は「—」
  byId('progress').value = Math.min(100, percentage)  // 目標を超えた場合も棒は100％まで伸ばす
  // 目標の円と、選んだ日の歩数。未記録と0歩を区別します。
  byId('goal-ring').style.setProperty('--filled', byId('progress').value + '%')
  byId('goal-ring').classList.toggle('long-number', percentage >= 1000)
  byId('day-total').textContent = entry ? number.format(entry.step_count) : '未記録'
  byId('day-total').classList.toggle('compact', !entry || entry.step_count >= 100000)
  byId('day-unit').hidden = !entry
  byId('goal-label').textContent = '目標 ' + number.format(settings.daily_goal) + ' 歩'
  byId('step-summary').textContent = entry ? number.format(entry.step_count) + ' 歩を記録済み' : 'この日の記録はまだありません。'
  countField.value = entry?.step_count ?? ''  // 記録済みなら修正できるように入力欄に戻す
  loadedDay = day  // この日付なら保存してよいと印を付ける
  updateStepsForm()
  renderRanking(teams, profile.team_id)  // 画面に順位表を表示

  // グラフの完成を待たずに歩数を入力できます。月の記録がそろったらグラフと日別の表を表示します。
  void totals.then(records => {
    if (request !== screenRequest || !records) return
    byId('trend-month').textContent = monthFormat.format(new Date(day + 'T00:00:00Z'))
    renderStepHistory(byId('my-step-chart'), byId('my-step-records'), records, settings.daily_goal)
    byId('my-history').hidden = !records.length  // 記録がない月は詳細を開くボタンを隠す
    byId('my-trend').hidden = false
  })
}

// チーム追加・所属変更・目標変更に共通する処理です。保存中はボタンを押せないようにします。
async function adminAction(form, action, message, refresh = false) {
  const button = form.querySelector('button')
  const adminId = user?.id
  if (!isAdmin || !adminId || button.disabled) return  // 管理者のログインと二重送信を確認
  button.disabled = true
  status('admin-status')
  try {
    result(await action())  // ボタンごとに指定された保存を実行
    if (user?.id !== adminId || location.hash !== '#admin') return  // 保存中にアカウントや画面が変わったら終了
    if (refresh) await render()  // 一覧の作り直しが必要なときだけ再表示
    status('admin-status', message)
  } catch {
    if (user?.id === adminId && location.hash === '#admin') {
      status('admin-status', '保存できませんでした。入力内容や権限を確認してください。', true)
    }
  } finally {
    button.disabled = false  // 成功しても失敗してもボタンを押せる状態に戻す
  }
}

// 管理画面の参加者一覧で、1人分の名前・訪問状況・チーム選択欄を作ります。
function renderMember(profile, teams) {
  const form = document.createElement('form')
  form.className = 'member'
  const name = rowText('a', profile.display_name + ' · ユーザーID ' + profile.user_number, 'member-name')
  name.href = adminMemberPath + profile.user_number  // 名前を押したときの移動先
  const identity = rowText('div', '', 'member-identity')
  const visitInfo = rowText('div', '', 'member-visit')
  visitInfo.dataset.visitNumber = profile.user_number  // 後で訪問記録を同じ人の行に表示するための番号
  identity.append(name, visitInfo)
  const select = document.createElement('select')
  select.setAttribute('aria-label', profile.display_name + ' のチーム')
  select.add(new Option('未所属', ''))  // チームが決まっていない人の選択肢
  for (const team of teams) select.add(new Option(team.name, team.id))
  select.value = profile.team_id ?? ''  // 最初は現在の所属を表示
  const button = rowText('button', '保存', 'primary')
  button.type = 'submit'
  form.append(identity, select, button)
  form.addEventListener('submit', (event) => {
    event.preventDefault()  // ページを再読み込みせずに保存する
    const teamId = select.value ? Number(select.value) : null  // 「未所属」ならチーム番号を空にする
    // この行の参加者だけを対象に、所属チームの番号を更新します。
    void adminAction(form, () => supabase.from('profiles').update({ team_id: teamId }).eq('id', profile.id).select('id').single(), 'チームの割り当てを保存しました。')
  })
  return form
}

// 訪問記録は歩数入力と独立しています。歩数を保存せずに画面を開いた人も対象です。
function recordVisit() {
  if (!user || document.hidden) return  // ログイン中に画面が手前にあるときだけ記録
  const key = user.id + '/' + today()  // 本人の内部IDと今日の日付を組み合わせる
  if (visit?.key === key) return visit.pending  // 同じ日の送信済み・送信中の処理を再利用
  // 訪問日はSupabase側でも日本時間で決めます。初期設定の前でもログインや歩数入力を続けられます。
  const pending = supabase.rpc('record_step_visit').then(({ error }) => {
    if (error && visit?.pending === pending) visit = null  // 送信に失敗したら次回やり直せるようにする
    return error
  })
  visit = { key, pending }
  return pending
}

function showReportSetup() {  // Excel出力と訪問記録の初期設定を案内
  const link = byId('report-setup-link')
  const editorUrl = supabaseSqlEditorUrl(reportSql)  // 設定用SQLを入れたリンクを用意
  link.hidden = !editorUrl
  if (editorUrl) link.href = editorUrl
  byId('report-setup-sql').textContent = reportSql  // リンクが使えないときにコピーできるよう全文を載せる
  byId('report-setup').hidden = false
  byId('jump-export').hidden = byId('step-export').hidden = true  // 設定が必要な間は出力欄と訪問確認欄を隠す
  byId('visit-panel').hidden = true
}

// 参加者一覧と訪問一覧は人数が多くても全員分を読めるよう、番号順に分けて取得します。
async function loadParticipantRows(makeQuery, current) {
  const rows = []
  while (current()) {  // まだ同じ画面を開いている間だけ続ける
    const last = rows.at(-1)?.user_number
    const query = makeQuery().order('user_number').limit(500)  // 小さい番号から最大500人ずつ
    if (last) query.gt('user_number', last)  // 前回の最後の人より後の番号に絞る
    const response = await query
    const page = result(response)
    if (!page.length) break
    // 同じ人を繰り返し読み込まないよう、番号が進んだか確認します。
    if (last && page[0].user_number <= last) throw new Error('Participant page did not advance')
    rows.push(...page)  // 今回取得した分を一覧の末尾に追加
    if (page.length === response.count) break
  }
  return rows
}

// 管理画面の「訪問の確認日」を変えたとき、各参加者の訪問の有無と最終訪問日を表示します。
async function loadVisits() {
  if (!isAdmin || location.hash !== '#admin') return  // 管理画面を開いている管理者だけが対象
  const request = screenRequest
  const sequence = ++visitRequest
  // 画面と日付の両方が最新か確認する
  const current = () => request === screenRequest && sequence === visitRequest
  const date = byId('visit-date')
  // 名前の下にある訪問記録の表示欄を集める
  const labels = byId('members').querySelectorAll('[data-visit-number]')
  for (const label of labels) label.replaceChildren()
  date.max = today()  // 訪問の確認は今日まで
  if (!date.validity.valid) {
    status('visit-status', '今日までの日付を選んでください。', true)
    return
  }
  const day = date.value
  status('visit-status', '訪問記録を確認中…')
  try {
    const visitError = await recordVisit()  // 管理者自身の訪問も反映してから一覧を取得
    if (!current()) return
    // PGRST202は必要な処理がSupabaseに見つからないときの番号
    if (visitError?.code === 'PGRST202') return showReportSetup()
    const rows = await loadParticipantRows(
      // 指定した日の訪問の有無と、全期間で最後に訪問した日を問い合わせます。
      () => supabase.rpc('get_step_visits', { selected_day: day }, { count: 'exact' }), current,
    )
    if (!current()) return
    // ユーザーIDからその人の記録を探せるようにする
    const visits = new Map(rows.map(row => [row.user_number, row]))
    let count = 0
    for (const label of labels) {
      const info = visits.get(Number(label.dataset.visitNumber))
      if (info?.visited) count++  // 指定日に訪問した人数を数える
      label.append(rowText('span', info?.visited ? '訪問あり' : '訪問記録なし', info?.visited ? 'visited' : ''))
      // 最終訪問日は確認日より新しい場合もある
      if (info) label.append(rowText('span', '最終訪問 ' + info.last_visit))
    }
    status('visit-status', number.format(labels.length) + '人中 ' + number.format(count) + '人が訪問')
  } catch (error) {
    if (!current()) return
    if (error.code === 'PGRST202') return showReportSetup()
    status('visit-status', '訪問記録を読み込めませんでした。再読み込みしてください。', true)
  }
}

// 管理画面の「Excelで出力」ボタンから、指定期間の歩数をまとめて保存します。
async function exportSteps(event) {
  event.preventDefault()
  const form = event.currentTarget
  // 管理者権限、二重送信、入力内容を確認
  if (!isAdmin || location.hash !== '#admin' || exportingSteps || !form.reportValidity()) return
  const start = form.elements.start.value  // 空欄なら最初の記録から
  const end = form.elements.end.value  // 終了日当日も集計に含む
  if (start && start > end) {  // 開始日と終了日が逆なら中止
    status('export-status', '終了日は開始日以降を選んでください。', true)
    return
  }
  const request = screenRequest
  exportingSteps = true
  for (const element of form.elements) element.disabled = true  // 出力中は対象期間を変更できないようにする
  status('export-status', '歩数データを取得中…')
  try {
    const records = []
    while (true) {
      const last = records.at(-1)
      // データベースの「get_step_export」で、実際に入力された記録だけを読み込みます。
      const response = await supabase.rpc('get_step_export', {
        start_day: start || null, end_day: end,
        // 前回の最後の人と日付を伝えて続きを取得
        after_user: last?.user_number ?? null, after_day: last?.day ?? null,
      }).order('user_number').order('day')
      if (request !== screenRequest) return
      const page = result(response)
      if (!page.length) break
      // 重複した行を取り込まないよう、ユーザーIDと日付の順番を確認します。
      if (last && (page[0].user_number < last.user_number ||
        (page[0].user_number === last.user_number && page[0].day <= last.day))) {
        throw new Error('Export page did not advance')
      }
      records.push(...page)
      if (records.length > 1_048_575) {  // Excelの最大行数から見出し1行を引いた上限
        status('export-status', 'Excelの行数の上限を超えました。期間を短くしてください。', true)
        return
      }
    }
    if (!records.length) {  // 記録がない場合は空のファイルを作らずに案内
      status('export-status', '指定した期間に歩数の記録はありません。')
      return
    }
    status('export-status', 'Excelファイルを作成中…')
    const { stepWorkbook } = await import('./step-export.js')  // Excel作成の道具は出力時だけ読み込む
    const blob = await stepWorkbook(records)  // 表の列や書式はstep-export.jsで決める
    if (request !== screenRequest) return  // 画面を離れたらダウンロードを中止
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)  // このブラウザ内でだけ使える一時リンクを作る
    link.download = '歩数_' + (start || '最初') + '_' + end + '.xlsx'  // 対象期間をファイル名に入れる
    document.body.append(link)
    link.click()  // ファイルのダウンロードを開始
    link.remove()
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)  // 1分後に一時リンクを解放
    status('export-status', number.format(records.length) + '件を出力しました。')
  } catch (error) {
    if (request !== screenRequest) return
    if (error.code === 'PGRST202') return showReportSetup()
    status('export-status', 'Excelファイルを作成できませんでした。再度お試しください。', true)
  } finally {
    exportingSteps = false
    for (const element of form.elements) element.disabled = false
  }
}

// 管理画面を開いたときに、Excel出力・訪問確認・共通目標・参加者一覧を準備します。
async function loadAdmin(request) {
  void sync.checkAdmin()  // 連携の準備状況を、ほかの管理機能と独立して確認
  const members = byId('members')
  members.replaceChildren()
  byId('report-setup').hidden = true
  byId('jump-export').hidden = byId('step-export').hidden = false
  byId('visit-panel').hidden = false
  status('export-status')
  status('visit-status')
  const { start, end } = byId('export-form').elements
  start.max = end.max = today()  // 未来の日付を選べないようにする
  if (!end.value) end.value = today()  // 終了日の初期値は今日
  if (!byId('visit-date').value) byId('visit-date').value = today()  // 訪問の確認日も最初は今日
  const goalInput = byId('goal-form').elements.goal
  goalInput.form.querySelector('button').disabled = true
  const [teams, profiles, settings] = await Promise.all([  // チーム一覧、参加者一覧、現在の目標を同時に取得
    supabase.from('teams').select('id,name').order('name').then(result),
    loadParticipantRows(
      // 参加者の番号と表示名、現在のチームを読み込む
      () => supabase.from('profiles').select('id,display_name,team_id,user_number', { count: 'exact' }),
      () => request === screenRequest,
    ),
    supabase.from('settings').select('daily_goal').eq('id', true).single().then(result),
  ])
  if (request !== screenRequest) return
  goalInput.value = settings.daily_goal  // 目標を変更する欄に今の設定値を入れる
  goalInput.form.querySelector('button').disabled = false
  // 参加者ごとに「renderMember」で1行ずつ作ります。
  members.replaceChildren(...(profiles.length ? profiles.map((profile) => renderMember(profile, teams)) : [rowText('p', '参加者はまだいません。', 'muted')]))
  void loadVisits()  // 一覧ができたら名前の下に訪問状況を表示
}

// 管理者が開いた1人分の記録を、選択した月だけに絞って表示します。
function renderAdminMember(participant, goal) {
  const { records, month, earliest_month: earliestMonth } = participant
  const total = records.reduce((sum, entry) => sum + entry.step_count, 0)  // 記録日の歩数を全て足す
  // 平均は合計を記録日数で割って四捨五入します。0歩の日も含め、未入力の日は除きます。
  const average = records.length ? number.format(Math.round(total / records.length)) + ' 歩' : '—'
  const account = ['ユーザーID ' + participant.user_number, participant.team_name ?? 'チーム未所属']
  if (!participant.can_delete) account.push('管理者')  // 削除対象外の管理者には目印を付ける

  byId('admin-member-name').textContent = participant.display_name
  byId('admin-member-account').textContent = account.join(' · ')
  byId('admin-member-month').textContent = monthFormat.format(new Date(month + 'T00:00:00Z'))
  // 最初に記録した月より前には戻れない
  byId('admin-member-previous').disabled = !earliestMonth || month <= earliestMonth
  byId('admin-member-next').disabled = month.slice(0, 7) >= today().slice(0, 7)  // 今月より先には進めない
  byId('admin-member-days').textContent = number.format(records.length) + ' 日'
  byId('admin-member-total').textContent = number.format(total) + ' 歩'
  byId('admin-member-average').textContent = average
  byId('admin-member-table').hidden = records.length === 0
  byId('admin-rate-label').hidden = !goal
  // 利用者画面と同じ計算とグラフを使う
  renderStepHistory(byId('admin-step-chart'), byId('admin-member-records'), records, goal)
  byId('delete-member').hidden = !participant.can_delete  // 削除できる参加者にだけボタンを表示
  byId('delete-member').disabled = deletingMember
  byId('admin-member-content').hidden = false
}

// 参加者の名前を押したときや前月・次月に移動したとき、該当する人の記録を読み込みます。
async function loadAdminMember(request) {
  viewedMember = null  // 前の人を誤って操作しないように選択を解除
  byId('admin-member-content').hidden = true
  byId('admin-member-setup').hidden = true
  status('admin-member-status')

  const target = location.hash.slice(adminMemberPath.length)  // URLの「#admin/member/」に続く番号を取り出す
  const userNumber = Number(target)
  // 存在し得ない番号ならデータを取りに行かない
  if (!/^[1-9][0-9]*$/.test(target) || userNumber > 2_147_483_647) {
    status('admin-member-status', '参加者が見つかりません。')
    return
  }

  status('admin-member-status', '記録を読み込み中…')
  const [response, settings] = await Promise.all([
    supabase.rpc('get_step_participant', {  // 個人の記録を読み出す管理者専用の処理
      target_user_number: userNumber,
      selected_month: memberMonth,  // 月を指定しなければ最新の記録がある月を開く
    }),
    supabase.from('settings').select('daily_goal').eq('id', true).single(),  // 過去の月も現在の共通目標で計算
  ])
  if (request !== screenRequest) return
  status('admin-member-status')

  if (response.error?.code === 'PGRST202') {  // 参加者管理の仕組みが未設定の場合
    const link = byId('admin-member-setup-link')
    const editorUrl = supabaseSqlEditorUrl(participantManagementSql)  // 参加者管理の設定用SQLを開くリンクを作る
    link.hidden = !editorUrl
    if (editorUrl) link.href = editorUrl
    byId('admin-member-setup-sql').textContent = participantManagementSql
    byId('admin-member-setup').hidden = false
    return
  }

  const participant = result(response)
  if (!participant) {
    status('admin-member-status', '参加者が見つかりません。')
    return
  }
  viewedMember = participant  // 詳細画面で操作する人を覚えておく
  memberMonth = participant.month
  renderAdminMember(participant, settings.data?.daily_goal)
}

function moveMemberMonth(offset) {  // 前月なら−1、次月なら1を受け取る
  if (!viewedMember || deletingMember) return
  const date = new Date(memberMonth + 'T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + offset)  // 年をまたいでも正しい月に移動
  memberMonth = date.toISOString().slice(0, 10)
  void render()
}

// 「ユーザーを削除」を押した後の処理です。削除すると本人の歩数と訪問記録も消えます。
async function deleteViewedMember() {
  const participant = viewedMember
  // 管理者の権限、削除できる相手か、処理中かを確認
  if (!isAdmin || !participant?.can_delete || deletingMember) return
  const label = 'ユーザーID ' + participant.user_number + '（' + participant.display_name + '）'
  // 名前と番号を表示し、確認画面でキャンセルされたらここで止めます。
  if (!window.confirm(label + 'を削除しますか？\nアカウントとすべての歩数記録を完全に削除します。')) return

  const route = location.hash
  const adminId = user.id
  const button = byId('delete-member')
  deletingMember = true
  button.disabled = true
  status('admin-member-status', '削除中…')
  try {
    // Supabase側でも管理者権限と削除対象を確認して、対象のアカウントを削除します。
    const deleted = result(await supabase.rpc('delete_step_participant', { target_user_number: participant.user_number }))
    if (user?.id !== adminId) return
    const message = deleted ? label + 'を削除しました。' : 'この参加者は削除済みです。'
    if (location.hash === route) {
      ++screenRequest  // 削除前の読み込み結果が後から表示されるのを防ぐ
      viewedMember = null
      byId('admin-member-content').hidden = true
      status('admin-member-status', message)
    } else if (location.hash === '#admin') {
      await render()  // 一覧に戻っていれば、削除後の状態に更新
      if (user?.id === adminId && location.hash === '#admin') status('admin-status', message)
    }
  } catch {
    if (user?.id === adminId && location.hash === route) {
      status('admin-member-status', '削除できませんでした。アカウントの状態や管理者権限を確認してください。', true)
    }
  } finally {
    deletingMember = false
    button.disabled = false
  }
}

// 管理者登録の案内を表示します。このページを開くだけで管理者になることはありません。
async function loadAdminRegistration(request) {
  const steps = byId('admin-registration-steps')
  const account = byId('admin-registration-account')
  steps.hidden = true
  byId('admin-registration-done').hidden = !isAdmin
  account.textContent = isAdmin ? 'このアカウントは管理者として登録済みです。' : ''
  if (isAdmin) return  // すでに管理者の場合は案内だけで終了

  // ログインしている本人のユーザーIDを読み込む
  const profile = result(await supabase.from('profiles').select('user_number').eq('id', user.id).single())
  if (request !== screenRequest) return
  const userNumber = profile.user_number
  if (!Number.isSafeInteger(userNumber) || userNumber < 1) throw new Error('Invalid user number')

  // 管理者用の表に本人の内部IDを加えるSQLを用意します。Supabaseで管理者が実行して初めて権限が付きます。
  const sql = [
    'insert into public.admins (user_id)',
    'select id from public.profiles where user_number = ' + userNumber,  // 画面のユーザーIDから内部IDを探す
    'on conflict do nothing;',  // 登録済みの場合は重複して追加しない
  ].join('\n')
  const editorUrl = supabaseSqlEditorUrl(sql)
  const editor = byId('admin-sql-editor')
  editor.hidden = !editorUrl
  if (editorUrl) {
    editor.href = editorUrl  // SQLを入力済みの状態で開くリンク
  } else {
    byId('admin-registration-open').textContent = 'このプロジェクトの SQL Editor を開きます。'
    byId('admin-registration-run').textContent = '下の登録用SQLを貼り付け、Run を押します。'
  }
  account.textContent = 'ユーザーID ' + userNumber + ' を管理者に登録します。'
  byId('admin-grant-sql').textContent = sql  // 手作業で貼り付けられるようSQLも表示
  steps.hidden = false
}

// 画面を切り替える中心の処理です。URLの「#」以降とログイン状態を見て、開く画面を決めます。
async function render() {
  const request = ++screenRequest  // 今回の読み込みに新しい番号を付ける
  const wantsMember = location.hash.startsWith(adminMemberPath)  // 「#admin/member/番号」は参加者の詳細
  const wantsAdmin = location.hash === '#admin' || wantsMember  // 管理者権限が必要な2画面
  const wantsRegistration = location.hash === '#admin-register'  // 管理者登録の案内ページ
  const viewingParticipant = isAdmin && location.hash === '#participant'  // 管理者が自分の利用者画面を確認中
  byId('auth').hidden = Boolean(user)  // hiddenがtrueの部分は画面から隠す
  byId('main-menu').hidden = !user
  byId('admin-shortcut').hidden = !isAdmin || wantsAdmin || viewingParticipant
  byId('participant-preview').hidden = !viewingParticipant
  // 管理画面はログイン済みの管理者にだけ表示
  byId('admin').hidden = !user || location.hash !== '#admin' || !isAdmin
  byId('admin-member').hidden = !user || !wantsMember || !isAdmin
  byId('admin-denied').hidden = !user || !wantsAdmin || isAdmin  // 権限がないときの案内
  byId('admin-registration').hidden = !user || !wantsRegistration
  byId('dashboard').hidden = !user || wantsAdmin || wantsRegistration
  document.body.classList.toggle('has-tabs', !byId('dashboard').hidden)  // スマホの下部メニュー用に余白を確保
  status('notice')
  if (!user) {
    updateAuthHeading()  // ログイン前は入口に合った説明を表示
    return
  }
  if (wantsAdmin && !isAdmin) return  // 権限がなければ管理用データを読み込まない

  try {
    if (wantsRegistration) await loadAdminRegistration(request)  // 管理者登録
    else if (wantsMember) await loadAdminMember(request)  // 参加者1人の記録
    else if (wantsAdmin) await loadAdmin(request)  // 管理画面の一覧
    else await loadDashboard(request)  // 通常の利用者画面
  } catch {
    if (request === screenRequest) status('notice', 'データを読み込めませんでした。接続を確認して再読み込みしてください。', true)
  }
}

function dateChanged() {  // 今日・昨日・カレンダーのどれで日付を変えてもここを通る
  status('steps-status')  // 前の日の保存メッセージを消す
  void render()
}

function updateAuthHeading() {  // ログイン画面の見出しと案内文を切り替える
  // 参加者の詳細へ直接来た場合も管理者用の案内を使う
  const route = location.hash.startsWith(adminMemberPath) ? '#admin' : location.hash
  const messages = {
    '#admin': ['管理者ログイン', '管理者として登録したユーザーIDとパスワードでログインしてください。'],
    '#admin-register': ['管理者登録', '管理者にするアカウントでログインしてください。'],
  }
  const [title, help] = signup  // 新規登録を選んだときは登録方法を優先して案内
    ? ['アカウントを作成', '登録するとユーザーIDが発行されます。パスワードは8文字以上で設定してください。']
    : messages[route] ?? ['ログイン', '歩数を記録して、チームの順位を確認できます。']
  byId('auth-title').textContent = title
  byId('auth-help').textContent = help
}

function setSignup(creating) {  // 同じ入力フォームを新規登録とログインで使い分ける
  signup = creating
  // 再送で別人として登録されないように受付番号を作る
  registrationId = creating ? crypto.randomUUID() : undefined
  const { displayName, userNumber, password } = authForm.elements
  updateAuthHeading()
  byId('name-label').hidden = !creating  // 新規登録では表示名を入力
  byId('user-number-label').hidden = creating  // ログインでは発行されたユーザーIDを入力
  displayName.disabled = !creating
  displayName.required = creating
  userNumber.disabled = creating
  userNumber.required = !creating
  // 端末のパスワード管理機能に入力の目的を伝える
  password.type = 'password'
  byId('show-password').setAttribute('aria-pressed', 'false')
  password.autocomplete = creating ? 'new-password' : 'current-password'
  password.minLength = creating ? 8 : 0  // 新規登録のパスワードは8文字以上
  byId('auth-submit').textContent = creating ? '登録する' : 'ログイン'
  byId('auth-toggle').textContent = creating ? 'ログインに戻る' : 'アカウントを作成'
}

async function accountErrorMessage(error) {  // 登録・ログインの失敗理由を日本語の案内に変える
  const response = error?.context
  // 429は短時間に試した回数が多すぎるときの番号
  if (response?.status === 429) return '試行回数が多いため、少し時間をおいてお試しください。'
  const details = response instanceof Response ? await response.json().catch(() => null) : null
  switch (details?.error) {  // Supabaseのstep-accountsから届いた理由ごとに案内を選ぶ
    case 'registration_conflict':
      return '最初の登録で入力したパスワードで、もう一度お試しください。'
    case 'invalid_password':
      return '8文字以上のパスワードを入力してください。長い場合は短くしてください。'
    case 'invalid_name':
      return '表示名を1〜50文字で入力してください。'
    case 'invalid_credentials':
      return 'ユーザーIDとパスワードを確認してください。'
    case 'invalid_request':
      return '入力内容を確認してください。'
    default:
      return 'アカウントに接続できませんでした。時間をおいて再度お試しください。'
  }
}

// 画面の操作と処理をつなぎます。ボタンを押したときの動きを調べるならここから読みます。
function bindEvents() {
  countField.addEventListener('input', () => { editingSteps = true })
  // 目のボタンを押したときだけ、入力中のパスワードを確認できるようにします。
  byId('show-password').onclick = event => {
    const field = authForm.elements.password
    field.type = field.type === 'password' ? 'text' : 'password'
    event.currentTarget.setAttribute('aria-pressed', String(field.type === 'text'))
  }
  // メニュー移動ではページを読み直さず、入力途中の歩数を保ちます。
  for (const button of document.querySelectorAll('[data-jump]')) {
    button.onclick = () => {
      const target = byId(button.dataset.jump)
      if (target === byId('dashboard')) window.scrollTo(0, 0)
      else if (!target.hidden) target.scrollIntoView({ block: 'start' })
      else status('steps-status', 'グラフの読み込みをお待ちください。')
    }
  }
  // スクロール位置に合わせて、今見ている項目の色を変えます。
  function selectTab() {
    const section = ['teams', 'my-trend'].find(id => {
      const node = byId(id)
      if (byId('dashboard').hidden || node.hidden || window.scrollY < 5) return false
      const bottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
      return node.getBoundingClientRect().top <= window.innerHeight * (bottom ? .8 : .42)
    }) ?? 'dashboard'
    for (const button of byId('mobile-nav').querySelectorAll('[data-jump]')) {
      button.setAttribute('aria-current', button.dataset.jump === section ? 'location' : 'false')
    }
  }
  selectTab()
  new ResizeObserver(selectTab).observe(byId('dashboard'))
  window.addEventListener('scroll', selectTab, { passive: true })
  byId('export-form').addEventListener('submit', exportSteps)  // Excel出力
  byId('visit-date').addEventListener('change', () => void loadVisits())  // 訪問の確認日を変更
  document.addEventListener('visibilitychange', () => {  // 別のアプリやタブから戻ったときにも訪問を確認
    if (document.hidden || !user) return
    if (isAdmin && location.hash === '#admin') void loadVisits()  // 管理画面なら一覧も更新
    else void recordVisit()
  })
  byId('auth-toggle').addEventListener('click', () => {
    setSignup(!signup)  // ログインと新規登録を切り替える
    status('notice')
  })

  // 「登録を確認」で権限を読み直す
  byId('check-admin-registration').addEventListener('click', () => location.reload())
  byId('admin-member-previous').addEventListener('click', () => moveMemberMonth(-1))  // 参加者の前月の記録
  byId('admin-member-next').addEventListener('click', () => moveMemberMonth(1))  // 参加者の次月の記録
  byId('delete-member').addEventListener('click', () => void deleteViewedMember())  // 削除の確認を始める

  // 「登録する」と「ログイン」の共通処理。実際の本人確認はSupabaseのstep-accountsが行います。
  authForm.addEventListener('submit', async (event) => {
    event.preventDefault()  // 入力を送る際にページが再読み込みされるのを防ぐ
    const { userNumber, password, displayName } = authForm.elements
    const submit = byId('auth-submit')
    const toggle = byId('auth-toggle')
    const creating = signup
    if (creating && !displayName.value.trim()) {  // 空白だけの表示名は登録しない
      status('notice', '表示名を入力してください。', true)
      return
    }
    submit.disabled = toggle.disabled = true  // 応答を待つ間は送信と画面切り替えを止める
    status('notice')
    try {
      if (creating) {
        // 表示名などを送ってアカウントを作成
        const data = result(await supabase.functions.invoke('step-accounts', {
          body: { action: 'register', displayName: displayName.value.trim(), password: password.value, registrationId },
        }))
        setSignup(false)
        displayName.value = ''
        userNumber.value = String(data.userNumber)  // 発行された番号をログイン欄に入れておく
        status('notice', 'ユーザーID ' + data.userNumber + ' が発行されました。IDを控えてから、パスワードを入力してログインしてください。')
        password.focus()
      } else {
        // 入力されたユーザーIDとパスワードで認証を依頼
        const tokens = result(await supabase.functions.invoke('step-accounts', {
          body: { action: 'login', userNumber: Number(userNumber.value), password: password.value },
        }))
        signingIn = true
        result(await supabase.auth.setSession(tokens))  // 本人確認の結果を使ってログイン状態にする
      }
      password.type = 'password'
      byId('show-password').setAttribute('aria-pressed', 'false')
      password.value = ''  // 成功後はパスワード欄を空に戻す
    } catch (error) {
      status('notice', await accountErrorMessage(error), true)
    } finally {
      signingIn = false
      submit.disabled = toggle.disabled = false
    }
  })

  byId('logout').addEventListener('click', async () => {
    try {
      result(await supabase.auth.signOut())  // ログアウトしてログイン状態を終了
    } catch {
      status('notice', 'ログアウトできませんでした。再度お試しください。', true)
    }
  })

  dateField.addEventListener('change', dateChanged)  // カレンダーから記録日を選択
  byId('today').addEventListener('click', () => {
    dateField.value = today()  // 「今日」ボタン
    dateChanged()
  })
  byId('yesterday').addEventListener('click', () => {
    dateField.value = yesterday()  // 「昨日」ボタン
    dateChanged()
  })

  // 「歩数を保存」を押したときの処理です。新しく入力するときも修正するときもここを使います。
  stepsForm.addEventListener('submit', async (event) => {
    event.preventDefault()
    const day = dateField.value  // 保存する日付を確定
    // 日付の読み込み中、保存中、入力が空欄や範囲外のときは送信しません。0歩は保存できます。
    if (!user || loadedDay !== day || savingSteps || !stepsForm.reportValidity() || countField.value === '') return
    const userId = user.id  // 記録するのはログイン中の本人の歩数
    const stepCount = countField.valueAsNumber  // 入力欄から数字として歩数を受け取る
    savingSteps = true
    updateStepsForm()
    status('steps-status')
    try {
      // 同じ人・同じ日付の記録があれば上書きし、初めてなら新しく追加します。
      result(await supabase.from('steps').upsert({ user_id: userId, day, step_count: stepCount }, { onConflict: 'user_id,day' }))
      if (user?.id !== userId || byId('dashboard').hidden) return
      await render()  // 保存後に合計・達成率・グラフ・順位を読み直す
      if (dateField.value === day) status('steps-status', '歩数を保存しました。')
    } catch {
      if (user?.id === userId && dateField.value === day) status('steps-status', '歩数を保存できませんでした。再度お試しください。', true)
    } finally {
      savingSteps = false
      updateStepsForm()  // 保存が終わったら再び入力できるようにする
    }
  })

  byId('team-form').addEventListener('submit', (event) => {  // 管理者の「チームを追加」
    event.preventDefault()
    const form = event.currentTarget
    const name = form.elements.namedItem('name').value.trim()  // 名前の前後の空白を取り除く
    if (!name) {
      status('admin-status', 'チーム名を入力してください。', true)
      return
    }
    void adminAction(form, async () => {
      const response = await supabase.from('teams').insert({ name })  // チームの表に新しい名前を追加
      if (!response.error) form.reset()  // 成功した場合だけ入力欄を空に戻す
      return response
    }, 'チームを追加しました。', true)
  })

  byId('goal-form').addEventListener('submit', (event) => {  // 管理者の「目標を保存」
    event.preventDefault()
    const form = event.currentTarget
    const dailyGoal = form.elements.goal.valueAsNumber  // 全員共通の新しい一日目標
    // Supabaseの設定を更新します。過去の日付の達成率にもこの目標を使います。
    void adminAction(form, () => supabase.from('settings').update({ daily_goal: dailyGoal }).eq('id', true).select('id').single(), '目標を保存しました。')
  })

  window.addEventListener('hashchange', () => {  // URLの「#」以降が変わるたびに画面を切り替える
    sync.reset()  // 画面を移動したら発行中のキーを消す
    memberMonth = null  // 前に見ていた人や月を次の画面に引き継がない
    viewedMember = null
    status('admin-status')
    status('steps-status')
    window.scrollTo(0, 0)  // 新しい画面は一番上から表示
    void render()
  })
}

// 期限を過ぎたら通信を待たずに歩数や管理画面を隠し、この端末の認証を終了します。
async function timeoutLogout() {
  if (timedOut) return
  timedOut = true
  await changeUser(null)
  byId('auth-submit').disabled = true
  status('notice', '30分間操作がなかったため、自動ログアウトしました。')
  window.scrollTo(0, 0)
  try {
    result(await supabase.auth.signOut({ scope: 'local' }))  // 別の端末のログインは維持する
  } catch {
    // 圏外でも次の起動でログインが復活しないよう、このサイトの認証情報だけを削除します。
    const storageKey = 'sb-' + new URL(projectUrl).hostname.split('.')[0] + '-auth-token'
    try { localStorage.removeItem(storageKey) } catch { /* 端末で保存禁止の場合は再読み込みで消える */ }
    location.reload()
    return
  }
  timedOut = false
  byId('auth-submit').disabled = false
}

// ログインやログアウトで利用者が変わったとき、前の人の情報を片付けてから画面を開き直します。
async function changeUser(nextUser, fresh = false) {
  if (nextUser && timedOut) return
  if (user !== undefined && user?.id === nextUser?.id) return  // 同じ人のログイン状態が更新されただけなら終了
  const request = ++authRequest
  ++screenRequest  // 前のアカウントで読み込み中だった結果を無効にする
  idle.stop()
  sync.reset()
  user = nextUser
  // 別のアカウントで入り直したら今日の日付に戻す
  if (fresh) dateField.value = today()
  countField.value = ''
  loadedDay = null
  for (const id of ['greeting', 'my-team', 'account-number', 'day-total', 'ranking-list',
    'admin-grant-sql', 'admin-registration-account', 'admin-member-name', 'admin-member-account',
    'admin-member-days', 'admin-member-total', 'admin-member-average', 'admin-member-status',
    'step-month-total', 'step-cumulative-total', 'step-summary', 'percent', 'export-status', 'visit-status']) {
    byId(id).replaceChildren()  // 登録情報や前の人の記録を残さない
  }
  byId('admin-sql-editor').removeAttribute('href')
  visit = null
  byId('members').replaceChildren()  // 参加者の一覧と訪問状況を消す
  byId('visit-date').value = ''
  byId('export-form').reset()
  byId('my-history').open = false
  // 前の人のグラフと日別記録を消す
  for (const id of ['my-step-chart', 'my-step-records', 'admin-step-chart', 'admin-member-records']) {
    byId(id).replaceChildren()
  }
  isAdmin = false  // 権限の再確認が終わるまで管理者操作を無効にする
  memberMonth = null
  viewedMember = null
  byId('admin-shortcut').hidden = true
  byId('participant-preview').hidden = true
  byId('admin').hidden = true
  byId('admin-member').hidden = true
  byId('admin-denied').hidden = true
  byId('admin-registration').hidden = true
  byId('dashboard').hidden = true
  status('admin-status')
  status('steps-status')
  if (!user) {  // ログアウト時はログイン画面に戻る
    sync.resume(null)  // ログイン期限切れの場合は連携操作を取り消す
    await render()
    return
  }
  byId('auth').hidden = true
  if (!idle.start(user.id, fresh)) return  // 期限切れの復帰は訪問に数えない
  void recordVisit()  // 歩数入力の有無にかかわらず今日の訪問を記録
  const { data, error } = await supabase.rpc('is_step_admin')  // 管理者かどうかをSupabaseに問い合わせる
  if (request !== authRequest) return
  isAdmin = data === true  // 管理者と確認できたときだけ管理機能を有効にする
  await render()
  if (request === authRequest) sync.resume(user?.id)  // Googleの許可画面から戻った場合の処理
  if (error && request === authRequest) status('notice', '管理者権限を確認できませんでした。再読み込みしてください。', true)
}

// ページを開いたときの出発点です。Supabaseの接続設定がそろっていれば準備を始めます。
if (supabase) {
  dateField.value = today()  // 最初に選ばれている記録日は今日
  bindEvents()  // ボタンや入力欄を操作できるようにする
  status('notice', '接続中…')
  // 前回のログイン状態の復元やログイン・ログアウトの通知を受け取ります。
  supabase.auth.onAuthStateChange((_event, session) => {
    const fresh = signingIn && _event === 'SIGNED_IN'
    setTimeout(() => void changeUser(session?.user ?? null, fresh), 0)  // 通知を受け終えた後で次の問い合わせを始める
  })
} else {
  status('notice', 'Supabase の接続設定が必要です。リポジトリの README に沿って設定してください。')
}
