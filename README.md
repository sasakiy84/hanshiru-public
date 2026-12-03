# Hanshiru

[日本語](README.ja.md)

Hanshiru is a SvelteKit application for annotating document images with boxes, groups, and relations. Annotators edit assigned task pages, while administrators manage documents, users, categories, import sources, review workflows, and activity logs.

![Hanshiru annotation board](readme-assets/screenshot-1.png)

## Features

- Draw, resize, categorize, group, and relate boxes on document images.
- Hover over a box to see its category names and text. Boxes with multiple categories show every category name.
- Select a single box to edit its text above the source selector in the sidebar. Line breaks are preserved; use Save or Ctrl/Cmd+S to save your edits. Text is read-only in preview and on pages you cannot edit.
- Ctrl-click a box to choose a single category. Ctrl+Shift-click opens the same category buttons and keeps them open while you add or remove categories from the selected boxes. A striped color marker indicates a category applied to only some selected boxes. Click outside or press Escape to close the picker; use Save to persist the changes.
- Use the sidebar category buttons to show or hide annotation boxes on the image and in the list. Categories with no boxes appear at the end and can also be toggled. All categories start selected; select multiple categories, select all, or deselect all. Ctrl/Cmd+A toggles between all selected and none; a partial selection becomes all selected. Text inputs keep their normal Select all behavior. Your selection is remembered in the current browser across pages and reloads. A box with multiple categories is shown when any of its categories is selected. Visibility changes preserve the original image and all saved annotations.
- Create relations between boxes and groups on different pages.
- Undo and redo unsaved edits in the current browser page.
- Collapse the sidebar from the bottom toolbar. In graph mode, boxes start with a 1 px border and 6% fill opacity. Adjust both under Display settings in the sidebar. Your browser remembers separate values for graph and rectangle modes. Selecting a box in graph mode dims unrelated boxes on the image while keeping them clickable.
- Recently viewed documents appear at the top of the document list, newest first, with up to eight entries remembered in the current browser.
- Document previews keep the selected task or candidate source when moving between pages. The selection stays in the URL and is remembered in the current browser. A page without that source shows only the image and restores the same source when it becomes available again.
- Save annotations with optimistic concurrency protection.
- Mark difficult boxes for later consideration, with an optional memo, the original registrant, and registration time. Save with the existing Save button or Ctrl/Cmd+S. The Considerations list opens the original box; annotators access their assigned tasks and administrators access all tasks. Consideration information remains editable after submission or review while annotation geometry stays locked. Saving a box deletion also removes its consideration.
- The task list shows consideration counts; click a count to open `/considerations?taskId=<task-id>`. The task filter updates the URL immediately and remains active through pagination and reloads.
- Use Previous, Next, and Last saved in the task editor to navigate pages. Last saved opens the highest numbered page that has been saved, regardless of when it was saved; unsaved edits require confirmation before leaving.
- Configure users, categories, relation types, group types, imports, and task workflows.
- Reorder categories and aliases with the up/down buttons under `/admin/categories`, then use the single Save button to save their order and edited fields together. Changes made elsewhere prevent an outdated page from overwriting the latest settings.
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

Open <http://127.0.0.1:3000/login> and sign in with the administrator account. The demo seed creates one document with three page images, one task assigned to the available annotator or administrator, and no annotation candidates.

The Compose setup stores SQLite data under `data/docker`, mounts `demo-data/dataset` at `/datasets`, and mounts `data/annotation-imports` read-only at `/imports/annotations`.

## Local setup with Bun

```sh
cp .env.example .env
bun install
bun run db:migrate
bun run db:seed:categories
bun run admin:create -- --login-id admin --display-name Administrator --password '<choose-a-password>'
HANSHIRU_IMAGE_ROOT=demo-data/dataset/images bun run db:seed:demo
bun run dev
```

Open <http://127.0.0.1:5173/login>. Set a suitable `SESSION_SECRET` in `.env` before using the application outside a local demo environment.

`DATABASE_URL` specifies the SQLite database file and defaults to `./data/hanshiru.sqlite`.

`bun run db:migrate` initializes the current schema directly for a new database. Existing databases at schema 10 or 11 keep their saved annotations and tasks when upgraded to schema 12. Schema 12 adds nullable consideration fields to annotation nodes; existing boxes start unregistered. Older schemas are no longer supported. Historical migrations are retained in `migrations/archive` and are not executed.

`bun run db:seed:categories` creates the 24 default annotation categories without overwriting an existing category with the same name or ID.

After signing in, set Image root directory to the server directory containing the document folders directly, such as `/data/textbooks/medium`. No `images/` subdirectory or symlink is required. This setting overrides `HANSHIRU_IMAGE_ROOT`, which defaults to `data/images`. Configure the image root and metadata locations under `/admin/settings`. Local document images are served through the authenticated `/media/documents/...` endpoint. Set the annotation root under `/admin/import-sources`; its immediate subdirectories appear as candidate sources.

## Passwords

Click your name in the header to open `/account` and regenerate your password. Administrators issue passwords from `/admin/users`; new accounts receive an automatically generated password. The new password is displayed once and can be copied. Only its hash is stored. Regeneration invalidates the old password and signs out the target user's sessions, except the current session when regenerating your own password.

## Creating tasks

Open `/admin/tasks` as an administrator. Search for a document by title, folder name, or author; space-separated words are combined with AND. Click a suggestion or use ↑↓ and Enter to select it. The page range defaults to the first through the last page and resets when you select another document. Choose the assignee and adjust the range before creating the task.

