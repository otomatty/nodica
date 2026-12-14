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
- 標準のローカルデータは `.wrangler/state`、テストデータは `.wrangler/e2e`、`.wrangler/e2e-bindings`、`.wrangler/e2e-limits` に分かれます。Worker のデプロイでこれらの中身がアップロードされることはありません。

## 初回デプロイ

1. Cloudflare アカウントで Workers と SQLite 対応 Durable Objects が利用可能か確認します。`wrangler.jsonc` の `name` を対象の環境に合わせます。同じアカウントの既存 Worker と名前が衝突しないことを確認してください。
2. このアプリは初回訪問者のアカウントと非公開の個人プロジェクトを自動作成します。**組織内に限定したい場合**は公開前に Cloudflare Access などを設定し、許可されたホスト以外の `workers.dev` URL やプレビュー URL からも迂回できない構成にしてください。一般公開時は新規作成の上限を確認し、費用アラートを検討してください。
3. 下のコマンドでアカウントを確認し、ドライラン後に配置します。ビルドと型チェック、テストの手順は [検証記録](verification.md) にあります。

```sh
npx wrangler login
npx wrangler whoami
npm run deploy:check
npm run deploy
```

`npm run deploy:check` は `.build/worker` に送信予定の Worker を作ります。`npm run deploy` は実際に Workers Static Assets と Worker を公開し、初回には `v1` のマイグレーションで `Directory` と `Project` を作成します。クラス名と既存のマイグレーションタグを後から書き換えず、変更時には新しいマイグレーションを追加してください。

リモート開発環境でブラウザのコールバックを受け取れない場合は、通常の `npx wrangler login` の代わりに `npx wrangler login --device --browser=false --scopes account:read user:read workers_scripts:write` を使えます。自分が開始した操作のコードを Cloudflare 公式の認証画面に入力し、権限を確認してください。コードが失効した場合は同じコマンドで再発行します。認証後は `npx wrangler whoami` でデプロイ先を確認してください。

CI では保護された環境に `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を設定できます。Cloudflare の管理資格情報をブラウザ用の `VITE_*` やリポジトリに置かないでください。

更新時は同じ Cloudflare アカウント、Worker 名、Durable Objects の名前空間と添付の保存先を使います。別環境にページを移すには [JSON または ZIP](guide.md#json-と-zip-の使い分け) を使います。アカウント、アクセス権、変更履歴はこの方法では移行できません。

## 新規作成のレート制限

標準設定では [Workers Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) の `CREATION_LIMITER` を使用します。新しいアカウントの作成は接続元 IP ごと、追加プロジェクトの作成要求はアカウントごとに、それぞれ60秒に60回を上限とします。カウンターにはハッシュ化したキーを渡します。既存のセッション、ログインキーの使用、ノートの編集はこの上限に含みません。

上限を超えた場合は HTTP 429 と `Retry-After: 60` を返します。人数の多い拠点などで IP を共有する場合は `wrangler.jsonc` の `ratelimits[0].simple.limit` を調整してください。Cloudflare の拠点別の制御なので、全拠点の合計や費用の上限は保証されません。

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

デプロイに使ったビルドを残したまま、Wrangler が出力した URL を指定します。

```sh
npm run deploy:verify -- https://nodica.example.com
```

検査は GET だけを使い、HTML から参照する JavaScript と CSS、Service Worker の SHA-256 をローカルと照合します。マニフェストと未ログイン時の API の応答も確認します。アカウントやノートは作成しません。Cloudflare Access で保護した環境では、検査用クライアントも認証が必要なので、許可されたブラウザで下記の確認を行ってください。

- 新しいブラウザで開き、ログインキーを保管します。別のブラウザで同じキーからログインできることを確認します。
- 非公開プロジェクトの URL が、メンバー以外に本文を返さないことを確認します。閲覧者、編集者の招待をそれぞれ試し、編集ロックの効き方も確認します。
- 別アカウントと同じページを開き、共同編集、再読込、履歴、添付の取得を確認します。プロキシを利用する場合は WebSocket の Upgrade が通ることを確認してください。
- R2 使用時には実バケットのオブジェクトと権限、Google 使用時には実際のコールバックとログインを検証します。
- ロールバックや大きな変更の前には JSON または ZIP を取得し、別の非公開プロジェクトで復元を検証してください。ページ書き出しの範囲外にあるアカウント、設定、履歴の災害復旧にはストレージごとの保全計画が必要です。

## 運用時の注意

- ブラウザセッションは90日間有効です。利用中は概ね30日ごとに期限を延長します。ログインキーの再発行で古いキーが失効します。すでにログインしている他端末のセッションはそのままです。
- 招待 URL、ログインキー、API トークン、ダウンロードした監査ログは第三者に公開しないでください。リクエスト URL に含まれる招待情報を保護するため、標準設定では Workers の呼び出しログを無効にしています。別途設定するアクセスログやトレースでも機密 URL の取り扱いに注意してください。
- 外部の画像、地図、埋め込み動画は閲覧者のブラウザから相手側へのリクエストを伴います。社内のコンテンツはアプリ内添付を推奨します。
- 変更履歴とアーカイブは自動で消去されません。SQLite の容量と R2 の使用量、Worker の CPU 時間、同時接続数を監視してください。料金や利用上限は契約および Cloudflare の現行仕様によって異なります。

参考資料は [Workers 設定](https://developers.cloudflare.com/workers/wrangler/configuration/)、[Durable Objects](https://developers.cloudflare.com/durable-objects/)、[R2 の Worker バインド](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/)、[Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/) にあります。
