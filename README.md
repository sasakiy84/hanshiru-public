# Hanshiru

Hanshiru は、文書画像に矩形、グループ、関連を付けて保存する SvelteKit アプリケーションである。
作業者は割り当てられた task page を編集し、管理者は文書、利用者、カテゴリ、ロード元、レビュー状態、ユーザー行動ログを管理する。
`/login` 以外のすべての画面はログインを必要とする。

## 起動方法

```sh
cp .env.example .env
bun install
bun run db:migrate
bun run db:seed:categories
bun run admin:create -- --login-id admin --display-name 管理者 --password change-me
bun run dev
```

`DATABASE_URL` は SQLite DB ファイルの保存先である。
未指定の場合は `./data/hanshiru.sqlite` を使う。
`bun run db:migrate` は schema のみを更新する。`bun run db:seed:categories` は既定の annotation カテゴリ24件を作成し、既存の同名または同一 ID のカテゴリは上書きしない。

公開デモのdocumentとtaskを作る場合は、次を実行する。公開デモの`文書1`には同じ画像を複製した3件のpageが含まれ、PDFやannotation snapshotは含まれない。

```sh
HANSHIRU_DATASET_ROOT=demo-data/dataset bun run db:seed:demo
```

画像とmetadataのURLは、ログイン後に`/admin/settings`で設定する。annotation importはserver上のdirectory pathをsource詳細画面で指定する。`annotation_import_base_url`は設定画面に残るが、現行import処理では参照しない。
VLM type 候補を使う場合は、`/admin/settings` で OpenAI-compatible endpoint を設定し、必要な API key はサーバー環境変数 `VLM_RELATION_API_KEY` に設定する。
ログイン済みユーザーの主要な保存・管理操作とページ遷移は行動ログへ記録され、管理者が `/admin/activity-logs` でイベントと UTC 日時を絞って確認できる。保存前の annotation 編集操作は記録されない。

## データの取り込み

文書 metadata は次の流れで取り込む。

1. `metadata/all-documents.json` と、文書ごとの `metadata/{documentFolder}/metadata.json` をHTTP配信元またはserver上のdataset directoryへ置く。
2. 管理者で `/admin/settings` を開き、metadataのURL/directoryと画像URL設定を保存する。Local画像のbase URLは`/media/documents`を使う。
3. 同じ画面から metadata import を実行する。文書とページが作成または更新されるので、文書一覧で確認する。

`metadata/all-documents.json` は取り込む文書の一覧である。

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

文書ごとの `metadata/{documentFolder}/metadata.json` はページ一覧を持つ。`width` と `height` は省略できる。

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

Annotation snapshot は、先に文書 metadata を取り込んでから次の流れで取り込む。

1. Server 上に `<import-directory>/<documentFolder>/<page-basename>.json` の構成で外部 annotation を置く。
2. 管理者で `/admin/import-sources` を開き、取り込み元を作成して詳細画面へ進む。
3. 入力形式（`box_json`、`azure_layout`、`saved_payload`）と server 上の directory path を指定して import する。
4. Snapshot を preview し、採用する場合は task page へ読み込んで保存する。Import しただけでは task の current annotation state は変わらない。

たとえば、入力形式に `box_json` を選ぶ場合の `<page-basename>.json` は次の形である。`xyxyNormalized` は画像の左上を `(0, 0)`、右下を `(1, 1)` とする座標である。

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

対応するページがないJSONは対象外になる。再取り込みでは同じsource、document、pageに対応するsnapshotを更新する。

## Docker Compose

`compose.yaml`はhostの`${HANSHIRU_DATASETS_DIR:-./demo-data/dataset}`をcontainerの`/datasets`へread-onlyでmountし、`HANSHIRU_DATASET_ROOT=/datasets`を設定する。画像・metadata・annotation JSONはweb rootへmountしない。Annotation directory import用のJSONは別途`${HANSHIRU_ANNOTATION_IMPORT_DIR:-./data/annotation-imports}`を`/imports/annotations`へread-onlyでmountする。

公開デモで起動する場合は、書き込み先と空のannotation import元を用意する。Dataset mountの指定は不要である。

```sh
mkdir -p data/annotation-imports data/docker
docker compose up
```

初回は別terminalでcategoryとadmin userを作り、公開デモを取り込む。

```sh
docker compose exec app bun run db:seed:categories
docker compose exec app bun run admin:create -- --login-id admin --display-name 管理者 --password change-me
docker compose exec app bun run db:seed:demo
```

## VLM type 候補

Graph mode では、現在の edge または group と周辺 crop 画像を OpenAI-compatible VLM endpoint に送り、relation type または group type の候補を取得できる。
未保存の graph 状態も候補取得に使える。候補はその場の補助表示であり、適用した場合だけ通常の type 変更として保存対象になる。

設定は `/admin/settings` の VLM type 候補欄で管理する。
`vlm_relation_base_url` は `http:` または `https:` の絶対 URL だけを受け付け、userinfo、query string、fragment は保存できない。
`vlm_relation_model` の既定値は `google/gemma-4-12B-it` である。
API key は DB に保存せず、固定の `VLM_RELATION_API_KEY` だけから読む。
