# Nodica ビルド済み版

この ZIP には Cloudflare Workers 用の JavaScript、ブラウザ用ファイル一式、`wrangler.jsonc` が入っています。サンプル以外の既存データ、アカウント情報、秘密鍵は含みません。

## 手元で試す

Node.js 24 と npm を用意します。ZIP を展開して `nodica-deploy` ディレクトリに移動し、次のコマンドを実行してください。初回は npx が Wrangler のインストールを確認します。アプリ本体はビルド済みです。

```sh
npx wrangler@4.173.1 dev --local --ip 127.0.0.1 --port 3000
```

[ローカルのアプリを開く](http://127.0.0.1:3000)。最初に、使用中のブラウザ用のアカウントと非公開のプロジェクトが作られます。サンプルの「Nodicaへようこそ」を開き、文章を編集したり、`[新しいページ]` と書いてページ同士をつないだりできます。

**継続して使う場合**は右上のアバターから「ログインとアカウント」を開き、ログインキーを発行してパスワードマネージャーなどに保存します。ローカルのデータは `.wrangler/state` に保存されます。ローカル起動を終了するときは `Ctrl + C` を押します。

## Cloudflare で公開する

1. `wrangler.jsonc` の `name` を確認し、同一アカウントの既存 Worker を意図せず更新しないようにしてください。標準ではプロジェクト単位で SQLite 対応の Durable Objects を使います。R2 バケットの事前作成は不要です。
2. 初回アクセス時に誰でも新しいアカウントを作れます。利用者を限定する場合は Cloudflare Access などでホストへのアクセスを制限し、`workers.dev` やプレビューの URL からも保護される構成を準備してください。料金と利用上限はアカウントの契約内容に従います。
3. 配備先を確認し、ローカルのドライランを実行します。

```sh
npx wrangler@4.173.1 login
npx wrangler@4.173.1 whoami
npx wrangler@4.173.1 deploy --dry-run
```

4. `DIRECTORY`、`PROJECTS`、`CREATION_LIMITER`、`ASSETS` の4つのバインドが表示されることを確認します。次のコマンドを実行すると、実際に Cloudflare に公開されます。

```sh
npx wrangler@4.173.1 deploy
```

5. 表示された URL で開き、ページの作成、再読み込み、共有範囲、招待、共同編集を確認してください。本番のアカウントとデータはローカルとは別に作られます。移行にはプロジェクト設定の「ページデータ」で JSON または添付付き ZIP を使えます。

公開後に `node check-deployment.mjs https://nodica.example.com` の URL を実際のデプロイ先に置き換えて実行すると、画面配信と未認証時の API の応答を検査できます。テスト用のアカウントやノートは作成しません。

## 構成と注意事項

- `worker/index.mjs` は Worker 用のモジュールです。`dist/` は Worker とともに配信する静的ファイルです。アプリ内の API と共同編集には Worker の起動が必要です。
- サンプル30ページが不要な場合は、`wrangler.jsonc` のトップレベルに `"vars": { "SEED_STARTER": "false" }` を設定してください。新規アカウントから有効になります。
- 新規アカウントの作成は接続元 IP ごと、追加プロジェクトの作成要求はアカウントごとに、Cloudflare の各拠点でそれぞれ60秒に60回を上限としています。
- 認証や R2 を追加する場合やアプリを編集する場合は、ソース版の `docs/deploy.md`、`docs/architecture.md`、`docs/guide.md` に詳細があります。既存のクラス名やマイグレーションタグを変更すると、データを読み取れなくなることがあります。
- 写真と実装の参考資料は同梱の `CREDITS.md`、ライブラリの通知は `dist/THIRD-PARTY-NOTICES.txt` にあります。
