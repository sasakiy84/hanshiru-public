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

公開デモのdocumentとtaskを作る場合は、次を実行する。公開デモには`文書1/001-002.jpeg`だけが含まれ、PDFやannotation snapshotは含まれない。

```sh
HANSHIRU_DATASET_ROOT=demo-data/dataset bun run db:seed:demo
```

Private datasetを使う場合、`HANSHIRU_DATASET_ROOT`を指定しないlocal実行ではGit管理外の`data/datasets`を使う。Datasetは`static/`へ置かず、ページ画像だけをログイン必須の`/media/documents/...`から配信する。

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

`compose.yaml`はhostの`${HANSHIRU_DATASETS_DIR:-./data/datasets}`をcontainerの`/datasets`へread-onlyでmountし、`HANSHIRU_DATASET_ROOT=/datasets`を設定する。画像・metadata・annotation JSONはweb rootへmountしない。Annotation directory import用のJSONは別途`${HANSHIRU_ANNOTATION_IMPORT_DIR:-./data/annotation-imports}`を`/imports/annotations`へread-onlyでmountする。

公開デモで起動する場合は、書き込み先と空のannotation import元を用意してからdataset mountを切り替える。

```sh
mkdir -p data/annotation-imports data/docker
HANSHIRU_DATASETS_DIR=./demo-data/dataset docker compose up
```

初回は別terminalでcategoryとadmin userを作る。

```sh
docker compose exec app bun run db:seed:categories
docker compose exec app bun run admin:create -- --login-id admin --display-name 管理者 --password change-me
```

## 開発コマンド

```sh
bun run check
bun run test
DATABASE_URL=./data/hanshiru.sqlite bun run annotations:export -- --output ./exports/annotations
bun run annotations:backfill-categories -- --task-id <task-id> --saved-directory <directory> --archive <archive.tar.gz> --actor-user-id <admin-user-id> --output-plan <plan.json>
bun run e2e
bun run e2e:ui
```

`bun run check` は SvelteKit の型生成と `svelte-check` を実行する。
`bun run test` は Vitest の単体テストを実行する。
`annotations:export` は task の current annotation state を format version 2 の JSON ディレクトリへ読み取り専用で出力する。出力先は新規ディレクトリを指定する。
`annotations:backfill-categories` は保存済みannotationと`IoU > 0.9`で一致する未分類boxのカテゴリ補完planを作る。適用には固定planとstage DBが必要である。
500件のincident Relationを含む保存性能は `bun scripts/benchmark-annotation-save.ts --boxes 130 --groups 20 --relations 500 --warmup 10 --iterations 100` で検証する。
`bun run e2e` は Playwright 専用 DB だけで有効な固定の公開テストパスワードを使い、database setup、認証、seed 済み画像・矩形・graph の表示、矩形の保存と再読み込みを順に検証する。各 browser test の前後で認証 user と session 以外を baseline fixture へ戻すため、保存の副作用は別の test に残らない。Git 管理された E2E fixture を使うため、外部の demo data は不要である。実行後の HTML レポートは `playwright-report/index.html` に生成され、`bunx playwright show-report` で閲覧できる。
`bun run e2e:ui` はポート 9324 で Playwright UI を公開する。Dev Container では自動転送されたポートをローカルブラウザーで開く。初回または DB 削除後は `database` と `authentication` の setup project を明示的に実行する。その後は UI Mode を再起動しても同じ E2E 専用パスワードを利用できる。

## VLM type 候補

Graph mode では、現在の edge または group と周辺 crop 画像を OpenAI-compatible VLM endpoint に送り、relation type または group type の候補を取得できる。
未保存の graph 状態も候補取得に使える。候補はその場の補助表示であり、適用した場合だけ通常の type 変更として保存対象になる。

設定は `/admin/settings` の VLM type 候補欄で管理する。
`vlm_relation_base_url` は `http:` または `https:` の絶対 URL だけを受け付け、userinfo、query string、fragment は保存できない。
`vlm_relation_model` の既定値は `google/gemma-4-12B-it` である。
API key は DB に保存せず、固定の `VLM_RELATION_API_KEY` だけから読む。

## 主要なフォルダ

- `src/routes`：SvelteKit の画面、form action、JSON API。
- `src/lib/server`：DB 接続、認証、repository、共有 SQL、metadata import、annotation import parser。
- `src/lib/annotation`：Konva に依存しない座標、キーボード command、graph 操作。
- `src/lib/components`：Svelte component。
- `migrations`：SQLite の up-only migration。
- `scripts`：migration、初期 admin 作成、seed、E2E 準備。
- `tests`：Vitest の単体テスト。
- `e2e`：Playwright の画面テスト。

## 公開用Gitの操作

このworktreeはprivate側の`.git/`と公開側の`.git-public/`で二重管理する。通常の`git`はprivate側を操作する。公開側では必ずGit directoryとworktreeを明示し、`git add .`や`git add -A`は使わない。

```sh
bun scripts/public-repository-files.ts list
bun scripts/public-repository-files.ts stage
bun scripts/public-repository-files.ts audit
git --git-dir=.git-public --work-tree=. status --short
git --git-dir=.git-public --work-tree=. commit
```

公開対象は`public-files.json`で管理する。アプリの実行に必要なsource・設定、テスト、README、Compose、公開デモだけを許可し、`AGENTS.md`、`.agents/`、`docs/`、`plans/`、private dataset、DB、PDF、layout engine実験は追跡しない。公開対象を増やす場合はmanifestと監査testを同時に更新する。

## ライセンス

Hanshiruのコードと付属文書はrootの`LICENSE`に記載したMIT Licenseで提供する。
`demo-data/dataset/images/文書1/001-002.jpeg`だけはソフトウェアとは別に、`demo-data/LICENSE`に記載したCC0 1.0 Universalで提供する。

## 外部資料

Konva の仕様を確認するときは次の資料を使う。

- https://konvajs.org/llms.txt
- https://konvajs.org/llms-full.txt
