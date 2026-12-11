import { createClient } from '@supabase/supabase-js'
import './style.css'
import participantManagementSql from '../supabase/migrations/20261211000100_admin_participants.sql?raw'

const byId = (id) => document.getElementById(id)
const number = new Intl.NumberFormat('ja-JP')
const tokyoDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' })
const monthFormat = new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: 'long', timeZone: 'UTC' })
const adminMemberPath = '#admin/member/'
const dateField = byId('date')
const stepsForm = byId('steps-form')
const stepsButton = stepsForm.querySelector('button')
const authForm = byId('auth-form')
const countField = stepsForm.elements.count

const projectUrl = import.meta.env.VITE_SUPABASE_URL
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const supabase = projectUrl && publishableKey ? createClient(projectUrl, publishableKey) : null

let user
let authRequest = 0
let isAdmin = false
let signup = false
let registrationId
let screenRequest = 0
let savingSteps = false
let loadedDay = null
let memberMonth = null
let viewedMember = null
let deletingMember = false

function status(id, message = '', error = false) {
  const node = byId(id)
  node.textContent = message
  node.classList.toggle('error', error)
  if (id === 'notice') node.hidden = !message
}

function today() {
  return tokyoDate.format(new Date())
}

function yesterday() {
  const date = new Date(today() + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

function rowText(tag, value, className) {
  const element = document.createElement(tag)
  element.textContent = value
  if (className) element.className = className
  return element
}

function result({ data, error }) {
  if (error) throw error
  return data
}

function supabaseSqlEditorUrl(sql) {
  const projectRef = new URL(projectUrl).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1]
  if (!projectRef) return null
  const url = new URL('https://supabase.com/dashboard/project/' + projectRef + '/sql/new')
  url.searchParams.set('content', sql)
  url.searchParams.set('skip', 'true')
  return url.href
}

function updateDateButtons() {
  dateField.max = today()
  byId('today').setAttribute('aria-pressed', String(dateField.value === today()))
  byId('yesterday').setAttribute('aria-pressed', String(dateField.value === yesterday()))
}

function updateStepsForm() {
  const unavailable = loadedDay !== dateField.value || savingSteps
  stepsButton.disabled = unavailable
  countField.disabled = unavailable
}

function renderRanking(teams, ownTeam) {
  const rows = teams.map((team) => {
    const row = document.createElement('li')
    const mine = team.team_id === ownTeam
    if (mine) row.classList.add('mine')
    const label = rowText('span', team.team_name, 'team-name')
    label.append(rowText('small', (mine ? '自分のチーム · ' : '') + number.format(team.recorded_members) + '人が記録', 'team-detail'))
    row.append(rowText('span', team.team_rank + '位', 'rank'), label, rowText('strong', number.format(team.total_steps) + ' 歩'))
    return row
  })
  byId('ranking-list').replaceChildren(...rows)
  const empty = byId('ranking-empty')
  empty.textContent = 'チームはまだ登録されていません。'
  empty.hidden = rows.length > 0
}

async function loadStepTotals(request, userId, day) {
  const month = day.slice(0, 7)
  byId('step-month-label').textContent = month
    ? monthFormat.format(new Date(day + 'T00:00:00Z')) + 'の合計'
    : '選択月の合計'
  byId('step-month-total').textContent = '—'
  byId('step-cumulative-total').textContent = '—'
  status('step-totals-status')

  let lastDay
  let monthTotal = 0
  let cumulativeTotal = 0
  try {
    while (true) {
      let query = supabase.from('steps').select('day,step_count', { count: 'exact' })
        .eq('user_id', userId).order('day').limit(500)
      if (lastDay) query = query.gt('day', lastDay)

      const response = await query
      if (request !== screenRequest) return
      const entries = result(response)
      for (const entry of entries) {
        cumulativeTotal += entry.step_count
        if (entry.day.startsWith(month + '-')) monthTotal += entry.step_count
      }
      if (!entries.length || entries.length === response.count) break
      lastDay = entries.at(-1).day
    }

    byId('step-month-total').textContent = month ? number.format(monthTotal) + ' 歩' : '—'
    byId('step-cumulative-total').textContent = number.format(cumulativeTotal) + ' 歩'
  } catch {
    if (request === screenRequest) status('step-totals-status', '歩数の合計を読み込めませんでした。', true)
  }
}

async function loadDashboard(request) {
  updateDateButtons()
  loadedDay = null
  updateStepsForm()
  countField.value = ''
  byId('percent').textContent = '—'
  byId('progress').value = 0
  for (const id of ['greeting', 'account-number', 'my-team', 'goal-label', 'step-summary']) byId(id).textContent = ''
  byId('ranking-list').replaceChildren()
  byId('ranking-empty').hidden = true
  const day = dateField.value
  const validDay = dateField.validity.valid
  const userId = user.id
  void loadStepTotals(request, userId, validDay ? day : '')
  byId('ranking-date').textContent = day
  if (!validDay) return

  const [profile, settings, entry, teams] = (await Promise.all([
    supabase.from('profiles').select('display_name,team_id,user_number').eq('id', userId).single(),
    supabase.from('settings').select('daily_goal').eq('id', true).single(),
    supabase.from('steps').select('step_count').eq('user_id', userId).eq('day', day).maybeSingle(),
    supabase.rpc('team_ranking', { selected_day: day }),
  ])).map(result)
  if (request !== screenRequest) return

  byId('greeting').textContent = profile.display_name + ' さん'
  byId('account-number').textContent = 'ユーザーID ' + profile.user_number
  const ownTeam = teams.find((team) => team.team_id === profile.team_id)
  byId('my-team').textContent = ownTeam ? ownTeam.team_name + ' · ' + ownTeam.team_rank + '位' : 'チーム未所属'
  const percentage = Math.floor((entry?.step_count ?? 0) / settings.daily_goal * 100)
  byId('percent').textContent = entry ? number.format(percentage) : '—'
  byId('progress').value = Math.min(100, percentage)
  byId('goal-label').textContent = '目標 ' + number.format(settings.daily_goal) + ' 歩'
  byId('step-summary').textContent = entry ? number.format(entry.step_count) + ' 歩を記録済み' : 'この日の記録はまだありません。'
  countField.value = entry?.step_count ?? ''
  loadedDay = day
  updateStepsForm()
  renderRanking(teams, profile.team_id)
}

async function adminAction(form, action, message, refresh = false) {
  const button = form.querySelector('button')
  const adminId = user?.id
  if (!isAdmin || !adminId || button.disabled) return
  button.disabled = true
  status('admin-status')
  try {
    result(await action())
    if (user?.id !== adminId || location.hash !== '#admin') return
    if (refresh) await render()
    status('admin-status', message)
  } catch {
    if (user?.id === adminId && location.hash === '#admin') {
      status('admin-status', '保存できませんでした。入力内容や権限を確認してください。', true)
    }
  } finally {
    button.disabled = false
  }
}

function renderMember(profile, teams) {
  const form = document.createElement('form')
  form.className = 'member'
  const name = rowText('a', profile.display_name + ' · ユーザーID ' + profile.user_number, 'member-name')
  name.href = adminMemberPath + profile.user_number
  const select = document.createElement('select')
  select.setAttribute('aria-label', profile.display_name + ' のチーム')
  select.add(new Option('未所属', ''))
  for (const team of teams) select.add(new Option(team.name, team.id))
  select.value = profile.team_id ?? ''
  const button = rowText('button', '保存', 'primary')
  button.type = 'submit'
  form.append(name, select, button)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const teamId = select.value ? Number(select.value) : null
    void adminAction(form, () => supabase.from('profiles').update({ team_id: teamId }).eq('id', profile.id).select('id').single(), 'チームの割り当てを保存しました。')
  })
  return form
}

