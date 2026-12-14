# Cloudflare へのデプロイと運用

[概要](../README.md) ・ [実装構成](architecture.md) ・ [検証記録](verification.md)

## 開発環境

Node.js 24、npm、空きポート3000を用意します。Wrangler はプロジェクトの開発依存に固定しています。

```sh
npm ci
npm run check
npm test
npm run dev
```

- `http://127.0.0.1:3000` で Worker とビルド済み UI が同時に動きます。開発では一貫して同じホスト名を使ってください。`localhost` と `127.0.0.1` の Cookie と下書きは別です。
- Vite でフロントエンドを編集する場合は上のプロセスを残し、別の端末で `npm run dev:ui` を実行します。Vite の `/api` プロキシは HTTP と WebSocket をポート3000に転送します。
- `npm run dev:cloud` はビルド済みの `dist` を使って `0.0.0.0:3000` にバインドします。認証付き開発環境でプレビューを提供する場合のコマンドです。インターネット上に Wrangler の開発サーバーを直接公開しないでください。
- ローカルのリバースプロキシで TLS を終端して Host が書き換わる場合に限り、`--var LOCAL_ORIGIN:https://preview.example.org` の形式で正確な HTTPS オリジンを指定できます。本番には不要です。
- 標準のローカルデータは `.wrangler/state`、テストデータは `.wrangler/e2e` と `.wrangler/e2e-bindings` に分かれます。Worker のデプロイでこれらの中身がアップロードされることはありません。

## 初回デプロイ

1. Cloudflare アカウントで Workers と SQLite 対応 Durable Objects が利用可能か確認します。`wrangler.jsonc` の `name` を対象の環境に合わせます。同じアカウントの既存 Worker と名前が衝突しないことを確認してください。
2. このアプリは初回訪問者のアカウントと個人プロジェクトを自動作成します。**組織内に限定したい場合**は公開前に Cloudflare Access などを設定し、許可されたホスト以外の `workers.dev` URL やプレビュー URL からも迂回できない構成にしてください。一般公開時はレート制限と費用アラートを検討してください。
3. 下のコマンドでアカウントを確認し、ドライラン後に配置します。ビルドと型チェック、テストの手順は [検証記録](verification.md) にあります。

```sh
npx wrangler login
npx wrangler whoami
npm run deploy:check
npm run deploy
```

`npm run deploy:check` は `.build/worker` に送信予定の Worker を作ります。`npm run deploy` は実際に Workers Static Assets と Worker を公開し、初回には `v1` のマイグレーションで `Directory` と `Project` を作成します。クラス名と既存のマイグレーションタグを後から書き換えず、変更時には新しいマイグレーションを追加してください。

