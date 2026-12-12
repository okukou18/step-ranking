const number = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1 })

export function dailyRate(steps, goal) {
  return Math.floor(steps * 100 / goal)
}

function textElement(tag, text, className) {
  const element = document.createElement(tag)
  element.textContent = text
  if (className) element.className = className
  return element
}

export function renderStepHistory(chart, tableBody, records, goal) {
  const rows = [...records].sort((a, b) => b.day.localeCompare(a.day)).map(({ day, step_count }) => {
    const row = document.createElement('tr')
    row.append(textElement('td', day), textElement('td', number.format(step_count)))
    if (goal) row.append(textElement('td', number.format(dailyRate(step_count, goal)) + ' %'))
    return row
  })
  tableBody.replaceChildren(...rows)
  chart.replaceChildren()
  if (!records.length) {
    chart.append(textElement('p', 'この月の記録はありません。', 'muted'))
    return
  }
  if (!goal) {
    chart.append(textElement('p', '目標を取得できなかったため、歩数のみ表示しています。', 'muted'))
    return
  }

  const achieved = records.filter(record => record.step_count >= goal).length
  const rate = number.format(achieved * 100 / records.length)
  const summary = textElement('div', '', 'chart-summary')
  summary.append(
    textElement('strong', '目標達成率 ' + rate + ' %'),
    textElement('span', '記録した' + records.length + '日中' + achieved + '日で達成', 'muted'),
  )

  const first = new Date(records[0].day + 'T00:00:00Z')
  first.setUTCMonth(first.getUTCMonth() + 1, 0)
  const days = first.getUTCDate()
  const counts = new Map(records.map(record => [Number(record.day.slice(-2)), record.step_count]))
  const highest = Math.max(goal, ...counts.values())
  const plot = textElement('div', '', 'step-plot')
  plot.setAttribute('role', 'img')
  plot.setAttribute('aria-label', '日ごとの歩数。目標は' + number.format(goal) + '歩。詳しい数値は下の表で確認できます。')
  plot.style.setProperty('--goal-height', goal / highest * 100 + '%')
  plot.dataset.top = number.format(highest)
  for (let day = 1; day <= days; day++) {
    const column = textElement('div', '', 'step-column')
    const count = counts.get(day)
    if (count !== undefined) {
      const bar = textElement('span', '', count >= goal ? 'step-bar achieved' : 'step-bar')
      bar.style.height = count / highest * 100 + '%'
      column.title = day + '日　' + number.format(count) + '歩（' + number.format(dailyRate(count, goal)) + '%）'
      column.append(bar)
    }
    if (day === 1 || day === days || (day % 5 === 0 && day <= days - 3)) {
      column.append(textElement('span', day, 'step-tick'))
    }
    plot.append(column)
  }

  const legend = textElement('div', '', 'chart-legend muted')
  legend.append(
    textElement('span', '達成', 'legend-hit'),
    textElement('span', '未達成', 'legend-miss'),
    textElement('span', '目標 ' + number.format(goal) + ' 歩', 'legend-goal'),
  )
  chart.append(summary, plot, legend)
}