On a task's detail page, use **JSON** to view the saved annotations in a new browser tab or download them as one file. `GET /api/tasks/{taskId}/annotations` returns rectangles and groups by page and all relations in the top-level `relations` array. Pages that have never been saved have `annotations: null`. Add `?download=1` to download the same JSON. The task's assignee and administrators can use this endpoint.

## Serving under a base path

Set `HANSHIRU_BASE_PATH=/hanshiru` in `.env` before starting the development server or running `bun run build`. The default is empty, which serves the application at the site root. Use a leading slash and no trailing slash; nested paths such as `/tools/hanshiru` are supported.

With this setting, the local login URL is `http://127.0.0.1:5173/hanshiru/login`, or `http://127.0.0.1:3000/hanshiru/login` with Docker Compose. Rebuild after changing the base path. A reverse proxy must forward the path including `/hanshiru`. For a production build behind HTTPS termination, set `ORIGIN` to the public origin, such as `https://example.com`, without the base path.

Links, form actions, API endpoints, local image URLs, and session/locale cookie paths use this setting. Keep the local `image_base_url` setting at `/media/documents`; the application adds the base path automatically. Absolute external image URLs retain their configured value. An authentication proxy can protect access, while Hanshiru still requires its own user login.

## Importing documents

Document metadata import follows this flow:

1. Place `metadata/all-documents.json` and each document's `metadata/{documentFolder}/metadata.json` on an HTTP source or in a server-side dataset directory.
2. Open `/admin/settings`, configure the metadata URL or directory and the image URL settings, and use `/media/documents` as the base URL for local images.
3. Click Import metadata next to the metadata directory input. Review the added, updated, unchanged, and retained counts in the modal, expand a document folder to see field values and page order changes, then confirm the import.

Previewing and canceling leave the database unchanged. The import uses the directory currently entered in the input; use the separate Save button to persist settings. If metadata or registered data changes after preview, check the changes again before importing. Import errors identify the affected metadata file. Invalid metadata does not update documents or pages.

Re-importing preserves existing page IDs and pages omitted from the input; the document page count reflects all retained pages. Duplicate document folders or page file names are rejected before import.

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

Each `metadata/{documentFolder}/metadata.json` contains the page list. `width` and `height` can be omitted; metadata import does not register or overwrite image dimensions. Use the documented `documents`, `pages`, `folderName`, and `fileName` keys; alternate key names and a bare document array are rejected.

```json
{
  "folderName": "Document 1",
  "title": "Document 1",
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

The editor uses the loaded image’s intrinsic dimensions. On annotation save, the server reads the source image dimensions and records them in SQLite with the annotation transaction. Saving requires a readable JPEG, PNG, or WebP image of at most 50 MiB. An image read failure leaves the annotations unchanged.

## Referencing annotation candidates

Register document metadata first, then place candidate JSON at `<annotation-root>/<source-name>/<documentFolder>/<image-basename>.json`. For example, `001-002.jpeg` uses `001-002.json` in the same document folder name.

Open `/admin/import-sources` and set Annotation root directory. Its immediate subdirectories, such as `azure-doclayout` and `gpt-6.1-sol`, are discovered by name. Annotation and preview pages list only sources with a readable candidate JSON for the current page; import controls are hidden when none are available. Selecting an annotation source loads its candidates immediately. On preview pages, selecting display content updates the preview immediately. Reload the page to discover added or removed source directories. Hidden directories, files, and symlinks are excluded. All candidate sources use the same `box_json` format for rectangles and labels. Convert model outputs to this format before sharing them. Hanshiru reads only the requested page file. There is no bulk import or candidate payload storage in SQLite.

A minimal `box_json` file is:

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

Coordinates use the whole image, including both sides of a spread, with `(0, 0)` at the top-left and `(1, 1)` at the bottom-right. Box IDs are optional and generated from array order when omitted. Use `{"boxes":[]}` for a processed page with no rectangles; a missing file means no candidate is available. Files must be at most 32 MiB. Candidate input supports rectangles only; saved annotation exports and graph data are not accepted.

JSON changes appear on the next load. Write a temporary file and rename it into place to avoid exposing incomplete JSON. Reading candidates does not copy their contents or register categories in SQLite, and does not modify shared files. Registered category IDs and names are resolved automatically; unknown labels are displayed but cause a save error until corrected or registered by an administrator. Failed saves preserve the draft. Loading a candidate and saving the task page stores the edited current state in SQLite.

Opening an unsaved editable task page with a selected source automatically saves the candidate as that page's current annotations without confirmation. Saved pages keep their current annotations; explicitly loading a replacement requires confirmation. Preview mode does not auto-save. If an automatic save fails, correct the displayed draft or retry with Save.

## VLM type suggestions

In graph mode, Hanshiru can send the current edge or group and nearby cropped images to an OpenAI-compatible VLM endpoint and request relation or group type suggestions. Unsaved graph edits can be included. Suggestions affect saved data only when a user applies them.

VLM requests use the graph type suggestion API at `/api/tasks/{taskId}/pages/{taskPageId}/vlm/graph-type-candidates`. The separate relation-existence API is no longer provided.

Configure the endpoint under `/admin/settings`:

- `vlm_relation_base_url` must be an absolute `http:` or `https:` URL without user information, a query string, or a fragment.
- `vlm_relation_model` defaults to `google/gemma-4-12B-it`.
- Set the API key in the server environment as `VLM_RELATION_API_KEY`; it is not stored in the database.
