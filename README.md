# 歩数ランキング

[利用者画面](https://okukou18.github.io/step-ranking/) で日本時間の **昨日** の歩数、目標達成度、チーム順位を確認できます。**今日** やカレンダーを選ぶと、その日とその月の記録が開きます。チーム順位は選択日の合計歩数で決まり、同じ合計は同順位です。所属を変更すると過去の記録も現在の所属に集計されます。

参加者は表示名とパスワードで登録し、発行された連番のユーザーIDとパスワードでログインします。Supabase Authには内部識別用のアドレスを自動生成します。参加者のメールアドレスは求めません。

## スマホで歩数を連携する

- **iPhone**　画面下の **歩数連携 → iPhone** で同意し、**連携キーを発行 → 連携キーをコピー** を押します。[ショートカットの追加と自動化](docs/shortcuts.md) を一度設定します。
- **Android（Automate）**　**歩数連携 → Android** から15分版のファイルを入手し、本人の設定コードを Automate に貼り付けます。[設定と受信確認の手順](docs/automate.md) を確認してください。
- **Google Health を使う場合**　**歩数連携 → Google Health** で同意し、**Google アカウントで連携** を押します。Google Health に同期済みの歩数を初回と毎朝6時以降に取得します。Google Fit や端末だけにある歩数は取得できません。[Googleの設定手順](docs/google-health.md) を確認してください。
- **旧Androidアプリを使っていた方**　同じ画面で **旧アプリの連携を解除** を押し、[旧版を停止](android/README.md) してください。配布終了だけでは端末に設定済みの自動送信は止まりません。

Automate は約15分ごとに、変化があった日の日計を送ります。同じ日の記録は増えたときだけ更新します。iPhone は今日の途中経過と昨日の合計、Google Health は昨日の合計を取り込みます。他の方法で記録済みの日は上書きしません。手入力・修正欄はありません。未取得の日は0歩に換算せず、グラフの達成率やExcelの対象から外れます。Automate は通信が失敗した分を次回に再送します。iPhone と Google Health は対象日が「昨日」のうちに再度連携してください。

ログアウト中も連携は最長180日間有効です。自動送信や自動取得だけではサイトの訪問日は増えません。ブラウザでは30分操作しないと自動ログアウトします。残り1分の案内が出たら、タップ、スクロール、キー入力で延長できます。画面を閉じていた場合は次に開いたときに期限を確認します。共有端末では **ログアウト** を押してください。この設定でSupabaseの認証トークン自体の有効期限は変わりません。

## 管理者が最初に行う設定

1. [管理画面](https://okukou18.github.io/step-ranking/#admin) の **歩数連携の初期設定 → ① SQLをコピー → ② Supabase の SQL Editor を開く** を押し、新しい空欄に貼り付けます。必要な設定だけが表示されます。
2. Supabase のプロジェクト名が **step-ranking** であることを確認して **Run**。入力欄が空なら管理画面の **設定用SQLを表示・手動コピー** から貼り付けます。成功したら管理画面を更新します。
3. **iPhone｜ショートカットの配布設定** を開いて[原本を用意](docs/shortcuts.md)します。Android の Automate は上の [受信設定](supabase/migrations/20261218000100_automate.sql) だけで使えます。Google Health も使う場合は **Android｜Google Health 連携の設定** から [Google Cloud と Supabase の初回設定](docs/google-health.md) を行います。利用者に案内する前に実機で各連携の受信を確認してください。

既存サイトでは [更新用SQL](supabase/migrations/20261215000300_shortcuts.sql) の実行で歩数表への直接書き込みを止め、共有リンク欄を追加します。[受信用SQL](supabase/migrations/20261215000100_step_sync.sql) は未設定時のみ必要です。どちらも過去の歩数を残します。キーを持つ本人がショートカットの処理を編集できるため、計測元の真正性までは保証できません。

## コードの読み方

初めて読むときは、[1日の達成率の計算](src/step-chart.js) から始めてみてください。`steps` は歩数、`goal` は目標歩数です。`steps * 100 / goal` は「歩数 × 100 ÷ 目標歩数」を意味します。8,000歩で目標が10,000歩なら80％です。

コードの横や直前にある日本語は、処理の意味を説明する「コメント」です。GitHubでファイルを開くと読めます。長いファイルでは、下の表の「探す言葉」をページ内検索すると該当する場所に移動できます。

| 知りたいこと | 開くファイル | 探す言葉 |
| --- | --- | --- |
| 画面の見出しやボタンの位置 | [index.html](index.html) | 歩数の自動連携 |
| 配色やスマホでの並び方 | [src/style.css](src/style.css) | スマホ向けの配置 |
| 歩数とチーム順位を表示 | [src/main.js](src/main.js) | `loadDashboard` |
| 日別・月別の達成率とグラフ | [src/step-chart.js](src/step-chart.js) | `dailyRate`、`renderStepHistory` |
| Excelの列や書式 | [src/step-export.js](src/step-export.js) | `stepWorkbook` |
| 新規登録とログイン | [step-accounts/index.ts](supabase/functions/step-accounts/index.ts) | `register`、`login` |
| ユーザーIDの自動発行 | [ユーザーIDの設定](supabase/migrations/20261210000100_user_numbers.sql) | `user_number` |
| 歩数の保存先やチーム順位の計算 | [supabase/schema.sql](supabase/schema.sql) | `public.steps`、`team_ranking` |
| 管理者が参加者の記録を開く処理と削除の条件 | [参加者管理の設定](supabase/migrations/20261211000100_admin_participants.sql) | `get_step_participant`、`delete_step_participant` |
| 訪問記録とExcelに出すデータの取得 | [訪問記録とExcelの設定](supabase/migrations/20261213000100_step_reports.sql) | `record_step_visit`、`get_step_export` |
| 自動ログアウトと残り1分の案内 | [idle.js](src/idle.js) | `limit`、`check` |
| Androidの15分送信 | [設定画面](src/automate.js)、[配布ファイルの生成](tools/automate/build.ts)、[受信](supabase/migrations/20261218000100_automate.sql) | `automateSync`、`receive_automate_steps` |
| Googleの許可と自動取得 | [画面の操作](src/google-health.js)、[サーバー](supabase/functions/google-health/index.ts) | `resume`、`yesterdaySteps` |
| スマホ側の手順と連携設定 | [step-sync.html](src/step-sync.html)、[step-sync.js](src/step-sync.js) | `sync-agree`、`create_step_sync` |
| スマホからの歩数を受け付ける条件 | [歩数連携用SQL](supabase/migrations/20261215000100_step_sync.sql) | `receive_step_total` |
| 原本の共有と歩数表への書き込み制限 | [設定用SQL](supabase/migrations/20261215000300_shortcuts.sql) | `shortcut_url`、`revoke` |
| GitHubに届いた変更をサイトに反映する手順 | [pages.yml](.github/workflows/pages.yml) | `npm run build`、`deploy-pages` |

[利用者画面](index.html) の「昨日」を押すと、[main.js](src/main.js) の `dateChanged` から処理が始まります。`render()` が表示先を決め、`loadDashboard` が歩数や順位を取得します。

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

管理画面の **利用者画面を見る** を押すと、自分のアカウントで参加者と同じ歩数連携とチーム順位を確認できます。**管理画面へ戻る** で管理操作に戻ります。

## 参加者の詳細と削除

管理画面の **参加者** 一覧で名前を押すと、月ごとの歩数、記録日数、合計と記録日の平均を確認できます。一般参加者の詳細画面の **ユーザーを削除** から、アカウントと全歩数記録を削除できます。

初回は詳細画面の **Supabase で設定用SQLを開く** を押し、Supabase の **Run** で [参加者管理の追加用SQL](supabase/migrations/20261211000100_admin_participants.sql) を一度実行してから、サイトを再読み込みします。

## グラフ・Excel出力・訪問記録

利用者は **記録日** を選んで、その月の **歩数の推移と達成率** を確認できます。管理者は参加者の詳細で同じグラフを見られます。日ごとの達成率は歩数を現在の一日目標で割った割合です。月の達成率は記録した日のうち目標以上に歩いた日の割合です。0歩が記録された日は含め、未取得の日は除きます。

Excel出力と訪問記録の初回設定は、管理画面の **Excel出力と訪問記録の初期設定 → Supabase で設定用SQLを開く** を押し、Supabase の **Run** で [設定用SQL](supabase/migrations/20261213000100_step_reports.sql) を一度実行します。管理画面に戻って再読み込みしてください。

- **歩数データのExcel出力** で期間を選び、**Excelで出力（.xlsx）** を押します。開始日が空欄なら最初の記録から出力します。1人1日につき記録のある日が1行になり、ユーザーID、現在のチーム、記録日、歩数、現在の一日目標、達成率が入ります。表示名と訪問履歴は含みません。
- **参加者 → 訪問の確認日** で、指定日の訪問の有無と最終訪問日を確認できます。設定後にログイン状態でサイトを開くかタブに戻ると、歩数の取得にかかわらず日本時間で1日1件を記録します。訪問記録にはアカウントの識別子と日付のみを保存します。アカウント削除時にその人の訪問記録も削除されます。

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
