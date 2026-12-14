# 読み取り API と外部ツール

[概要](../README.md) ・ [デプロイ](deploy.md) ・ [権限と制限](architecture.md)

Nodica を配置したホストに対して使用します。外部ツール向けの読み取り API と検索 API です。非公開ページを読むには、その環境で発行したトークンが必要です。

## 認証

公開プロジェクトの読み取りは認証なしで行えます。非公開プロジェクトではメンバーのブラウザセッション、またはメンバーの読み取り専用トークンを使用します。

1. 右上のアバターで「APIトークン」を開きます。
2. 用途と有効期間を選択して作成し、表示された値を安全に保管します。トークンは `nodica_read_` で始まります。
3. HTTP の `Authorization` ヘッダーに `Bearer` と半角空白を付けて指定します。
4. 使い終えたら発行画面で失効させます。プロジェクトから除外された場合も、そのプロジェクトの非公開データにはアクセスできなくなります。

トークンは発行者が読める全プロジェクトに適用されます。個別プロジェクトだけに権限を絞る機能はありません。URL や公開コードに埋め込まず、利用先のシークレット機能を使ってください。ログインキーはアカウントへのログイン用で、読み取りトークンとは用途が異なります。

`Authorization` を指定すると、ブラウザの Cookie よりもトークンによる認証を優先します。無効なトークンには、ブラウザでログインしていても HTTP 401 が返ります。

## 例

次は Bash での例です。アプリを開いた URL の最初のパス要素を `PROJECT` に指定してください。日本語のページ名は URL エンコードします。空白の代わりにアンダースコアも使えます。

```sh
BASE='http://127.0.0.1:3000'
PROJECT='team-notes'
TITLE=$(node -p "encodeURIComponent('開発メモ')")
read -rs -p 'Read token ' NODICA_TOKEN
printf '\n'
curl --fail-with-body -sS -H "Authorization: Bearer $NODICA_TOKEN" \
  "$BASE/api/pages/$PROJECT?skip=0&limit=20"
curl --fail-with-body -sS -H "Authorization: Bearer $NODICA_TOKEN" \
  "$BASE/api/pages/$PROJECT/$TITLE/text"
curl --fail-with-body -sS -H "Authorization: Bearer $NODICA_TOKEN" \
  --get --data-urlencode 'q=開発 メモ' "$BASE/api/projects/$PROJECT/search"
unset NODICA_TOKEN
```

## エンドポイント

表中の `{project}` はプロジェクトの URL 名、`{title}` はページの URL 上のタイトルです。すべて `GET` で取得します。

一覧や詳細の `title` は画面の表示名、`path` はページにアクセスするときの名前です。同じタイトルが複数ある場合は `path` に番号が付きます。たとえば `title` が「会議」で `path` が「会議 3」の場合、URL では「会議_3」をパーセントエンコードして使えます。

| パス | 内容 |
| --- | --- |
| `/api/pages/{project}?skip=0&limit=100` | 一覧。`count` に全件数、`pages` に指定範囲を返します。既定100件、最大1,000件 |
| `/api/pages/v2/{project}/{title}` | タイトル、メタデータ、行ごとの本文・ID・更新者・時刻、リンクと関連ページ |
| `/api/pages/v2/{project}/{title}/links1hop` | 直接リンクでつながるページ、未作成リンク |
| `/api/pages/v2/{project}/{title}/links2hop` | 共通リンクをキーにしたグループ別の関連ページ |
| `/api/pages/{project}/{title}/text` | タイトル行を含む UTF-8 プレーンテキスト |
| `/api/pages/{project}/{title}/icon` | 最初の画像へのリダイレクト。画像がなければ404 |
| `/api/code/{project}/{title}/{fileName}` | 同じ名前のコードブロックを出現順に結合したテキスト |
| `/api/projects/{project}/search?q={words}` | 全文検索。ページ ID、タイトル、パス、抜粋、更新日時 |
| `/api/projects/{project}/search?ids=1&q={words}` | 一致したページ ID の配列 |
| `/api/files/{project}/{id}` | 添付本体。単一のバイト範囲指定に対応 |
| `/api/feed/{project}` | 更新順に30件の RSS 2.0 |

ページ一覧、ページ詳細、詳細の行の `created` または `updated` は Unix 秒です。独自検索 API の `updated`、ピンの並べ替え用の `pin` はミリ秒です。画像パスが `/` から始まる場合はアプリのオリジンと組み合わせてください。外部ドメインへのリダイレクトに認証ヘッダーを転送しないでください。

認証が必要な場合や期限切れのトークンには401、権限不足には403、該当データが存在しない場合には404を返します。通常のエラー本文は `{"error":"説明"}` です。トークンではログイン、設定変更、ページ編集、履歴や監査ログの取得、WebSocket 接続はできません。

## ブラウザからのページ作成

`/{project}/{title}` の URL を開くと、存在するページを表示します。未作成かつ編集権限がある場合は「このページを作成」を選べます。`?body=` で URL エンコードした本文を渡せます。既存のページに渡した場合は確認後に末尾へ追記します。

本文を URL に載せると履歴やログに残る可能性があります。機密情報を含むデータはページ上で編集してください。
