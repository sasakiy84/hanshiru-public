# Hanshiru 公開デモデータ

このdirectoryには、Hanshiruのmetadata import、画像表示、annotation保存を確認するための最小デモデータだけを置く。

## 内容

- `dataset/images/文書1/001-002.jpeg`: 文書1の1ページ目を左、2ページ目を右に配置した見開き画像
- `dataset/metadata/all-documents.json`: import対象documentの一覧
- `dataset/metadata/文書1/metadata.json`: 見開き画像1枚のpage metadata

元のPDF、教科書画像、OCR結果、annotation snapshot、SQLite DBは含まない。`001-002.jpeg`は公開デモとして使用できることを確認した画像であり、第三者の教科書データではない。この画像は`LICENSE`に記載したCC0 1.0 Universalで提供する。

## 取り込み

アプリを初期化してadmin userを作成した後、次のコマンドを実行する。

```sh
HANSHIRU_DATASET_ROOT=demo-data/dataset bun run db:seed:demo
```

metadata import画面から確認する場合は、metadata sourceに`demo-data/dataset`を指定する。画像は`HANSHIRU_DATASET_ROOT=demo-data/dataset`で起動したアプリの認証付き`/media/documents/...` routeから配信される。
