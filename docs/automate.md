# Android で歩数を約15分ごとに自動送信する

## 管理者が一度だけ行うこと

1. [管理画面](https://okukou18.github.io/step-ranking/#admin)を更新します。**歩数連携の初期設定 → ① SQLをコピー → ② Supabase の SQL Editor を開く** を押し、新しい空欄に貼り付けます。
2. プロジェクトが **step-ranking** で、入力欄に `receive_automate_steps` を含むSQLがあることを確認して **Run** を押します。空欄なら管理画面の **設定用SQLを表示・手動コピー** でコピーし、[SQL Editor](https://supabase.com/dashboard/project/cihujznpzlrvbalvnbqe/sql/new) の新しい欄に貼り付けます。
3. **Success** が出たらサイトを更新します。設定済みの場合は初期設定の案内が消えます。Android の Automate に Google Health の設定は不要です。

## 参加者のスマホで行うこと

1. [Automate](https://play.google.com/store/apps/details?id=com.llamalab.automate) で以前の **Android-Step-Daily** が動いていれば **STOP**。旧版の記録は新しいファイルには移りません。新しい測定を開始した後の歩数が対象です。
2. [歩数ランキング](https://okukou18.github.io/step-ranking/) に自分のユーザーIDでログインし、**歩数連携 → Android（Automate）→ 15分版をダウンロード** を押します。
3. Automate の一覧の右上 **︙ → Import** から **Android-Step-15min.flo** を選びます。ファイルを直接タップして開ける場合もあります。
4. サイトに戻り、送信先が自分のユーザーIDであることを確認します。説明を読み、**同意して設定コードをコピー** を押します。自動コピーできないときだけ、表示されたコードを長押ししてコピーします。設定コードは本人専用です。共有やスクリーンショットへの掲載は避けてください。
5. Automate の **Android-Step-15min → START** を一度押します。身体活動と通知の許可、未使用時の休止や電池の最適化に関する案内を確認します。**歩数連携の設定コード** に貼り付けて **OK**。貼り付けたら、ほかの文字をコピーしておきます。
6. 少し歩いて約15分後に Automate のログの **送信成功** を確認します。サイトの **歩数連携 → Android → 受信結果を確認** に最終受信時刻と日計が表示されます。閉じると対象日の達成率と順位を確認できます。

## 継続と停止

- サイトを閉じても、測定と送信が動作中なら Automate に **STOP (2)** が表示されます。一方は計測、もう一方は定期送信です。測定が止まっていた時間や、スマホを持たずに歩いた分は補えません。
- 15分は開始からの目安です。省電力や通信状況で遅れることがあります。歩数の変化がない間は通信しません。日付は日本時間で区切り、検出がまとめて届く場合は最後の歩の時刻で集計します。検出が一度もない日は未取得です。
- **送信保留** が出たら、通信を確認してください。端末に残っている未送信の日計を次の周期にまとめて再送します。例として、107歩を送った後に234歩を送ると、その日の記録は234歩です。ほかの連携で登録済みの日はそちらを維持します。
- 自分で STOP した後やコードをなくしたときは、サイトの **設定手順・コードの再発行** で再発行し、同じフローで **START** して貼り直します。有効期間内なら端末内の日計は引き継がれます。古いコードは無効です。アプリ削除・再取り込み・連携解除・期限切れ後は引き継げません。
- 停止するには Automate の **STOP** とサイトの **Automate の連携を解除** の両方を行います。サーバーは解除後または発行から180日後にコードを拒否します。過去の歩数は残ります。端末をほかの人に渡す前にログとフローを削除してください。
- 研究に使う前に、実機で画面消灯、圏外からの復帰、日付の切り替え、端末再起動を確認してください。歩数の検出精度やバックグラウンド動作は機種により異なります。参加者がフローを編集できるため、センサー由来かどうかは保証できません。

## 開発者向けの再生成と検証

[配布ファイル](../public/Android-Step-15min.flo)には個人の設定コードを含めません。送信先はこの研究の Supabase に固定しています。ほかのプロジェクトでは [生成元](../tools/automate/build.ts) と [サイトの接続先チェック](../src/automate.js) と検証用のURLを一緒に更新してください。

以下はリポジトリのルートで実行する開発用の手順です。変換・検査には [Automate Web Builder](https://github.com/SMUsamaShah/AutomateWebBuilder)（MIT）の固定版を使います。検査では仮想の時計・歩数・通信結果を使い、本番に送信しません。

```bash
# ビルド用の部品をインストールし、外部ツールは一時フォルダに置きます。
npm ci
work=$(mktemp -d)
git clone https://github.com/SMUsamaShah/AutomateWebBuilder.git "$work"
git -C "$work" checkout 140979dca519196a8d04ced7dfa206d123aeb81d
# ファイルを生成し、保存済みのブロックと矢印を読み直して送信動作を検査します。
for task in build verify; do
  cp "tools/automate/$task.ts" "$work/$task.ts"
  node_modules/.bin/esbuild "$work/$task.ts" --bundle --platform=node --outfile="$work/$task.cjs"
  node "$work/$task.cjs" public/Android-Step-15min.flo
done
# 受信側の権限、再送、解除の動作を一時データベースで検査します。
npm test
```