async function loadAdmin(request) {
  const members = byId('members')
  members.replaceChildren()
  const goalInput = byId('goal-form').elements.goal
  goalInput.form.querySelector('button').disabled = true
  const [teams, profiles, settings] = (await Promise.all([
    supabase.from('teams').select('id,name').order('name'),
    supabase.from('profiles').select('id,display_name,team_id,user_number').order('user_number'),
    supabase.from('settings').select('daily_goal').eq('id', true).single(),
  ])).map(result)
  if (request !== screenRequest) return
  goalInput.value = settings.daily_goal
  goalInput.form.querySelector('button').disabled = false
  members.replaceChildren(...(profiles.length ? profiles.map((profile) => renderMember(profile, teams)) : [rowText('p', '参加者はまだいません。', 'muted')]))
}

function renderAdminMember(participant) {
  const { records, month, earliest_month: earliestMonth } = participant
  const total = records.reduce((sum, entry) => sum + entry.step_count, 0)
  const average = records.length ? number.format(Math.round(total / records.length)) + ' 歩' : '—'
  const rows = records.map((entry) => {
    const row = document.createElement('tr')
    row.append(rowText('td', entry.day), rowText('td', number.format(entry.step_count)))
    return row
  })
  const account = ['ユーザーID ' + participant.user_number, participant.team_name ?? 'チーム未所属']
  if (!participant.can_delete) account.push('管理者')

  byId('admin-member-name').textContent = participant.display_name
  byId('admin-member-account').textContent = account.join(' · ')
  byId('admin-member-month').textContent = monthFormat.format(new Date(month + 'T00:00:00Z'))
  byId('admin-member-previous').disabled = !earliestMonth || month <= earliestMonth
  byId('admin-member-next').disabled = month.slice(0, 7) >= today().slice(0, 7)
  byId('admin-member-days').textContent = number.format(records.length) + ' 日'
  byId('admin-member-total').textContent = number.format(total) + ' 歩'
  byId('admin-member-average').textContent = average
  byId('admin-member-empty').hidden = rows.length > 0
  byId('admin-member-table').hidden = rows.length === 0
  byId('admin-member-records').replaceChildren(...rows)
  byId('delete-member').hidden = !participant.can_delete
  byId('delete-member').disabled = deletingMember
  byId('admin-member-content').hidden = false
}

