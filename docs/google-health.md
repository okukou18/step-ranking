# Google Health と歩数ランキングをつなぐ

専用アプリを使わずに、Google Health へ同期済みの歩数を前日ごとに取り込む機能です。管理者が一度設定すると、参加者はサイトの **歩数連携 → Google アカウントで連携** から許可できます。手入力と従来の連携も引き続き使えます。

## 最初に確かめること

**Google アカウントを持っているだけでは歩数は届きません。** Google Health のサービスで、昨日の歩数を利用できるアカウントが必要です。参加者の端末にある記録をウェブサイトから直接読む機能はありません。

- **iPhone** でヘルスケアの歩数を使う場合、対応アプリ・サービスを通して Google Health にも歩数が届く必要があります。ヘルスケアのプロフィールから「アプリとサービス」で歩数の読み出し許可を確認できます。連携先が一覧にない場合や、端末内だけの歩数を利用する場合は、サイト内の **端末から送信 → iPhone** のショートカットか手入力が使えます。
- **Android** で Google Fit を使う場合、端末の設定で「ヘルスコネクト」を検索し、アプリの権限と歩数の記録を確認します。Google Fit に歩数が表示されていても、Google Health のクラウドに歩数が同期されていない場合は取得できません。
- Google の許可画面では「アクティビティとフィットネス」の読み取りを求めます。サイトが問い合わせる健康情報は前日分の歩数だけです。Google のメールアドレスや表示名を取得する処理はありません。
- 利用可能なサービス、同期経路、Google の承認要件はアカウントや端末により異なります。研究参加者への案内前に両方の端末で試し、歩数の違いや同意の内容を確認してください。

## 1　管理者が Google Cloud で設定する

