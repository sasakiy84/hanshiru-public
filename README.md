# Hanshiru

[日本語](README.ja.md)

Hanshiru is a SvelteKit application for annotating document images with boxes, groups, and relations. Annotators edit assigned task pages, while administrators manage documents, users, categories, import sources, review workflows, and activity logs. Every screen except `/login` requires authentication.

![Hanshiru annotation board](readme-assets/screenshot-1.png)

## Features

- Draw, resize, categorize, group, and relate boxes on document images.
- Create relations between boxes and groups on different pages.
- Undo and redo unsaved edits in the current browser page.
- Save annotations with optimistic concurrency protection.
- Configure users, categories, relation types, group types, imports, and task workflows.
- Review signed-in page navigation and server-side changes in the administrator activity log.
- Request relation and group type suggestions from an OpenAI-compatible VLM endpoint.

### Annotation tools

| Cross-page relations                                                            | Box category selection                                      |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| ![Selecting a target for a cross-page relation](readme-assets/screenshot-2.png) | ![Selecting a box category](readme-assets/screenshot-3.png) |

### Administration

| Users                                                  | Categories                                                 |
| ------------------------------------------------------ | ---------------------------------------------------------- |
| ![User administration](readme-assets/screenshot-4.png) | ![Category administration](readme-assets/screenshot-5.png) |

| Graph types                                                  | Tasks                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------ |
| ![Graph type administration](readme-assets/screenshot-6.png) | ![Task administration](readme-assets/screenshot-7.png) |

![Activity log administration](readme-assets/screenshot-8.png)

## Demo setup with Docker Compose

The default Compose configuration mounts the included three-page demo dataset read-only. From the repository root:

```sh
cp .env.example .env
mkdir -p data/annotation-imports data/docker
docker compose up -d
docker compose logs -f app
```

Wait until the development server is ready, then stop following the logs with `Ctrl+C`. In another terminal, initialize the database:

```sh
docker compose exec app bun run db:seed:categories
docker compose exec app bun run admin:create -- --login-id admin --display-name Administrator --password '<choose-a-password>'
docker compose exec app bun run db:seed:demo
```

Open <http://127.0.0.1:3000/login> and sign in with the administrator account. The demo seed creates one document with three page images, one task assigned to the available annotator or administrator, and no annotation snapshots.

The Compose setup stores SQLite data under `data/docker`, mounts `demo-data/dataset` at `/datasets`, and mounts `data/annotation-imports` read-only at `/imports/annotations`.

## Local setup with Bun

```sh
cp .env.example .env
bun install
bun run db:migrate
bun run db:seed:categories
bun run admin:create -- --login-id admin --display-name Administrator --password '<choose-a-password>'
HANSHIRU_DATASET_ROOT=demo-data/dataset bun run db:seed:demo
bun run dev
```

Open <http://127.0.0.1:5173/login>. Set a suitable `SESSION_SECRET` in `.env` before using the application outside a local demo environment.

`DATABASE_URL` specifies the SQLite database file and defaults to `./data/hanshiru.sqlite`. `bun run db:migrate` updates only the schema. `bun run db:seed:categories` creates the 24 default annotation categories without overwriting an existing category with the same name or ID.

After signing in, configure image and metadata locations under `/admin/settings`. Local document images are served through the authenticated `/media/documents/...` endpoint. Create annotation import sources under `/admin/import-sources` and provide a server-side directory path. The `annotation_import_base_url` setting remains visible for compatibility but is not used by the current import process.

## Importing documents

Document metadata import follows this flow:

1. Place `metadata/all-documents.json` and each document's `metadata/{documentFolder}/metadata.json` on an HTTP source or in a server-side dataset directory.
2. Open `/admin/settings`, configure the metadata URL or directory and the image URL settings, and use `/media/documents` as the base URL for local images.
3. Run the metadata import from the same screen and confirm the resulting documents and pages.

`metadata/all-documents.json` lists the documents to import:

```json
{
  "documents": [
    {
      "folderName": "Document 1",
      "title": "Document 1",
      "creator": "",
      "repository": "hanshiru-public-demo",
      "collectionName": "Hanshiru demo",
      "documentType": "demo",
      "thumbnailFileName": "001-002.jpeg"
    }
  ]
}
```

Each `metadata/{documentFolder}/metadata.json` contains the page list. `width` and `height` are optional.

```json
{
  "folderName": "Document 1",
  "title": "Document 1",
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

## Importing annotation snapshots

Import document metadata first, then:

1. Place external annotations at `<import-directory>/<documentFolder>/<page-basename>.json` on the server.
2. Open `/admin/import-sources`, create an import source, and open its detail screen.
3. Select `box_json`, `azure_layout`, or `saved_payload`, provide the server-side directory path, and run the import.
4. Preview a snapshot. To adopt it, load it into a task page and save the task page. Importing a snapshot alone does not change the current task annotations.

A `box_json` file has the following shape. `xyxyNormalized` uses `(0, 0)` for the image's top-left corner and `(1, 1)` for its bottom-right corner.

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
      "text": "Chapter 1"
    }
  ]
}
```

JSON files without a matching document page are skipped. Re-importing updates the snapshot for the same source, document, and page.

## VLM type suggestions

In graph mode, Hanshiru can send the current edge or group and nearby cropped images to an OpenAI-compatible VLM endpoint and request relation or group type suggestions. Unsaved graph edits can be included. Suggestions affect saved data only when a user applies them.

Configure the endpoint under `/admin/settings`:

- `vlm_relation_base_url` must be an absolute `http:` or `https:` URL without user information, a query string, or a fragment.
- `vlm_relation_model` defaults to `google/gemma-4-12B-it`.
- Set the API key in the server environment as `VLM_RELATION_API_KEY`; it is not stored in the database.