async function loadAdminMember(request) {
  viewedMember = null
  byId('admin-member-content').hidden = true
  byId('admin-member-setup').hidden = true
  status('admin-member-status')

  const target = location.hash.slice(adminMemberPath.length)
  const userNumber = Number(target)
  if (!/^[1-9][0-9]*$/.test(target) || userNumber > 2_147_483_647) {
    status('admin-member-status', '参加者が見つかりません。')
    return
  }

  status('admin-member-status', '記録を読み込み中…')
  const response = await supabase.rpc('get_step_participant', {
    target_user_number: userNumber,
    selected_month: memberMonth,
  })
  if (request !== screenRequest) return
  status('admin-member-status')

  if (response.error?.code === 'PGRST202') {
    const link = byId('admin-member-setup-link')
    const editorUrl = supabaseSqlEditorUrl(participantManagementSql)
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
  viewedMember = participant
  memberMonth = participant.month
  renderAdminMember(participant)
}

function moveMemberMonth(offset) {
  if (!viewedMember || deletingMember) return
  const date = new Date(memberMonth + 'T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + offset)
  memberMonth = date.toISOString().slice(0, 10)
  void render()
}

async function deleteViewedMember() {
  const participant = viewedMember
  if (!isAdmin || !participant?.can_delete || deletingMember) return
  const label = 'ユーザーID ' + participant.user_number + '（' + participant.display_name + '）'
  if (!window.confirm(label + 'を削除しますか？\nアカウントとすべての歩数記録を完全に削除します。')) return

  const route = location.hash
  const adminId = user.id
  const button = byId('delete-member')
  deletingMember = true
  button.disabled = true
  status('admin-member-status', '削除中…')
  try {
    const deleted = result(await supabase.rpc('delete_step_participant', { target_user_number: participant.user_number }))
    if (user?.id !== adminId) return
    const message = deleted ? label + 'を削除しました。' : 'この参加者は削除済みです。'
    if (location.hash === route) {
      ++screenRequest
      viewedMember = null
      byId('admin-member-content').hidden = true
      status('admin-member-status', message)
    } else if (location.hash === '#admin') {
      await render()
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

async function loadAdminRegistration(request) {
  const steps = byId('admin-registration-steps')
  const account = byId('admin-registration-account')
  steps.hidden = true
  byId('admin-registration-done').hidden = !isAdmin
  account.textContent = isAdmin ? 'このアカウントは管理者として登録済みです。' : ''
  if (isAdmin) return

  const profile = result(await supabase.from('profiles').select('user_number').eq('id', user.id).single())
  if (request !== screenRequest) return
  const userNumber = profile.user_number
  if (!Number.isSafeInteger(userNumber) || userNumber < 1) throw new Error('Invalid user number')

  const sql = [
    'insert into public.admins (user_id)',
    'select id from public.profiles where user_number = ' + userNumber,
    'on conflict do nothing;',
  ].join('\n')
  const editorUrl = supabaseSqlEditorUrl(sql)
  const editor = byId('admin-sql-editor')
  editor.hidden = !editorUrl
  if (editorUrl) {
    editor.href = editorUrl
  } else {
    byId('admin-registration-open').textContent = 'このプロジェクトの SQL Editor を開きます。'
    byId('admin-registration-run').textContent = '下の登録用SQLを貼り付け、Run を押します。'
  }
  account.textContent = 'ユーザーID ' + userNumber + ' を管理者に登録します。'
  byId('admin-grant-sql').textContent = sql
  steps.hidden = false
}

async function render() {
  const request = ++screenRequest
  const wantsMember = location.hash.startsWith(adminMemberPath)
  const wantsAdmin = location.hash === '#admin' || wantsMember
  const wantsRegistration = location.hash === '#admin-register'
  const viewingParticipant = isAdmin && location.hash === '#participant'
  byId('auth').hidden = Boolean(user)
  byId('main-menu').hidden = !user
  byId('admin-shortcut').hidden = !isAdmin || wantsAdmin || viewingParticipant
  byId('participant-preview').hidden = !viewingParticipant
  byId('admin').hidden = !user || location.hash !== '#admin' || !isAdmin
  byId('admin-member').hidden = !user || !wantsMember || !isAdmin
  byId('admin-denied').hidden = !user || !wantsAdmin || isAdmin
  byId('admin-registration').hidden = !user || !wantsRegistration
  byId('dashboard').hidden = !user || wantsAdmin || wantsRegistration
  status('notice')
  if (!user) {
    updateAuthHeading()
    return
  }
  if (wantsAdmin && !isAdmin) return

  try {
    if (wantsRegistration) await loadAdminRegistration(request)
    else if (wantsMember) await loadAdminMember(request)
    else if (wantsAdmin) await loadAdmin(request)
    else await loadDashboard(request)
  } catch {
    if (request === screenRequest) status('notice', 'データを読み込めませんでした。接続を確認して再読み込みしてください。', true)
  }
}

function dateChanged() {
  status('steps-status')
  void render()
}

function updateAuthHeading() {
  const route = location.hash.startsWith(adminMemberPath) ? '#admin' : location.hash
  const messages = {
    '#admin': ['管理者ログイン', '管理者として登録したユーザーIDとパスワードでログインしてください。'],
    '#admin-register': ['管理者登録', '管理者にするアカウントでログインしてください。'],
  }
  const [title, help] = signup
    ? ['アカウントを作成', '登録するとユーザーIDが発行されます。パスワードは8文字以上で設定してください。']
    : messages[route] ?? ['ログイン', '歩数を記録して、チームの順位を確認できます。']
  byId('auth-title').textContent = title
  byId('auth-help').textContent = help
}

function setSignup(creating) {
  signup = creating
  registrationId = creating ? crypto.randomUUID() : undefined
  const { displayName, userNumber, password } = authForm.elements
  updateAuthHeading()
  byId('name-label').hidden = !creating
  byId('user-number-label').hidden = creating
  displayName.disabled = !creating
  displayName.required = creating
  userNumber.disabled = creating
  userNumber.required = !creating
  password.autocomplete = creating ? 'new-password' : 'current-password'
  password.minLength = creating ? 8 : 0
  byId('auth-submit').textContent = creating ? '登録する' : 'ログイン'
  byId('auth-toggle').textContent = creating ? 'ログインに戻る' : 'アカウントを作成'
}

async function accountErrorMessage(error) {
  const response = error?.context
  if (response?.status === 429) return '試行回数が多いため、少し時間をおいてお試しください。'
  const details = response instanceof Response ? await response.json().catch(() => null) : null
  switch (details?.error) {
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

function bindEvents() {
  byId('auth-toggle').addEventListener('click', () => {
    setSignup(!signup)
    status('notice')
  })

  byId('check-admin-registration').addEventListener('click', () => location.reload())
  byId('admin-member-previous').addEventListener('click', () => moveMemberMonth(-1))
  byId('admin-member-next').addEventListener('click', () => moveMemberMonth(1))
  byId('delete-member').addEventListener('click', () => void deleteViewedMember())

  authForm.addEventListener('submit', async (event) => {
    event.preventDefault()
    const { userNumber, password, displayName } = authForm.elements
    const submit = byId('auth-submit')
    const toggle = byId('auth-toggle')
    const creating = signup
    if (creating && !displayName.value.trim()) {
      status('notice', '表示名を入力してください。', true)
      return
    }
    submit.disabled = toggle.disabled = true
    status('notice')
    try {
      if (creating) {
        const data = result(await supabase.functions.invoke('step-accounts', {
          body: { action: 'register', displayName: displayName.value.trim(), password: password.value, registrationId },
        }))
        setSignup(false)
        displayName.value = ''
        userNumber.value = String(data.userNumber)
        status('notice', 'ユーザーID ' + data.userNumber + ' が発行されました。IDを控えてから、パスワードを入力してログインしてください。')
        password.focus()
      } else {
        const tokens = result(await supabase.functions.invoke('step-accounts', {
          body: { action: 'login', userNumber: Number(userNumber.value), password: password.value },
        }))
        result(await supabase.auth.setSession(tokens))
      }
      password.value = ''
    } catch (error) {
      status('notice', await accountErrorMessage(error), true)
    } finally {
      submit.disabled = toggle.disabled = false
    }
  })

  byId('logout').addEventListener('click', async () => {
    try {
      result(await supabase.auth.signOut())
    } catch {
      status('notice', 'ログアウトできませんでした。再度お試しください。', true)
    }
  })

  dateField.addEventListener('change', dateChanged)
  byId('today').addEventListener('click', () => {
    dateField.value = today()
    dateChanged()
  })
  byId('yesterday').addEventListener('click', () => {
    dateField.value = yesterday()
    dateChanged()
  })

  stepsForm.addEventListener('submit', async (event) => {
    event.preventDefault()
    const day = dateField.value
    if (!user || loadedDay !== day || savingSteps || !stepsForm.reportValidity() || countField.value === '') return
    const userId = user.id
    const stepCount = countField.valueAsNumber
    savingSteps = true
    updateStepsForm()
    status('steps-status')
    try {
      result(await supabase.from('steps').upsert({ user_id: userId, day, step_count: stepCount }, { onConflict: 'user_id,day' }))
      if (user?.id !== userId || byId('dashboard').hidden) return
      await render()
      if (dateField.value === day) status('steps-status', '歩数を保存しました。')
    } catch {
      if (user?.id === userId && dateField.value === day) status('steps-status', '歩数を保存できませんでした。再度お試しください。', true)
    } finally {
      savingSteps = false
      updateStepsForm()
    }
  })

  byId('team-form').addEventListener('submit', (event) => {
    event.preventDefault()
    const form = event.currentTarget
    const name = form.elements.namedItem('name').value.trim()
    if (!name) {
      status('admin-status', 'チーム名を入力してください。', true)
      return
    }
    void adminAction(form, async () => {
      const response = await supabase.from('teams').insert({ name })
      if (!response.error) form.reset()
      return response
    }, 'チームを追加しました。', true)
  })

  byId('goal-form').addEventListener('submit', (event) => {
    event.preventDefault()
    const form = event.currentTarget
    const dailyGoal = form.elements.goal.valueAsNumber
    void adminAction(form, () => supabase.from('settings').update({ daily_goal: dailyGoal }).eq('id', true).select('id').single(), '目標を保存しました。')
  })

  window.addEventListener('hashchange', () => {
    memberMonth = null
    viewedMember = null
    status('admin-status')
    status('steps-status')
    window.scrollTo(0, 0)
    void render()
  })
}

async function changeUser(nextUser) {
  if (user !== undefined && user?.id === nextUser?.id) return
  const request = ++authRequest
  ++screenRequest
  user = nextUser
  isAdmin = false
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
  if (!user) {
    await render()
    return
  }
  byId('auth').hidden = true
  const { data, error } = await supabase.rpc('is_step_admin')
  if (request !== authRequest) return
  isAdmin = data === true
  await render()
  if (error && request === authRequest) status('notice', '管理者権限を確認できませんでした。再読み込みしてください。', true)
}

if (supabase) {
  dateField.value = today()
  bindEvents()
  status('notice', '接続中…')
  // Supabase API calls run after the auth event callback returns.
  supabase.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => void changeUser(session?.user ?? null), 0)
  })
} else {
  status('notice', 'Supabase の接続設定が必要です。リポジトリの README に沿って設定してください。')
}
