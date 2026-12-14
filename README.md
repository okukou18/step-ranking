# 歩数ランキング

スマートフォンから日ごとの歩数を記録し、共通の一日目標に対する達成度とチーム順位を確認できます。日付の基準は日本時間です。同じ日付で再度保存すると、その日の記録が更新されます。チーム順位は選択日の合計歩数で決まり、同じ合計は同順位です。所属を変更すると過去の記録も現在の所属に集計されます。

参加者は表示名とパスワードで登録します。発行された連番のユーザーIDとパスワードでログインできます。Supabase Auth には登録時に生成した内部識別用のアドレスを使います。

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

Node.js 24 を使用します。

```sh
npm ci
cp .env.example .env.local
# .env.local に開発用 Supabase の Project URL と Publishable key を入力
npm run dev
npm run build
```

ローカルでログインを試すには、上記のSQLと `step-accounts` を設定した開発用 Supabase プロジェクトに接続します。
