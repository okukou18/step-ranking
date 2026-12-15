# 歩数ランキング

スマートフォンから日ごとの歩数を記録し、共通の一日目標に対する達成度とチーム順位を確認できます。日付の基準は日本時間です。同じ日付で再度保存すると、その日の記録が更新されます。チーム順位は選択日の合計歩数で決まり、同じ合計は同順位です。所属を変更すると過去の記録も現在の所属に集計されます。

参加者は表示名とパスワードで登録します。発行された連番のユーザーIDとパスワードでログインできます。Supabase Auth には登録時に生成した内部識別用のアドレスを使います。

## スマホでの記録と自動ログアウト

画面下の **記録・グラフ・順位** から各欄に移動できます。**今日**、**昨日** またはカレンダーを選ぶと、その日の歩数、達成度、チーム順位に切り替わります。**歩数を保存** で新規入力と修正ができます。

同じブラウザで30分操作しないと、利用者も管理者も自動ログアウトします。残り1分で案内が出ます。タップ、スクロール、キー入力で延長できます。画面を閉じていた場合は次に開いたときに期限を確認します。入力途中の歩数は保存されません。共有端末では使い終わったら **ログアウト** を押してください。この時間制限はサイトの画面での無操作に対するもので、Supabaseの認証トークン自体の有効期限は変えません。

## Google Health から昨日の歩数を自動取得する

Google Health に同期済みの歩数がある方は、サイトで **歩数連携 → Google アカウントで連携** から読み取りを許可できます。前日分の合計歩数を初回と毎朝6時以降に取得します。AppleヘルスケアやGoogle Fitに記録があっても、Google Health側にデータがない場合は取得できません。

初回は管理者が Google Cloud と Supabase を設定します。[ボタンの場所と設定手順](docs/google-health.md) を確認してください。従来の連携設定と手入力も独立して使えます。

## 昨日の歩数をスマホから取り込む（従来の方法）

### 管理者が初回だけ行うこと

