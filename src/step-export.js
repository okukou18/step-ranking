import writeExcelFile from 'write-excel-file/browser'  // ブラウザ内でExcelファイルを作る道具

// 管理画面で指定した期間の記録を受け取り、1人1日につき1行の表を作ります。
export function stepWorkbook(records) {
  // 列の順番を変えるときは、下の「rows」の値と末尾の「columns」の幅も同じ順番にします。
  const headers = ['ユーザーID', 'チーム（現在）', '記録日', '歩数', '一日目標（現在）', '達成率']
  const heading = headers.map(value => ({  // 見出しを濃い緑の背景と白い太字にする
    value, fontWeight: 'bold', backgroundColor: '#1E5B43', textColor: '#FFFFFF',
  }))
  const rows = records.map(record => [  // 記録のある日だけ、0歩も含めて出力
    record.user_number,  // A列は表示名を含めず番号で区別
    { type: String, value: record.team_name ?? '未所属' },  // B列はチーム名を文字として保存
    { value: new Date(record.day + 'T00:00:00Z'), format: 'yyyy-mm-dd' },  // C列はExcelで並べ替えできる日付
    { value: record.step_count, format: '#,##0' },  // D列は歩数を数値のまま3桁区切りで表示
    { value: record.daily_goal, format: '#,##0' },  // E列は出力時点の共通目標
    { value: record.step_count / record.daily_goal, format: '0.00%' },  // F列は達成率（0.8 → 80.00％）
  ])
  return writeExcelFile([heading, ...rows], {  // 見出しの下に全員の記録を入れる
    sheet: '日ごとの歩数',  // Excelの下部に表示されるシート名
    stickyRowsCount: 1,  // スクロールしても1行目を固定
    columns: [16, 26, 16, 14, 22, 15].map(width => ({ width })),  // A列からF列までの横幅
  }).toBlob()  // 保存できるファイルの中身をmain.jsに渡す
}
