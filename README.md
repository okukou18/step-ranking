# 歩数ランキング

スマートフォンから日ごとの歩数を記録し、共通の一日目標に対する達成度とチーム順位を確認できます。日付の基準は日本時間です。同じ日付で再度保存すると、その日の記録が更新されます。チーム順位は選択日の合計歩数で決まり、同じ合計は同順位です。所属を変更すると過去の記録も現在の所属に集計されます。

## Supabase の準備

1. [Supabase Dashboard](https://supabase.com/dashboard) で **New project** を押してプロジェクトを作成します。
2. 左メニューの **SQL Editor → New query** を開き、[supabase/schema.sql](supabase/schema.sql) の全文を貼り付けて **Run** を押します。新規プロジェクトで一度実行するセットアップです。歩数は本人だけが読み書きでき、ログイン済みの参加者はチーム単位の集計を見られます。
3. **Authentication → Providers → Email** でメールログインと新規登録を有効にします。メール確認を使う場合は **Confirm email** を有効にし、一般の参加者への確認メール配信用に **Project Settings → Authentication → SMTP Settings** でカスタム SMTP を設定します（画面によっては **Authentication → Email → SMTP Settings**）。Supabase の既定の SMTP は配信先に制限があります。
4. **Authentication → URL Configuration** を開き、**Site URL** に `https://okukou18.github.io/step-ranking/` を入力します。**Redirect URLs → Add URL** にも同じ URL を追加して保存します。独自ドメインを使う場合は、実際の公開 URL に置き換えます。
5. ダッシュボード上部の **Connect** または **Project Settings → API Keys** で **Project URL** と **Publishable key** を取得します。Project URL は **Project Settings → Data API** でも確認できます。公開サイトではブラウザ向けの Publishable key を使用します。

## GitHub Pages への公開

1. この変更一式をリポジトリの `main` に反映します。
2. GitHub のリポジトリで **Settings → Secrets and variables → Actions → Variables → New repository variable** を開き、公開キーを登録します。

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase の Publishable key または従来の `anon` / `public` キー |

   このキーはブラウザに配信されます。Supabase の Secret key や `service_role` キーは登録しないでください。公開時は `https://cihujznpzlrvbalvnbqe.supabase.co` に接続します。別のプロジェクトに接続する場合は、同じ画面で `VITE_SUPABASE_URL` にその Project URL を設定します。

3. **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選びます。Pages の利用可否はリポジトリの公開範囲と GitHub のプランに従います。
4. **Actions → Deploy GitHub Pages → Run workflow** で `main` を選び、**Run workflow** を押します。成功したら実行結果の公開 URL を開きます。以後は `main` への反映で自動公開されます。

## 初回の管理者登録

1. 公開サイトで **アカウントを作成** を押し、管理者として利用するメールアドレスで登録します。メール確認を有効にした場合は確認リンクを開きます。
2. Supabase の **Authentication → Users** でそのユーザーの ID をコピーします。
3. **SQL Editor → New query** を開き、下の UUID を貼り替えて **Run** を押します。

   ```sql
   insert into public.admins (user_id)
   values ('ここに管理者ユーザーのUUID'::uuid)
   on conflict do nothing;
   ```

4. 公開サイトを再読み込みし、ヘッダーの **管理画面** を開きます。直接開く場合は公開 URL の末尾に `#admin` を付けます。
5. **チームを追加** でチームを作成します。参加者が登録したら **参加者のチーム割り当て** で所属を選んで保存します。初期の一日目標は 10,000 歩で、**共通の一日目標** から変更できます。

## ローカル開発

Node.js 24 を使用します。

```sh
npm ci
cp .env.example .env.local
# .env.local に開発用 Supabase の Project URL と Publishable key を入力
npm run dev
npm run build
```

ローカルで登録確認メールのリンクを使う場合は、Supabase の **Redirect URLs** に開発サーバーの URL（通常は `http://localhost:5173/`）を追加します。