1. [管理画面](https://okukou18.github.io/step-ranking/#admin) に管理者のユーザーIDでログインします。
2. **歩数連携の初期設定 → Supabase で歩数連携のSQLを開く** を押します。
3. Supabaseのプロジェクト名が **step-ranking** であることを確認し、**Run** を押します。入力欄が空なら管理画面の **リンクで開けないときは設定用SQLを表示 → SQLをコピー** から [設定用SQL](supabase/migrations/20261215000100_step_sync.sql) を貼り付けて実行します。
4. 成功したら管理画面を更新します。初期設定の案内が消えたら **利用者画面を見る → 歩数連携** で確認できます。既存の手入力・集計・Excel出力にはこの設定は不要です。

### 利用者が自分のスマホで行うこと

1. [サイト](https://okukou18.github.io/step-ranking/) を開き、**歩数連携 → 端末から送信（従来の方法）** を押します。端末を選び、同意欄にチェックを入れて **連携キーを発行** を押します。キーは自分のスマホにだけ設定してください。アカウントのパスワードは不要です。
2. **iPhone** は標準アプリの「ショートカット」を開き、画面内の手順に沿って前日の合計を送る処理を作り、毎日実行する時刻を設定します。日本時間で、ロックを解除して使う時間帯がおすすめです。複数の機器を使う場合は二重集計を避けるため、計測元を1つに絞ってください。ヘルスケアの表示との差が出る場合があります。
3. **Android** は「ヘルスコネクト」に歩数が入っていることを確認し、[歩数連携の試用版](android/README.md) を利用します。Android 14以降で手動送信、15以降の対応端末で自動送信に対応します。自動送信は日本時間の朝5時以降に端末が実行できるタイミングで行います。
4. 一度送信し、画面を更新して **昨日** と **歩数連携** で結果を確認します。日付は日本時間で、前日以外は取り込めません。通信できなかった日や誤差がある日は手入力できます。

### データの扱いと停止方法

- 許可した端末から健康情報として送るのは日付と合計歩数だけです。位置情報や個々の測定データは送信しません。既存の記録があれば0歩でも優先し、後から本人が修正できます。ランキングやグラフ、訪問日とExcelの扱いは手入力時と同じです。端末の自動送信だけでサイトの訪問記録は増えません。
- サイトからログアウトしても連携は続きます。キーは180日間有効で、1人につき1つです。第三者に渡ると、昨日の未入力分をその人が送信できてしまいます。キーをなくしたり共有したりした場合は **連携を解除** または **連携キーを再発行** し、古いキーを無効にしてください。
- やめるときは **歩数連携 → 連携を解除** を押し、スマホ側でも自動実行を停止し、歩数の読み取り許可を取り消します。すでに保存した歩数は残ります。
- ブラウザ単体からヘルスケアの歩数は読み取れません。自動実行の可否は端末の権限・ロック状態・電池・接続状態などによって変わります。研究で利用する前に対象の機種で表示と集計値を確認してください。

## コードの読み方

初めて読むときは、[1日の達成率の計算](src/step-chart.js) から始めてみてください。`steps` は歩数、`goal` は目標歩数です。`steps * 100 / goal` は「歩数 × 100 ÷ 目標歩数」を意味します。8,000歩で目標が10,000歩なら80％です。

コードの横や直前にある日本語は、処理の意味を説明する「コメント」です。GitHubでファイルを開くと読めます。長いファイルでは、下の表の「探す言葉」をページ内検索すると該当する場所に移動できます。

| 知りたいこと | 開くファイル | 探す言葉 |
| --- | --- | --- |
| 画面の見出しやボタンの位置 | [index.html](index.html) | 歩数を保存 |
| 配色やスマホでの並び方 | [src/style.css](src/style.css) | スマホ向けの配置 |
| 「歩数を保存」を押した後の動き | [src/main.js](src/main.js) | `stepsForm.addEventListener` |
| 日別・月別の達成率とグラフ | [src/step-chart.js](src/step-chart.js) | `dailyRate`、`renderStepHistory` |
| Excelの列や書式 | [src/step-export.js](src/step-export.js) | `stepWorkbook` |
| 新規登録とログイン | [step-accounts/index.ts](supabase/functions/step-accounts/index.ts) | `register`、`login` |
| ユーザーIDの自動発行 | [ユーザーIDの設定](supabase/migrations/20261210000100_user_numbers.sql) | `user_number` |
| 歩数の保存先やチーム順位の計算 | [supabase/schema.sql](supabase/schema.sql) | `public.steps`、`team_ranking` |
| 管理者が参加者の記録を開く処理と削除の条件 | [参加者管理の設定](supabase/migrations/20261211000100_admin_participants.sql) | `get_step_participant`、`delete_step_participant` |
| 訪問記録とExcelに出すデータの取得 | [訪問記録とExcelの設定](supabase/migrations/20261213000100_step_reports.sql) | `record_step_visit`、`get_step_export` |
| 自動ログアウトと残り1分の案内 | [idle.js](src/idle.js) | `limit`、`check` |
| Googleの許可と自動取得 | [画面の操作](src/google-health.js)、[サーバー](supabase/functions/google-health/index.ts) | `resume`、`yesterdaySteps` |
| スマホ側の手順と連携設定 | [step-sync.html](src/step-sync.html)、[step-sync.js](src/step-sync.js) | `sync-agree`、`create_step_sync` |
| スマホからの歩数を受け付ける条件 | [歩数連携用SQL](supabase/migrations/20261215000100_step_sync.sql) | `receive_step_total` |
| Androidで前日の歩数を集計 | [Steps.java](android/src/Steps.java) | `STEPS_COUNT_TOTAL` |
| GitHubに届いた変更をサイトに反映する手順 | [pages.yml](.github/workflows/pages.yml) | `npm run build`、`deploy-pages` |

たとえば、[画面](index.html) の「歩数を保存」を押すと、[main.js](src/main.js) の `stepsForm.addEventListener` から処理が始まります。`upsert` が同じ人・同じ日の歩数を追加または修正し、`render()` が最新の合計や順位を画面に反映します。

設定ファイルのうち、JSON形式にはコメントを書けません。[package.json](package.json) の `scripts` は開発や公開準備のためのコマンド、`dependencies` はサイトが使う外部の部品の一覧です。[package-lock.json](package-lock.json) は、同じバージョンの部品を使えるように自動で作られます。

## Supabase の準備

1. 新規プロジェクトでは **SQL Editor → New query** で [supabase/schema.sql](supabase/schema.sql) を一度実行します。
2. **SQL Editor → New query** で [ユーザーIDの追加用SQL](supabase/migrations/20261210000100_user_numbers.sql) を実行します。既存プロジェクトはこの手順から始めます。既存アカウントにも番号が付き、同じパスワードでログインできます。`public.profiles` の `id` を **Authentication → Users** の UID と照合して、そのユーザーの `user_number` を確認できます。
3. **Edge Functions → Deploy a new function → Via Editor** を開き、関数名に `step-accounts` を入力します。[index.ts](supabase/functions/step-accounts/index.ts) の全文をエディターに貼り付けて **Deploy function** を押します。
4. **Authentication → Sign In / Providers** で **Email** プロバイダーを有効にします。番号ログイン版を公開した後、同画面の **Allow new users to sign up** をオフにすると、新規登録は `step-accounts` を通じて行われます。
5. **Project Settings → API Keys** でブラウザ向けの **Publishable key** または **anon / public** キーを取得します。**Project Settings → Data API** で Project URL を確認できます。

## GitHub Pages への公開

1. ユーザーIDの追加用SQLと `step-accounts` のデプロイが済んだら、この変更一式をリポジトリの `main` に反映します。
2. GitHub のリポジトリで **Settings → Secrets and variables → Actions → Variables → New repository variable** を開き、公開キーを登録します。

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase の Publishable key または従来の `anon` / `public` キー |

   このキーはブラウザに配信されます。Supabase の Secret key や `service_role` キーは登録しないでください。公開時は `https://cihujznpzlrvbalvnbqe.supabase.co` に接続します。別のプロジェクトに接続する場合は、同じ画面で `VITE_SUPABASE_URL` にその Project URL を設定します。

3. **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選びます。Pages の利用可否はリポジトリの公開範囲と GitHub のプランに従います。
4. **Actions → Deploy GitHub Pages → Run workflow** で `main` を選び、**Run workflow** を押します。成功したら実行結果の公開 URL を開きます。以後は `main` への反映で自動公開されます。

## 初回の管理者登録

1. 公開サイト下部の **管理者向け → 管理者登録** を開き、管理者にするアカウントでログインします。アカウントがまだない場合は **アカウントを作成** でユーザーIDを発行できます。
2. **Supabase で登録用SQLを開く** を押します。Supabase プロジェクトの管理アカウントで表示されたSQLを確認し、**Run** を押します。
3. 公開サイトの登録ページに戻り、**登録を確認 → 管理画面を開く** を押します。登録済みの管理者は、サイト下部の **管理者向け → 管理画面** または公開 URL の末尾の `#admin` から直接ログインできます。
4. **チームを追加** でチームを作成します。参加者が登録したら **参加者** 一覧で所属を選んで保存します。初期の一日目標は 10,000 歩で、**共通の一日目標** から変更できます。

管理画面の **利用者画面を見る** を押すと、自分のアカウントで参加者と同じ歩数入力とチーム順位を確認できます。**管理画面へ戻る** で管理操作に戻ります。

## 参加者の詳細と削除

管理画面の **参加者** 一覧で名前を押すと、月ごとの歩数、記録日数、合計と記録日の平均を確認できます。一般参加者の詳細画面の **ユーザーを削除** から、アカウントと全歩数記録を削除できます。

初回は詳細画面の **Supabase で設定用SQLを開く** を押し、Supabase の **Run** で [参加者管理の追加用SQL](supabase/migrations/20261211000100_admin_participants.sql) を一度実行してから、サイトを再読み込みします。

## グラフ・Excel出力・訪問記録

利用者は **記録日** を選んで、その月の **歩数の推移と達成率** を確認できます。管理者は参加者の詳細で同じグラフを見られます。日ごとの達成率は歩数を現在の一日目標で割った割合です。月の達成率は記録した日のうち目標以上に歩いた日の割合です。0歩を入力した日は含め、未入力の日は除きます。

Excel出力と訪問記録の初回設定は、管理画面の **Excel出力と訪問記録の初期設定 → Supabase で設定用SQLを開く** を押し、Supabase の **Run** で [設定用SQL](supabase/migrations/20261213000100_step_reports.sql) を一度実行します。管理画面に戻って再読み込みしてください。

- **歩数データのExcel出力** で期間を選び、**Excelで出力（.xlsx）** を押します。開始日が空欄なら最初の記録から出力します。1人1日につき記録のある日が1行になり、ユーザーID、現在のチーム、記録日、歩数、現在の一日目標、達成率が入ります。表示名と訪問履歴は含みません。
- **参加者 → 訪問の確認日** で、指定日の訪問の有無と最終訪問日を確認できます。設定後にログイン状態でサイトを開くかタブに戻ると、歩数の入力にかかわらず日本時間で1日1件を記録します。訪問記録にはアカウントの識別子と日付のみを保存します。アカウント削除時にその人の訪問記録も削除されます。

## ローカル開発

`npm ci` 後の `npm test` で、[無操作時の動作](tests/idle.test.js) と [歩数連携の権限・重複防止](tests/step-sync.test.js) を確認できます。テスト専用のデータベースをメモリ上に作るため、実際の利用者データは変更されません。

Node.js 24 を使用します。

```sh
npm ci
cp .env.example .env.local
# .env.local に開発用 Supabase の Project URL と Publishable key を入力
npm run dev
npm run build
```

ローカルでログインを試すには、上記のSQLと `step-accounts` を設定した開発用 Supabase プロジェクトに接続します。
