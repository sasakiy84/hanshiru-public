# Hanshiru

[English](README.md)

Hanshiruは、文書画像に矩形、グループ、関連を付けて保存するSvelteKitアプリケーションである。作業者は割り当てられたtask pageを編集し、管理者は文書、利用者、カテゴリ、取り込み元、レビューワークフロー、ユーザー行動ログを管理する。

![Hanshiruのアノテーション画面](readme-assets/screenshot-1.png)

## 主な機能

- 文書画像上の矩形を作成、拡大縮小、カテゴリ分類、グループ化し、relationを設定できる。
- 矩形にホバーするとカテゴリ名とテキストを表示する。複数カテゴリが付いた矩形は、すべてのカテゴリ名を表示する。
- 矩形を1つ選択すると、サイドバーのロード元の上でテキストを編集できる。改行を保持し、「保存」またはCtrl/Cmd＋Sで保存する。プレビューや編集権限のないページでは閲覧のみとなる。
- 矩形をCtrl＋クリックすると単一カテゴリを選択できる。Ctrl＋Shift＋クリックでは同じカテゴリボタンを表示し、選択後も閉じずにカテゴリを付け外しできる。一部の矩形だけに付いたカテゴリは、色の目印を斜線で表示する。外側のクリックかEscで閉じ、「保存」で変更を確定する。
- サイドバーのカテゴリボタンで、画像上と一覧の矩形を表示・非表示にできる。0件のカテゴリも末尾に表示し、切り替えられる。初期状態は全カテゴリ選択で、複数選択・すべて選択・すべて解除に対応する。Ctrl/Cmd＋Aで全選択と全解除を切り替え、一部選択中は全選択にする。入力欄では文字の全選択として動作する。選択状態はブラウザに記憶し、ページ移動や再読み込み後も引き継ぐ。複数カテゴリを持つ矩形は、選択中のカテゴリを一つでも含めば表示する。表示の切り替えで元画像や保存済み注釈は変更しない。
- 異なるページにある矩形やグループの間にcross-page relationを作成できる。
- 未保存の編集を、現在のブラウザページ内でundo、redoできる。
- 下部ツールバーからサイドバーを開閉できる。グラフモードでは、矩形の枠線の初期値は 1px、背景の不透明度は 6%。サイドバーの「表示設定」で調整でき、グラフモードと矩形モードの値はブラウザに別々に記憶される。グラフモードで矩形を選ぶと、画像上のほかの矩形を薄く表示し、そのままクリックできる。
- 文書一覧の上部に、ブラウザに記憶した「最近見た文書」を新しい順で最大8件表示する。
- 文書プレビューの「表示内容」は、前後のページでも同じタスク・候補元を引き継ぐ。選択はURLと利用中のブラウザに記憶する。対象のないページでは画像だけを表示し、再び対象があるページで元の表示内容を復元する。
- Optimistic concurrencyを保ちながらannotationを保存する。
- 難しい矩形を検討対象として登録し、任意のメモ・登録者・登録日時を記録できる。矩形選択時のサイドバーで編集し、既存の「保存」またはCtrl/Cmd＋Sで保存する。「検討」一覧から元の矩形を選択して開ける。一般ユーザーは担当タスク、管理者は全タスクが対象となる。提出・完了後も検討情報だけを編集でき、注釈の編集制限は維持する。矩形の削除を保存すると検討情報も削除する。
- タスク一覧には検討件数を表示し、件数から `/considerations?taskId=<task-id>` へ移動できる。検討一覧のタスクフィルタは選択時にURLへ反映し、ページ送り・再読み込み後も維持する。
- タスクの注釈画面では「前」「次」「最終保存」でページを移動できる。「最終保存」は保存日時によらず、保存済みの中でページ番号が最大のページを開く。未保存の編集がある場合は移動前に確認する。
- ユーザー、カテゴリ、relation/group type、取り込み元、task workflowを管理する。
- `/admin/categories` の上下ボタンでカテゴリとエイリアスを並べ替え、1つの「保存」ボタンで順序と編集内容をまとめて保存する。別の操作で設定が更新された場合は、古い画面からの上書きを止める。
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

<http://127.0.0.1:3000/login>を開き、作成した管理者でログインする。Demo seedは3件のpage画像を持つdocument 1件、利用可能なannotatorまたはadminに割り当てられたtask 1件、候補なしを作る。

ComposeはSQLiteデータを`data/docker`へ保存し、`demo-data/dataset`を`/datasets`へ、`data/annotation-imports`を`/imports/annotations`へread-onlyでmountする。

## Bunでローカルセットアップする

```sh
cp .env.example .env
bun install
bun run db:migrate
bun run db:seed:categories
bun run admin:create -- --login-id admin --display-name 管理者 --password '<任意のパスワード>'
HANSHIRU_IMAGE_ROOT=demo-data/dataset/images bun run db:seed:demo
bun run dev
```

