# Hanshiru

[English](README.md)

Hanshiruは、文書画像に矩形、グループ、関連を付けて保存するSvelteKitアプリケーションである。作業者は割り当てられたtask pageを編集し、管理者は文書、利用者、カテゴリ、取り込み元、レビューワークフロー、ユーザー行動ログを管理する。`/login`以外のすべての画面はログインを必要とする。

![Hanshiruのアノテーション画面](readme-assets/screenshot-1.png)

## 主な機能

- 文書画像上の矩形を作成、拡大縮小、カテゴリ分類、グループ化し、relationを設定できる。
- 異なるページにある矩形やグループの間にcross-page relationを作成できる。
- 未保存の編集を、現在のブラウザページ内でundo、redoできる。
- Optimistic concurrencyを保ちながらannotationを保存する。
- ユーザー、カテゴリ、relation/group type、取り込み元、task workflowを管理する。
- ログイン済みページ遷移とserver側の変更を管理者の行動ログで確認する。
- OpenAI-compatible VLM endpointからrelation/group type候補を取得する。

### アノテーション機能

| Cross-page relation                                              | 矩形のカテゴリ選択                                    |
| ---------------------------------------------------------------- | ----------------------------------------------------- |
| ![Cross-page relationの対象選択](readme-assets/screenshot-2.png) | ![矩形カテゴリの選択](readme-assets/screenshot-3.png) |

### 管理機能

| ユーザー                                        | カテゴリ                                        |
| ----------------------------------------------- | ----------------------------------------------- |
| ![ユーザー管理](readme-assets/screenshot-4.png) | ![カテゴリ管理](readme-assets/screenshot-5.png) |

| Graph type                                        | Task                                        |
| ------------------------------------------------- | ------------------------------------------- |
| ![Graph type管理](readme-assets/screenshot-6.png) | ![Task管理](readme-assets/screenshot-7.png) |

![行動ログ管理](readme-assets/screenshot-8.png)

## Docker Composeでデモをセットアップする

既定のCompose設定は、付属する3ページのデモdatasetをread-onlyでmountする。リポジトリのrootで次を実行する。

```sh
cp .env.example .env
mkdir -p data/annotation-imports data/docker
docker compose up -d
docker compose logs -f app
```

開発serverが起動したら、`Ctrl+C`でログの追跡だけを終了する。別terminalでdatabaseを初期化する。

```sh
docker compose exec app bun run db:seed:categories
docker compose exec app bun run admin:create -- --login-id admin --display-name 管理者 --password '<任意のパスワード>'
docker compose exec app bun run db:seed:demo
```

<http://127.0.0.1:3000/login>を開き、作成した管理者でログインする。Demo seedは3件のpage画像を持つdocument 1件、利用可能なannotatorまたはadminに割り当てられたtask 1件、snapshot 0件を作る。

ComposeはSQLiteデータを`data/docker`へ保存し、`demo-data/dataset`を`/datasets`へ、`data/annotation-imports`を`/imports/annotations`へread-onlyでmountする。

## Bunでローカルセットアップする

```sh
cp .env.example .env
bun install
bun run db:migrate
bun run db:seed:categories
bun run admin:create -- --login-id admin --display-name 管理者 --password '<任意のパスワード>'
HANSHIRU_DATASET_ROOT=demo-data/dataset bun run db:seed:demo
bun run dev
```

<http://127.0.0.1:5173/login>を開く。ローカルデモ以外で使う前に、`.env`の`SESSION_SECRET`を適切な値へ変更する。

`DATABASE_URL`はSQLite DBファイルの保存先であり、未指定の場合は`./data/hanshiru.sqlite`を使う。`bun run db:migrate`はschemaだけを更新する。`bun run db:seed:categories`は既定のannotationカテゴリ24件を作成し、既存の同名または同一IDのカテゴリは上書きしない。

ログイン後、`/admin/settings`で画像とmetadataの場所を設定する。Localの文書画像は認証付きの`/media/documents/...` endpointから配信する。`/admin/import-sources`でannotation import sourceを作り、server上のdirectory pathを指定する。`annotation_import_base_url`は互換性のため設定画面に残るが、現行import処理では参照しない。

## 文書を取り込む

文書metadataは次の流れで取り込む。

1. `metadata/all-documents.json`と、文書ごとの`metadata/{documentFolder}/metadata.json`をHTTP配信元またはserver上のdataset directoryへ置く。
2. 管理者で`/admin/settings`を開き、metadataのURLまたはdirectoryと画像URL設定を保存する。Local画像のbase URLには`/media/documents`を使う。
3. 同じ画面からmetadata importを実行し、作成または更新された文書とページを確認する。

`metadata/all-documents.json`は取り込む文書の一覧である。

```json
{
  "documents": [
    {
      "folderName": "文書1",
      "title": "文書1",
      "creator": "",
      "repository": "hanshiru-public-demo",
      "collectionName": "Hanshiru demo",
      "documentType": "demo",
      "thumbnailFileName": "001-002.jpeg"
    }
  ]
}
```

文書ごとの`metadata/{documentFolder}/metadata.json`はページ一覧を持つ。`width`と`height`は省略できる。

```json
{
  "folderName": "文書1",
  "title": "文書1",
  "pages": [
    {
      "fileName": "001-002.jpeg",
      "pageOrder": 1,
      "width": 2480,
      "height": 1754
    },
    {
      "fileName": "003-004.jpeg",
      "pageOrder": 2,
      "width": 2480,
      "height": 1754
    },
    {
      "fileName": "005-006.jpeg",
      "pageOrder": 3,
      "width": 2480,
      "height": 1754
    }
  ]
}
```

## Annotation snapshotを取り込む

先に文書metadataを取り込んでから、次の手順で取り込む。

1. Server上に`<import-directory>/<documentFolder>/<page-basename>.json`の構成で外部annotationを置く。
2. `/admin/import-sources`を開き、取り込み元を作成して詳細画面へ進む。
3. `box_json`、`azure_layout`、`saved_payload`のいずれかを選択し、server上のdirectory pathを指定してimportする。
4. Snapshotをpreviewする。採用する場合はtask pageへ読み込んで保存する。Importしただけではtaskのcurrent annotationは変わらない。

`box_json`は次の形である。`xyxyNormalized`は画像の左上を`(0, 0)`、右下を`(1, 1)`とする。

```json
{
  "imageWidth": 2000,
  "imageHeight": 1400,
  "boxes": [
    {
      "boxId": "box-1",
      "xyxyNormalized": [0.1, 0.15, 0.45, 0.3],
      "categoryIds": ["title"],
      "confidence": 0.98,
      "text": "第1章"
    }
  ]
}
```

対応するdocument pageがないJSONは対象外になる。再取り込みでは同じsource、document、pageに対応するsnapshotを更新する。

## VLM type候補

Graph modeでは、現在のedgeまたはgroupと周辺crop画像をOpenAI-compatible VLM endpointへ送り、relation typeまたはgroup typeの候補を取得できる。未保存のgraph状態も候補取得に使える。候補は利用者が適用した場合だけ保存対象になる。

`/admin/settings`でendpointを設定する。

- `vlm_relation_base_url`は`http:`または`https:`の絶対URLだけを受け付け、userinfo、query string、fragmentは保存できない。
- `vlm_relation_model`の既定値は`google/gemma-4-12B-it`である。
- API keyはserver環境変数`VLM_RELATION_API_KEY`へ設定し、DBには保存しない。
