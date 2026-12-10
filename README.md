# 歩数ランキング

スマートフォンから日ごとの歩数を記録し、共通の一日目標に対する達成度とチーム順位を確認できます。日付の基準は日本時間です。同じ日付で再度保存すると、その日の記録が更新されます。チーム順位は選択日の合計歩数で決まり、同じ合計は同順位です。所属を変更すると過去の記録も現在の所属に集計されます。

参加者は表示名とパスワードで登録します。発行された連番のユーザーIDとパスワードでログインできます。Supabase Auth には登録時に生成した内部識別用のアドレスを使います。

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

1. 公開サイトで **アカウントを作成** を押し、発行されたユーザーIDを控えます。既存アカウントを管理者にする場合は `public.profiles` でその番号を確認します。
2. **SQL Editor → New query** を開きます。下の例はユーザーID `1` を管理者にします。自分のユーザーIDを確認して、`1` の部分にその番号を入れて **Run** を押します。

   ```sql
   insert into public.admins (user_id)
   select id from public.profiles where user_number = 1
   on conflict do nothing;
   ```

3. 公開サイトを再読み込みし、ヘッダーの **管理画面** を開きます。直接開く場合は公開 URL の末尾に `#admin` を付けます。
4. **チームを追加** でチームを作成します。参加者が登録したら **参加者のチーム割り当て** で所属を選んで保存します。初期の一日目標は 10,000 歩で、**共通の一日目標** から変更できます。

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