<http://127.0.0.1:5173/login>を開く。ローカルデモ以外で使う前に、`.env`の`SESSION_SECRET`を適切な値へ変更する。

`DATABASE_URL`はSQLite DBファイルの保存先であり、未指定の場合は`./data/hanshiru.sqlite`を使う。

`bun run db:migrate`は新規DBを現行schemaで直接初期化する。Schema 10・11の既存DBは保存済み注釈とタスクを保持してschema 12へ更新する。Schema 12では矩形に検討情報のnullableな列を追加し、既存の矩形は検討未登録となる。それより古いschemaには対応しない。過去のmigrationは`migrations/archive`に保持し、実行しない。

`bun run db:seed:categories`は既定のannotationカテゴリ24件を作成し、既存の同名または同一IDのカテゴリは上書きしない。

ログイン後、`/admin/settings` の「画像ルートフォルダ」に、教科書フォルダが直下に並ぶサーバー上のフォルダを指定する。例は `/data/textbooks/medium` である。この設定を優先し、未設定の場合は `HANSHIRU_IMAGE_ROOT`、さらに未指定なら `data/images` を使う。リンクの作成は不要である。Metadata の場所も同じ画面で設定する。Localの文書画像は認証付きの`/media/documents/...` endpointから配信する。`/admin/import-sources` でアノテーションルートフォルダを指定する。直下のフォルダが候補元になる。

## パスワード

ヘッダーの自分の名前から `/account` を開き、パスワードを再生成できる。管理者は `/admin/users` からユーザーへ発行・再発行でき、新規ユーザーの登録時にも自動発行する。新しいパスワードは発行時だけ表示し、コピーできる。DBにはハッシュだけを保存する。再生成すると古いパスワードと対象ユーザーのログインを無効にする。本人が再生成した場合は、操作中のログインだけを維持する。

## タスクを登録する

管理者で `/admin/tasks` を開く。文書名・フォルダ名・著者を空白区切りでAND検索し、候補をクリックするか、↑↓とEnterで文書を選ぶ。ページ範囲の初期値は先頭から最終ページで、文書を選び直すと範囲も更新される。担当者を選び、必要なら範囲を調整してタスクを作成する。

タスク詳細の **JSON** から、保存済みの注釈をブラウザの新しいタブで表示するか、1ファイルとしてダウンロードできる。`GET /api/tasks/{taskId}/annotations` はページごとの矩形とグループを返し、関連は最上位の `relations` にまとめる。一度も保存していないページは `annotations: null` になる。`?download=1` を付けると同じ JSON をダウンロードできる。この API を使えるのはタスクの担当者と管理者である。

## サブパスで公開する

開発サーバーの起動前、または `bun run build` の実行前に、`.env` へ `HANSHIRU_BASE_PATH=/hanshiru` を設定する。既定値は空文字で、サイトのルートから配信する。先頭に `/` を付け、末尾には付けない。`/tools/hanshiru` のような複数階層も指定できる。

この設定では、ローカルのログインURLは `http://127.0.0.1:5173/hanshiru/login`、Docker Composeでは `http://127.0.0.1:3000/hanshiru/login` になる。ベースパスを変更したら再ビルドする。リバースプロキシは `/hanshiru` を含むパスをそのまま転送する。HTTPS終端の後ろで本番ビルドを動かす場合は、`ORIGIN` に `https://example.com` のような公開originを指定し、ベースパスは含めない。

Link、form action、API、ローカル画像URL、sessionとlocaleのCookieのパスに同じ設定を適用する。ローカルの `image_base_url` は `/media/documents` のままにし、ベースパスはアプリケーションが付ける。外部画像の絶対URLは設定値を使う。認証プロキシを前段に置いても、Hanshiru自身のユーザーログインは必要である。

## 文書を取り込む

文書metadataは次の流れで取り込む。

1. `metadata/all-documents.json`と、文書ごとの`metadata/{documentFolder}/metadata.json`をHTTP配信元またはserver上のdataset directoryへ置く。
2. 管理者で`/admin/settings`を開き、metadataのURLまたはdirectoryと画像URL設定を保存する。Local画像のbase URLには`/media/documents`を使う。
3. metadataディレクトリ入力欄の近くにある「metadata を取り込む」を押す。モーダルで追加・更新・変更なし・保持の件数を確認し、文書フォルダを展開して項目やページ順の変更前後を確認してから取り込みを実行する。

差分確認とキャンセルではDBを更新しない。取り込みには入力中のディレクトリを使い、設定の保存は別の「保存」ボタンで行う。確認後にメタデータや登録内容が変わった場合は、差分を再確認する。取り込みエラーは対象のメタデータファイル名とともに表示する。形式が不正な場合、文書とページは更新しない。

