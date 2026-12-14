# Hanshiru 公開デモデータ

このディレクトリには、Hanshiru のメタデータ取り込み、画像表示、注釈の保存を確認するための最小限のデモデータだけを置いています。

## 収録ファイル

- `dataset/images/文書1/001-002.jpeg` ：文書 1 の 1 ページ目に使う見開き画像
- `dataset/images/文書1/003-004.jpeg` ：同じ画像を複製した 2 ページ目
- `dataset/images/文書1/005-006.jpeg` ：同じ画像を複製した 3 ページ目
- `dataset/metadata/all-documents.json` ：取り込み対象の文書一覧
- `dataset/metadata/文書1/metadata.json` ：見開き画像 3 件のページメタデータ

元の PDF、教科書画像、OCR 結果、注釈のスナップショット、SQLite データベースは含んでいません。3 件の JPEG は公開デモとして利用できることを確認した同一の画像であり、第三者の教科書データではありません。

## 取り込み手順

アプリを初期化して管理者ユーザーを作成した後、次のコマンドを実行してください。

```sh
HANSHIRU_IMAGE_ROOT=demo-data/dataset/images bun run db:seed:demo
```

管理画面のメタデータ取り込みから確認する場合は、メタデータソースに `demo-data/dataset` を指定します。画像は `HANSHIRU_IMAGE_ROOT=demo-data/dataset/images` を指定して起動したアプリの、認証が必要な `/media/documents/...` ルートから配信されます。