CI では保護された環境に `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を設定できます。Cloudflare の管理資格情報をブラウザ用の `VITE_*` やリポジトリに置かないでください。

## 旧版からの更新

新規デプロイの Worker 名は `nodica` です。旧版のデータを使い続ける場合は、更新前に未送信の編集を保存し、プロジェクトごとに添付付き ZIP を書き出しておきます。

- 既存環境を更新する場合は、従来の Worker 名、Cloudflare アカウント、Durable Objects の名前空間、R2 を使用中ならそのバケットを維持します。ローカルでは以前の Worker 名と `.wrangler/state` の保存先を維持してください。
- 同じブラウザと URL で開くと、Nodica は以前のセッション Cookie を更新し、旧形式の下書きを読み込めます。発行済みのログインキーと読み取り用 API トークンも有効期限や失効状態に従って利用できます。
- 新しい Worker に移る場合は、新規プロジェクトに [JSON または ZIP をインポート](guide.md)します。アカウント、アクセス権、変更履歴はこの方法では引き継がれません。メンバーを改めて招待してください。

## 新規アカウントを空のプロジェクトで始める

初期値では30ページのサンプルを作成します。無効にするときは `wrangler.jsonc` のトップレベルに下の設定を追加して再配置します。既存ページには影響しません。

```json
{
  "vars": { "SEED_STARTER": "false" }
}
```

ローカルではプロジェクト直下の `.dev.vars` に `SEED_STARTER="false"` と書いて Wrangler を起動し直せます。サンプルを前提とするブラウザテストを実行するときは既定設定を使ってください。

## 添付ファイルを R2 に保存する場合

標準構成は SQLite に添付の実データを分割保存します。ファイル利用が多い場合は、対象アカウントで R2 を有効にし、非公開バケットを作成してください。バケットの名前は利用先に合わせて変更します。

```sh
npx wrangler r2 bucket create my-nodica-files
```

`wrangler.jsonc` のトップレベルに次を追加します。既存の `assets`、`durable_objects`、`migrations` は残します。

```json
{
  "r2_buckets": [
    { "binding": "FILES", "bucket_name": "my-nodica-files" }
  ]
}
```

`npm run deploy:check` で `FILES` を確認してから再配置します。ファイルの読み取りはプロジェクトの権限を検査する `/api/files/…` を通してください。アプリが公開用リンクを発行するためにバケット自体を公開する必要はありません。

保存方式は各ファイルに記録します。R2 を後から追加した場合、既存の SQLite 添付も引き続き読めます。既存データの一括移送は自動では行いません。過去に R2 で保存したファイルを読むには同一バケットの `FILES` バインドが必要です。バケットを切り替える前にデータ移行を済ませてください。

## Google ログインを有効にする場合

ログインキーの仕組みは追加設定なしで動きます。必要な場合だけ、Google Cloud で OAuth 同意画面とウェブアプリケーション用の OAuth クライアントを用意します。

1. 承認済みリダイレクト URI に `https://利用するホスト/api/session/google/callback` を正確に登録します。別のホストで動かす場合はその URI も登録します。
2. 対象 Worker に以下の2項目を登録します。コマンドのプロンプトで入力し、設定値をソースやシェル履歴に残さないでください。

```sh
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

3. 「ログインとアカウント」で Google ログインを選びます。両方の設定があるときだけボタンが表示されます。
4. 初めて利用する Google アカウントは現在のアカウントに紐付きます。別のアカウントに紐付いた Google アカウントを選ぶと、そちらへ切り替わります。切り替え前に今のログインキーを保管してください。

認可コードと PKCE を使い、ステートをブラウザのセッションと照合します。アプリ側にプロバイダーのアクセストークンを永続保存しません。Google ログインの有効化だけでは、新規訪問者のブラウザ用アカウント作成を禁止できません。

## 公開後の確認

- 新しいブラウザで開き、ログインキーを保管します。別のブラウザで同じキーからログインできることを確認します。
- 非公開プロジェクトの URL が、メンバー以外に本文を返さないことを確認します。閲覧者、編集者の招待をそれぞれ試し、編集ロックの効き方も確認します。
- 別アカウントと同じページを開き、共同編集、再読込、履歴、添付の取得を確認します。プロキシを利用する場合は WebSocket の Upgrade が通ることを確認してください。
- R2 使用時には実バケットのオブジェクトと権限、Google 使用時には実際のコールバックとログインを検証します。
- ロールバックや大きな変更の前には JSON または ZIP を取得し、別の非公開プロジェクトで復元を検証してください。ページ書き出しの範囲外にあるアカウント、設定、履歴の災害復旧にはストレージごとの保全計画が必要です。

## 運用時の注意

- ブラウザセッションは90日間有効です。利用中は概ね30日ごとに期限を延長します。ログインキーの再発行で古いキーが失効します。すでにログインしている他端末のセッションはそのままです。
- 招待 URL、ログインキー、API トークン、ダウンロードした監査ログは第三者に公開しないでください。アクセスログやトレースで機密 URL を保存しないよう、運用先のログ設定を確認してください。
- 外部の画像、地図、埋め込み動画は閲覧者のブラウザから相手側へのリクエストを伴います。社内のコンテンツはアプリ内添付を推奨します。
- 変更履歴とアーカイブは自動で消去されません。SQLite の容量と R2 の使用量、Worker の CPU 時間、同時接続数を監視してください。料金や利用上限は契約および Cloudflare の現行仕様によって異なります。

参考資料は [Workers 設定](https://developers.cloudflare.com/workers/wrangler/configuration/)、[Durable Objects](https://developers.cloudflare.com/durable-objects/)、[R2 の Worker バインド](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/)、[Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/) にあります。
