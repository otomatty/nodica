# クレジットと参考資料

[概要](../README.md)

Nodica は Cosense の挙動を公開情報から調べて開発した独立実装です。Cosense、Scrapbox、Helpfeel、Cloudflare などの名称と商標はそれぞれの権利者に帰属します。アプリ内のサンプルは架空のチームとノートです。公式サービスの実データや非公開コードを含みません。

## 記法と操作の参考

- [Cosense の使い方](https://scrapbox.io/help-jp/Cosenseの使い方)
- [ブラケティング](https://scrapbox.io/help-jp/ブラケティング) と [ページをリンクする](https://scrapbox.io/help-jp/ページをリンクする)
- [ページを作る](https://scrapbox.io/help-jp/ページを作る) と [ページタイトルを変更してもリンクは切れない](https://scrapbox.io/help-jp/ページタイトルを変更してもリンクは切れない)
- [関連ページリスト](https://scrapbox.io/help-jp/関連ページリスト)、[2 hop search](https://scrapbox.io/help-jp/2_hop_search)、[Smart Context](https://scrapbox.io/help-jp/Smart_Context)
- [アウトライン編集](https://scrapbox.io/help-jp/アウトライン編集)、[テロメア](https://scrapbox.io/help-jp/テロメア)、[ショートカットキー](https://scrapbox.io/help-jp/ショートカットキー)
- [コードブロック](https://scrapbox.io/help-jp/コードブロック)、[数式](https://scrapbox.io/help-jp/数式)、[Mermaid](https://scrapbox.io/help-jp/Mermaid)
- [テーマを変更する](https://scrapbox.io/help-jp/テーマを変更する)、[ページをピン止めする](https://scrapbox.io/help-jp/ページをピン止めする)、[API](https://scrapbox.io/help-jp/API)

## 画面の素材

マーク、カバー用のイラスト、アバターはプロジェクト内の SVG として実装しました。操作用のアイコンには Lucide を使用しています。ドキュメントの画像はこのアプリをローカルで実行して撮影したものです。

サンプルの写真は [Unsplash License](https://unsplash.com/license) に従って利用しています。元画像へのリンクを示します。ホーム画面では同梱したファイルを使用します。

| ファイル | 配信元 |
| --- | --- |
| `public/covers/coffee.jpg` | [Unsplash 1495474472287-4d71bcdd2085](https://images.unsplash.com/photo-1495474472287-4d71bcdd2085) |
| `public/covers/desk.jpg` | [Unsplash 1497366811353-6870744d04b2](https://images.unsplash.com/photo-1497366811353-6870744d04b2) |
| `public/covers/film.jpg` | [Unsplash 1452587925148-ce544e77e70d](https://images.unsplash.com/photo-1452587925148-ce544e77e70d) |
| `public/covers/forest.jpg` | [Unsplash 1473448912268-2022ce9509d8](https://images.unsplash.com/photo-1473448912268-2022ce9509d8) |
| `public/covers/japan.jpg` | [Unsplash 1528164344705-47542687000d](https://images.unsplash.com/photo-1528164344705-47542687000d) |
| `public/covers/kyoto.jpg` | [Unsplash 1493976040374-85c8e12f0c0e](https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e) |
| `public/covers/lake.jpg` | [Unsplash 1501785888041-af3ef285b470](https://images.unsplash.com/photo-1501785888041-af3ef285b470) |
| `public/covers/mountain.jpg` | [Unsplash 1464822759023-fed622ff2c3b](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b) |
| `public/covers/ocean.jpg` | [Unsplash 1518837695005-2083093ee35b](https://images.unsplash.com/photo-1518837695005-2083093ee35b) |

## ライブラリ

- React、Vite、CodeMirror 6、Yjs、y-codemirror.next
- [@progfay/scrapbox-parser](https://www.npmjs.com/package/@progfay/scrapbox-parser)、KaTeX、Mermaid、highlight.js
- Lucide、Zod、fflate、Cloudflare Workers と Wrangler、Playwright

バージョンは [package-lock.json](../package-lock.json) に固定しています。本番用の直接・間接依存に付属するライセンスと通知を [THIRD-PARTY-NOTICES.txt](../public/THIRD-PARTY-NOTICES.txt) にまとめました。依存関係の更新時は `npm run notices` で再生成できます。
