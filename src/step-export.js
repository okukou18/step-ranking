import writeExcelFile from 'write-excel-file/browser'

export function stepWorkbook(records) {
  const headers = ['ユーザーID', 'チーム（現在）', '記録日', '歩数', '一日目標（現在）', '達成率']
  const heading = headers.map(value => ({
    value, fontWeight: 'bold', backgroundColor: '#1E5B43', textColor: '#FFFFFF',
  }))
  const rows = records.map(record => [
    record.user_number,
    { type: String, value: record.team_name ?? '未所属' },
    { value: new Date(record.day + 'T00:00:00Z'), format: 'yyyy-mm-dd' },
    { value: record.step_count, format: '#,##0' },
    { value: record.daily_goal, format: '#,##0' },
    { value: record.step_count / record.daily_goal, format: '0.00%' },
  ])
  return writeExcelFile([heading, ...rows], {
    sheet: '日ごとの歩数',
    stickyRowsCount: 1,
    columns: [16, 26, 16, 14, 22, 15].map(width => ({ width })),
  }).toBlob()
}
