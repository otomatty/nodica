# Nodica

Nodica（ノディカ）は、角括弧でページをつなぎ、同じノートを複数人で同時に編集できる日本語の Web アプリです。Cloudflare Workers に UI と API をまとめ、プロジェクトごとの Durable Object に本文、編集履歴、メンバー、添付ファイルを保存します。

ページを JSON で取り込んだり、添付ファイルを含む Nodica のバックアップを ZIP で保存・復元したりできます。

![30ページのサンプルを含むホーム画面](docs/images/home.png)

## 起動する

Node.js 24 と npm を用意します。すでにソースを展開した場合は、`package.json` のあるディレクトリで `npm ci` から実行します。ローカルで試す際に Cloudflare アカウントや外部データベースは不要です。

```sh
git clone https://github.com/otomatty/nodica.git
cd nodica
npm ci
npm run dev
```

[http://127.0.0.1:3000](http://127.0.0.1:3000) を開いてください。初回にブラウザ用アカウントと非公開の `my-notes` が作成されます。サンプルの「Nodicaへようこそ」と「記法のサンプル」を開くとすぐに編集できます。空のプロジェクトから始めるには、左上のプロジェクト名から「プロジェクトを作成」を選びます。

**大切なノートを書く前に**、右上のアバターから「ログインとアカウント」を開き、ログインキーを発行してパスワードマネージャーなどに保存してください。別の端末で同じアカウントを開く際に使います。キーを持たず Google 連携もしていない状態で Cookie を失うと、元のアカウントを開けなくなります。

ローカルデータは `.wrangler/state` にあります。ソース配布 ZIP にアカウントやノートは含まれません。開発用プレビュー、ローカル、本番はそれぞれ独立した保存先です。

## 最初に試すこと

1. **新規ページ**を押し、1行目にタイトルを入れます。続けて `[本のリスト]` や `#読書` と書いて次の行へ移ると、リンクが表示されます。
2. オレンジ色の未作成リンクをクリックしてページを作ります。両方のページから、下部の「関連ページ」で行き来できます。
3. プロジェクト名から「メンバーを招待」を開き、編集者か閲覧者の招待リンクを選びます。同じサーバーに接続できる別のブラウザで開くと共同編集を試せます。
4. ヘッダーの検索欄で本文を検索します。複数のプロジェクトに所属している場合は横断検索も使えます。
5. ページ上部の「変更履歴」で過去の編集を比較できます。プロジェクト設定の「ページデータ」から JSON と添付付き ZIP を書き出せます。

| 目的 | ガイド |
| --- | --- |
| 記法、編集、共同作業、キー操作、データ移行 | [使い方](docs/guide.md) |
| Cloudflare への配置、R2、Google 認証、運用上の注意 | [デプロイと運用](docs/deploy.md) |
| API トークン、RSS、読み取り API | [外部ツールとの連携](docs/api.md) |
| 実装構成、権限、上限、互換性の範囲 | [設計と制限](docs/architecture.md) |
| テストの手順、今回確認した範囲 | [検証記録](docs/verification.md) |
| 写真、ライブラリ、参考資料 | [クレジット](docs/credits.md) |

## Cloudflare に配置する

ビルド済み版の ZIP を使う場合は、展開したフォルダの `README.md` または [ビルド済み版の手順](docs/quick-deploy.md) を参照してください。以下はソース版での操作です。

`wrangler.jsonc` の Worker 名と配備先アカウントを確認します。初回の SQLite 対応 Durable Objects の作成は設定に含まれています。標準構成での手動の DB 作成やマイグレーションコマンドは不要です。

```sh
npx wrangler login
npx wrangler whoami
npm run deploy:check
npm run deploy
```

`deploy:check` はローカルのドライランです。最後の `deploy` は実際に Worker を公開します。初期設定では URL にアクセスできる人が新しいアカウントを作れます。個人プロジェクトは非公開で始まります。新規作成のレート制限や社内利用向けのアクセス制御については、公開前に [デプロイと運用](docs/deploy.md) を確認してください。

## 開発用コマンド

| コマンド | 動作 |
| --- | --- |
| `npm run dev` | 本番用 UI をビルドして Wrangler をポート3000で起動 |
| `npm run dev:ui` | 上記の起動中に別のターミナルから Vite のホットリロードを利用 |
| `npm run check` | ブラウザ、Worker、テストの TypeScript 型チェック |
| `npm test` | 記法、リンク、行 ID、差分、認証などの単体テスト |
| `npm run deploy:check` | Vite のビルドと Worker のドライラン |
| `npm run deploy:verify -- <URL>` | デプロイ後の UI、PWA と未認証 API を読み取りだけで検査 |
| `npm run package:deploy` | 型チェックとビルドを実行し、配備用の `.build/nodica-deploy.zip` を作成 |
| `npm run test:e2e` | ビルド済み UI と専用の Wrangler を使うブラウザ・API テスト |
| `npm run test:bindings` | ローカル R2、テスト用 OAuth 設定、作成制限を検証 |
| `npm run verify` | 型チェック、単体テスト、ビルド、ドライラン、両構成の結合テスト |
| `npm run screenshots` | 起動中のローカルアプリの表示を確認し、`.build/screenshots` に保存 |
| `npm run notices` | 本番依存ライブラリのライセンス一覧を再生成 |
| `npm run format` | Prettier でソースを整形 |

ブラウザテストには Chromium が必要です。未導入の場合は `npx playwright install chromium` を実行します。既存の Chromium を使うときは `CHROMIUM_PATH` も指定できます。

## 表示例

デスクトップとスマートフォンに対応しています。初期表示はブルーです。「テーマを変更」で、タイトル帯付きのカードを使うクラシックとサマーを含む7テーマを選べます。

[本文とリンク](docs/images/page.png) ・ [スマートフォン](docs/images/mobile.png) ・ [クラシック](docs/images/classic.png) ・ [サマー](docs/images/summer.png) ・ [リンクグラフ](docs/images/graph.png)

公開サービス固有の課金、法人向け SAML、外部への自動通知、任意の拡張スクリプトの実行などは対象外です。操作や外観、内部 API の完全一致を保証するものではありません。