1. [Google Cloud のプロジェクト作成](https://console.cloud.google.com/projectcreate) を開き、管理用の Google アカウントでログインします。既存の研究用プロジェクトを使う場合は、そのプロジェクトを選択します。
2. **API とサービス → ライブラリ** で [Google Health API](https://console.cloud.google.com/apis/library/health.googleapis.com) を探し、**有効にする** を押します。Google Fit の旧 Fitness API は使いません。利用申請が表示されたら案内を確認します。利用資格や承認が得られるまでサイトでの実データの取得はできません。
3. [Google Auth Platform](https://console.cloud.google.com/auth/overview) の **開始** を押し、アプリ名、サポート窓口、対象ユーザー、管理担当者の連絡先を登録します。初めて試す場合は **対象 → テストユーザー → ユーザーを追加** から自分のテスト用 Google アカウントを追加します。
4. **データアクセス → スコープを追加または削除** で下記の読み取り権限だけを選択し、保存します。

   `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly`

5. **クライアント → クライアントを作成** で **ウェブ アプリケーション** を選びます。**承認済みのリダイレクト URI → URI を追加** に下記を末尾のスラッシュまで入れて **作成** を押します。

   `https://okukou18.github.io/step-ranking/`

6. 表示された **クライアント ID** と **クライアント シークレット** は次の手順で Supabase に直接登録します。チャットや GitHub、サイトの入力欄にシークレットを貼らないでください。

テスト公開では Google の許可が通常7日で切れる場合があります。研究での継続運用には、Google の公開設定、アプリやドメインの確認、利用目的やプライバシーポリシーの提示、必要な審査を済ませてください。研究の説明と同意書にも取得項目、利用目的、保管期間、解除・削除手順を反映してください。

## 2　管理者が Supabase に登録する

1. [Supabase の Secrets](https://supabase.com/dashboard/project/cihujznpzlrvbalvnbqe/functions/secrets) を開きます。**Edge Functions → Secrets** で次の2つを追加し **Save** を押します。

   | Name に入れる名前 | Value に入れる内容 |
   | --- | --- |
   | `GOOGLE_HEALTH_CLIENT_ID` | Google で発行したクライアント ID |
   | `GOOGLE_HEALTH_CLIENT_SECRET` | Google で発行したクライアント シークレット |

2. [歩数ランキングの管理画面](https://okukou18.github.io/step-ranking/#admin) で **Google Health 連携の設定 → プログラムをコピー** を押します。
3. [Supabase の Edge Functions](https://supabase.com/dashboard/project/cihujznpzlrvbalvnbqe/functions) で **Deploy a new function → Via Editor** を選びます。関数名を `google-health` にし、最初からあるサンプルを全部選択してコピーした [プログラム](../supabase/functions/google-health/index.ts) に置き換え、**Deploy function** を押します。既存の `step-accounts` は変更しません。
4. 作成した **google-health → Details** の **Verify JWT with legacy secret** をオフにして保存します。この関数だけが対象です。関数内で本人操作は Supabase のログイン情報を照合し、定期実行は有効期間2分の使い捨ての合言葉で照合します。これがオンのままだとログインしていない定期実行は開始できません。
5. サイトの **Google Health 連携の設定 → 設定用SQLをコピー** を押します。[Supabase の SQL Editor](https://supabase.com/dashboard/project/cihujznpzlrvbalvnbqe/sql/new) で **New query** を開き、[設定用SQL](../supabase/migrations/20261215000200_google_health.sql) を貼って **Run** を押します。この処理は Supabase の定期実行機能と HTTP 送信機能を有効にします。
6. 成功したらサイトを更新し、**利用者画面を見る → 歩数連携** を開きます。「設定待ち」が消えていればデータベース側の準備は完了です。

## 3　自分のアカウントで試す

1. [サイト](https://okukou18.github.io/step-ranking/) で自分の数字のユーザーIDでログインします。**歩数連携** の説明を確認し、同意する場合はチェックを入れて **Google アカウントで連携** を押します。
2. 歩数のある Google アカウントを選び、読み取りを許可します。同じタブで10分以内にサイトへ戻ってください。
3. 初回はその場で昨日の歩数を取得します。**昨日** を押し、端末の歩数と比較します。手入力や従来の方法ですでに記録がある場合は、0歩でもその記録を優先します。未同期なら同期後に **昨日の歩数を確認する** で再試行できます。
4. 翌日はサイトを開かずに朝を迎え、午前中に **歩数連携** で最終結果を確認します。定期実行は日本時間の朝6時以降、10分ごとに最大15人ずつ処理します。未同期や一時的な取得失敗の場合は約3時間後に再試行します。日付を過ぎて取り込めなかった記録は手入力してください。自動取得だけでは訪問日は増えません。

## 許可を取り消す

**歩数連携 → Google Health の連携を解除** を押すと、サイトが再取得に使う暗号化された鍵が消えます。過去の歩数は残ります。[Google アカウントの接続管理](https://myaccount.google.com/connections) から Google 側の許可も取り消せます。従来の端末連携は別の設定です。併用していた人は必要に応じて両方解除します。

サイト側の期限は最長180日です。Google 側の許可の失効やシークレットの変更時は、サイトの連携を解除し、改めて許可してください。

## 開発者向けの確認先

[Google Health API](https://developers.google.com/health) の [公式 v4 仕様](https://github.com/googleapis/google-api-python-client/blob/main/googleapiclient/discovery_cache/documents/health.v4.json) で `users/me/dataTypes/steps`、`dataPoints:rollUp`、`StepsRollupValue` を参照してください。`DataSource.platform` にある取り込み元は、どのスマホでも自動同期されることを保証するものではありません。

- `npm test` でデータベースの権限・日付・再送・定期実行の依頼をテストします。
- `deno test --node-modules-dir=none tests/google-health-edge.test.ts` で Google の応答を模擬したサーバー処理をテストします。
- 別のサイトで使う場合は関数の戻り先URLと設定用SQLの送信先URLを必ず自分のプロジェクトに合わせてください。
