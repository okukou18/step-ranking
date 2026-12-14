// 利用者画面と管理者の参加者詳細で、同じ計算とグラフを使います。
const number = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1 })  // 小数は1桁まで表示

// 1日の達成率。目標1万歩で8,000歩なら80％、12,000歩なら120％です。
export function dailyRate(steps, goal) {
  return Math.floor(steps * 100 / goal)  // 小数点以下を切り捨てる
}

// 表のセルやグラフの棒など、画面に置く部品を1つ作ります。
function textElement(tag, text, className) {
  const element = document.createElement(tag)
  element.textContent = text  // 文字をそのまま表示
  if (className) element.className = className  // 色や大きさを決める名前を付ける
  return element
}

// 選択した月の記録から、日別の表と月全体のグラフを作ります。
export function renderStepHistory(chart, tableBody, records, goal) {
  // 表は新しい日付を上に並べます。元の記録の順番は変えません。
  const rows = [...records].sort((a, b) => b.day.localeCompare(a.day)).map(({ day, step_count }) => {
    const row = document.createElement('tr')  // 1日につき1行
    row.append(textElement('td', day), textElement('td', number.format(step_count)))
    // 目標が分かるときだけ達成率も表示
    if (goal) row.append(textElement('td', number.format(dailyRate(step_count, goal)) + ' %'))
    return row
  })
  tableBody.replaceChildren(...rows)  // 前の月の表を入れ替える
  chart.replaceChildren()  // 古いグラフを消す
  if (!records.length) {  // 未入力の月は達成率を計算しない
    chart.append(textElement('p', 'この月の記録はありません。', 'muted'))
    return
  }
  if (!goal) {  // 目標が読めなくても歩数の表は残す
    chart.append(textElement('p', '目標を取得できなかったため、歩数のみ表示しています。', 'muted'))
    return
  }

  // 月の達成率は、記録した日のうち目標に届いた日の割合です。0歩の日も記録日として数えます。
  const achieved = records.filter(record => record.step_count >= goal).length  // 目標ぴったりでも達成
  const rate = number.format(achieved * 100 / records.length)  // 4日中3日達成なら75％
  const summary = textElement('div', '', 'chart-summary')
  summary.append(  // 達成率と日数をグラフの上に並べる
    textElement('strong', '目標達成率 ' + rate + ' %'),
    textElement('span', '記録した' + records.length + '日中' + achieved + '日で達成', 'muted'),
  )

  // グラフには、記録がない日も含めて月初から月末までの場所を用意します。
  const first = new Date(records[0].day + 'T00:00:00Z')
  first.setUTCMonth(first.getUTCMonth() + 1, 0)  // 翌月の「0日」は今月の末日
  const days = first.getUTCDate()  // うるう年の2月なら29日
  // 日付を指定すると、その日の歩数が分かる一覧を作る
  const counts = new Map(records.map(record => [Number(record.day.slice(-2)), record.step_count]))
  const highest = Math.max(goal, ...counts.values())  // 目標と最多歩数の大きい方が縦軸の上限
  const plot = textElement('div', '', 'step-plot')
  plot.setAttribute('role', 'img')  // 読み上げ機能にグラフだと伝える
  plot.setAttribute('aria-label', '日ごとの歩数。目標は' + number.format(goal) + '歩。詳しい数値は下の表で確認できます。')
  plot.style.setProperty('--goal-height', goal / highest * 100 + '%')  // 目標の破線を引く高さ
  plot.dataset.top = number.format(highest)
  for (let day = 1; day <= days; day++) {  // 1日から順に左から右へ並べる
    const column = textElement('div', '', 'step-column')
    const count = counts.get(day)
    if (count !== undefined) {  // 未入力は空白にし、0歩なら棒を作る
      // 目標に届いた日は濃い色にする
      const bar = textElement('span', '', count >= goal ? 'step-bar achieved' : 'step-bar')
      bar.style.height = count / highest * 100 + '%'  // 縦軸の上限を100％として高さを決める
      // パソコンで棒にマウスを重ねると、日付・歩数・達成率が分かります。
      column.title = day + '日　' + number.format(count) + '歩（' + number.format(dailyRate(count, goal)) + '%）'
      column.append(bar)
    }
    // 日付の目盛りは1日・5日ごと・末日。末日の直前は文字の重なりを避けます。
    if (day === 1 || day === days || (day % 5 === 0 && day <= days - 3)) {
      column.append(textElement('span', day, 'step-tick'))
    }
    plot.append(column)
  }

  const legend = textElement('div', '', 'chart-legend muted')  // 棒の色と破線の意味を示す凡例
  legend.append(
    textElement('span', '達成', 'legend-hit'),
    textElement('span', '未達成', 'legend-miss'),
    textElement('span', '目標 ' + number.format(goal) + ' 歩', 'legend-goal'),
  )
  chart.append(summary, plot, legend)  // 上から達成率、グラフ、凡例の順に表示
}