再取り込みでは既存ページのIDと入力にないページを保持し、文書のページ件数は保持したページの実数に揃える。文書フォルダ名やページファイル名が重複する入力は、取り込み前に拒否する。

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

文書ごとの`metadata/{documentFolder}/metadata.json`はページ一覧を持つ。`width` と `height` は省略できる。メタデータの取り込みでは画像寸法を登録・上書きしない。キー名は例にある `documents`、`pages`、`folderName`、`fileName` に統一し、別名キーや配列だけの文書一覧は受け付けない。

```json
{
  "folderName": "文書1",
  "title": "文書1",
  "pages": [
    {
      "fileName": "001-002.jpeg",
      "pageOrder": 1
    },
    {
      "fileName": "003-004.jpeg",
      "pageOrder": 2
    },
    {
      "fileName": "005-006.jpeg",
      "pageOrder": 3
    }
  ]
}
```

編集画面では、読み込んだ実画像の寸法を使う。注釈の保存時にはサーバーが実画像の寸法を取得し、注釈と同じトランザクションで SQLite に記録する。保存には50 MiB以下の JPEG、PNG、WebP 画像をサーバーから読み取れる必要がある。画像を読めない場合、注釈は変更しない。

## アノテーション候補を参照する

文書情報を先に登録し、候補 JSON を `<アノテーションルート>/<候補元名>/<画像と同じ教科書フォルダ名>/<画像の拡張子なしファイル名>.json` に置く。たとえば `001-002.jpeg` には同じ教科書フォルダの `001-002.json` を対応付ける。

`/admin/import-sources` の「アノテーションルートフォルダ」に共有フォルダを指定する。直下の `azure-doclayout` や `gpt-6.1-sol` などを候補元として検出し、現在のページに対応する読み取り可能な候補JSONがあるものだけを注釈・プレビュー画面のドロップダウンに表示する。候補がないページではimport操作を表示しない。注釈画面ではロード元を選ぶとそのまま候補を読み込む。プレビュー画面では表示内容を選ぶとそのまま切り替わる。候補元フォルダの追加・削除はページを読み直すと反映する。隠しフォルダ、通常ファイル、シンボリックリンクは候補元に含めない。すべての候補元で、矩形とラベルの共通形式 `box_json` を使う。モデルの出力は共有前にこの形式へ変換する。必要なページのファイルだけを読み、一括取り込みや候補本文の SQLite 保存は行わない。

最小の `box_json` は次の形である。

```json
{
  "boxes": [
    {
      "xyxyNormalized": [0.1, 0.15, 0.45, 0.3],
      "categoryIds": ["title"]
    }
  ]
}
```

座標は見開きの左右を含む画像全体を基準とし、左上を `(0, 0)`、右下を `(1, 1)` とする。矩形 ID は省略でき、その場合は配列順から生成する。処理済みで矩形がないページは `{"boxes":[]}` とし、ファイルがないページは候補なしとして扱う。ファイルの上限は32 MiBである。候補入力は矩形だけを対象とし、保存済み注釈の書き出し形式やグラフは受け付けない。

JSON の変更は次回の読み込みに反映する。更新時は一時ファイルへ書いてから置き換え、書き込み途中の JSON を公開しない。候補の読み込みでは、本文やカテゴリを DB に追加せず、共有ファイルも変更しない。既存カテゴリの ID と名前は自動で対応付ける。未知のラベルも表示するが、登録済みカテゴリへの変更か管理者による登録を行うまで保存できない。保存失敗時も編集内容は残る。候補を作業ページへ読み込んで保存すると、編集した現在状態を SQLite に保存する。

ロード元を指定して未保存の編集可能な作業ページを開くと、確認を出さずに候補をそのページの注釈として自動保存する。保存済みページでは現在の注釈を表示し、候補を明示的に読み直して置き換える場合は確認する。プレビューでは自動保存しない。自動保存に失敗した場合は、表示された候補を修正するか「保存」で再試行できる。

## VLM type候補

Graph modeでは、現在のedgeまたはgroupと周辺crop画像をOpenAI-compatible VLM endpointへ送り、relation typeまたはgroup typeの候補を取得できる。未保存のgraph状態も候補取得に使える。候補は利用者が適用した場合だけ保存対象になる。

VLM候補の取得先は `/api/tasks/{taskId}/pages/{taskPageId}/vlm/graph-type-candidates` に統一する。関係の有無を判定する専用APIは提供しない。

`/admin/settings`でendpointを設定する。

- `vlm_relation_base_url`は`http:`または`https:`の絶対URLだけを受け付け、userinfo、query string、fragmentは保存できない。
- `vlm_relation_model`の既定値は`google/gemma-4-12B-it`である。
- API keyはserver環境変数`VLM_RELATION_API_KEY`へ設定し、DBには保存しない。
