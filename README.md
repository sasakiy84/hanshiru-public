# Hanshiru

[日本語](README.ja.md)

Hanshiru is a SvelteKit application for annotating document images with boxes, groups, and relations. Annotators work on assigned task pages, while administrators manage documents, users, categories, import sources, review workflows, and activity logs.

![Hanshiru annotation board](readme-assets/screenshot-1.png)

## Features

### Boxes and categories

- Draw, resize, categorize, group, and relate boxes on document images.
- Hover over a box to inspect its category names and text. Boxes assigned to multiple categories display all of their category names.
- Select a single box to edit its text above the source selector in the sidebar. Line breaks are preserved, and edits are saved with the Save button or Ctrl/Cmd+S. Text is read-only in preview mode and on pages you cannot edit.
- Ctrl-click a box to assign a single category. Ctrl+Shift-click opens the same category picker and keeps it open so you can add or remove categories across the selected boxes. A striped color marker indicates a category applied to only some of the selected boxes. Click outside or press Escape to close the picker, then click Save to commit the changes.
- Toggle box visibility on the image and in the list with the sidebar category buttons. Categories with zero boxes appear at the end and can also be toggled. All categories start selected, and the controls support multi-select, Select all, and Deselect all. Ctrl/Cmd+A toggles between all selected and none selected, and selects all when only some categories are active (text inputs retain their standard Select all behavior). Your selection persists in the current browser across page changes and reloads. A box with multiple categories stays visible as long as any of its categories is selected. Changing visibility does not modify the source image or saved annotations.
- Flag difficult boxes for consideration with an optional memo, the original registrant, and the registration timestamp. Edit consideration details in the sidebar while a box is selected, and save with the Save button or Ctrl/Cmd+S. The Considerations list jumps directly to the original box; annotators see their assigned tasks and administrators see all tasks. Consideration fields remain editable after a task is submitted or completed while annotation geometry stays locked. Deleting a box and saving removes its consideration as well.
- Undo and redo unsaved edits within the current browser page.
- Save annotations with optimistic concurrency control to prevent conflicting updates.

### Graphs, display, and navigation

- Create cross-page relations between boxes and groups on different pages.
- Collapse or expand the sidebar from the bottom toolbar. Adjust box border width and fill opacity under Display settings in the sidebar; the browser stores separate preferences for graph mode and rectangle mode. In graph mode, boxes default to a 1 px border and 6% fill opacity. Selecting a box in graph mode dims unrelated boxes on the image while keeping them clickable.
- Navigate pages in the task editor with Previous, Next, and Last saved. Last saved opens the highest-numbered saved page regardless of when it was saved. Leaving a page with unsaved edits prompts for confirmation.
- Access up to eight recently viewed documents at the top of the document list, ordered newest first and stored in the current browser.
- Keep the selected task or candidate source in document previews as you move between pages. The choice is reflected in the URL and remembered in the current browser. Pages without that source display only the image and restore the selection once you reach a page where it is available.
- Open `/considerations?taskId=<task-id>` directly from the consideration count shown in the task list. Changing the task filter in the Considerations list updates the URL immediately and persists across pagination and reloads.

### Administration and VLM integration

- Manage users, categories, relation and group types, import sources, and task workflows.
- Reorder categories and aliases with the up and down buttons on `/admin/categories`, then save both the new order and edited fields together with a single Save button. Concurrent changes prevent an outdated tab from overwriting newer settings.
- Inspect signed-in page navigation and server-side mutations in the administrator activity log.
- Request relation and group type suggestions from an OpenAI-compatible Vision-Language Model (VLM) endpoint.

### Annotation screens

| Cross-page relations                                                            | Box category selection                                      |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| ![Selecting a target for a cross-page relation](readme-assets/screenshot-2.png) | ![Selecting a box category](readme-assets/screenshot-3.png) |

### Administration screens

| Users                                                  | Categories                                                 |
| ------------------------------------------------------ | ---------------------------------------------------------- |
| ![User administration](readme-assets/screenshot-4.png) | ![Category administration](readme-assets/screenshot-5.png) |

| Graph types                                                  | Tasks                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------ |
| ![Graph type administration](readme-assets/screenshot-6.png) | ![Task administration](readme-assets/screenshot-7.png) |

![Activity log administration](readme-assets/screenshot-8.png)

## Demo setup with Docker Compose

The default Docker Compose configuration mounts the bundled three-page demo dataset read-only. From the repository root, run:

```sh
cp .env.example .env
mkdir -p data/annotation-imports data/docker
docker compose up -d
docker compose logs -f app
```

Once the development server is ready, press `Ctrl+C` to stop following the logs. In another terminal, initialize the database:

```sh
docker compose exec app bun run db:seed:categories
docker compose exec app bun run admin:create -- --login-id admin --display-name Administrator --password '<choose-a-password>'
docker compose exec app bun run db:seed:demo
```

Open <http://127.0.0.1:3000/login> and sign in with the administrator account. Running `db:seed:demo` creates one three-page document and one task assigned to the available annotator or administrator, with no annotation candidates.

Docker Compose stores SQLite data in `data/docker`, mounts `demo-data/dataset` read-only at `/datasets`, and mounts `data/annotation-imports` read-only at `/imports/annotations`.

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

Open <http://127.0.0.1:5173/login>. Replace `SESSION_SECRET` in `.env` with a strong value before running Hanshiru outside a local demo.

`DATABASE_URL` controls the SQLite database path and defaults to `./data/hanshiru.sqlite`.

`bun run db:migrate` initializes new databases directly at the current schema. Existing databases on schema 10 or 11 upgrade to schema 12 while preserving saved annotations and tasks. Schema 12 adds nullable consideration columns to annotation nodes, leaving existing boxes unregistered for consideration. Schema 9 and earlier are not supported. Older migrations remain in `migrations/archive` and are not executed.

`bun run db:seed:categories` inserts the 24 default annotation categories without overwriting any existing category that shares the same name or ID.

After signing in, open `/admin/settings` and set Image root directory to the server directory that directly contains your document folders (for example, `/data/textbooks/medium`). No `images/` subdirectory or symlink is required. This setting takes precedence over `HANSHIRU_IMAGE_ROOT`, which itself falls back to `data/images`. Configure the metadata location on the same page. Local document images are served through the authenticated `/media/documents/...` endpoint. To enable candidate annotations, open `/admin/import-sources` and set Annotation root directory; each immediate subdirectory is discovered as a candidate source.

## Managing passwords

Click your name in the header to open `/account` and regenerate your password. Administrators can issue or regenerate passwords from `/admin/users`, and newly created accounts automatically receive a generated password.

A new password is shown once immediately after generation so it can be copied; only its hash is stored in the database. Regenerating a password invalidates the previous password and signs out the target user's sessions, except your current session when you regenerate your own password.

## Creating tasks and exporting annotation JSON

Open `/admin/tasks` as an administrator. Search for a document by title, folder name, or author; space-separated terms are combined with AND. Select a document by clicking a suggestion or using the up/down arrow keys and Enter. The page range defaults to the first through the last page and updates whenever you pick a different document. Choose an assignee, adjust the page range if needed, and create the task.

On a task detail page, click JSON to view the saved annotations in a new browser tab or download them as a single file. `GET /api/tasks/{taskId}/annotations` returns rectangles and groups grouped by page, with all relations in the top-level `relations` array. Pages that have never been saved have `annotations: null`. Append `?download=1` to download the same JSON as an attachment. Only the task's assignee and administrators can access this endpoint.

## Serving under a base path

Set `HANSHIRU_BASE_PATH=/hanshiru` in `.env` before starting the development server or running `bun run build`. The default is empty, which serves Hanshiru from the site root. Include a leading slash and omit any trailing slash; nested paths such as `/tools/hanshiru` are supported.

With `/hanshiru` configured, the local login URL is `http://127.0.0.1:5173/hanshiru/login`, or `http://127.0.0.1:3000/hanshiru/login` under Docker Compose. Rebuild the application after changing the base path. Configure your reverse proxy to forward the full path including `/hanshiru`. When running a production build behind HTTPS termination, set `ORIGIN` to the public origin (such as `https://example.com`) without the base path.

The base path applies consistently to links, form actions, API routes, local image URLs, and session and locale cookie paths. Leave the local `image_base_url` setting as `/media/documents`; Hanshiru prefixes the base path automatically. Absolute external image URLs are used as configured. Even behind an authentication proxy, Hanshiru still requires its own user login.

## Importing documents

Import document metadata with the following workflow:

1. Place `metadata/all-documents.json` and each document's `metadata/{documentFolder}/metadata.json` on an HTTP host or in a server-side dataset directory.
2. Sign in as an administrator, open `/admin/settings`, and save the metadata URL or directory along with the image URL settings. Use `/media/documents` as the base URL for local images.
3. Click Import metadata next to the metadata directory field. Review the added, updated, unchanged, and retained counts in the preview modal, expand a document folder to inspect field values and page order changes, and confirm the import.

Previewing or canceling leaves the database unchanged. Importing reads the directory currently typed into the input field, while the separate Save button persists settings. If the metadata files or registered records change after previewing, re-run the preview before confirming. Import errors report the affected metadata filename, and invalid metadata never modifies existing documents or pages.

Re-importing keeps existing page IDs as well as pages omitted from the new input, and sets each document's page count to the total number of retained pages. Duplicate document folder names or page filenames are rejected before import.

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

Each `metadata/{documentFolder}/metadata.json` defines the document's pages. `width` and `height` are optional; metadata import neither registers nor overwrites image dimensions. Use the exact key names shown (`documents`, `pages`, `folderName`, and `fileName`); alias keys and bare document arrays are rejected.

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

The editor uses the loaded image's intrinsic dimensions. When saving annotations, the server reads the source image's actual dimensions and stores them in SQLite in the same transaction. Saving requires a readable JPEG, PNG, or WebP image of 50 MiB or less; if the image cannot be read, saved annotations remain unchanged.

## Referencing annotation candidates

Register document metadata first, then place candidate JSON files at `<annotation-root>/<source-name>/<documentFolder>/<image-basename>.json`. For example, `001-002.jpeg` maps to `001-002.json` inside the matching document folder.

Open `/admin/import-sources` and set Annotation root directory to the shared directory. Immediate subdirectories such as `azure-doclayout` and `gpt-6.1-sol` are detected automatically as candidate sources. Annotation and preview dropdowns list only sources that have a readable candidate JSON for the current page, and import controls stay hidden when no candidates exist. Picking a source in the editor loads its candidates immediately, and picking a display target in preview updates the view immediately. Reload the page to pick up newly added or removed source directories. Hidden directories, regular files, and symlinks are ignored.

All candidate sources share the `box_json` format for rectangles and labels, so convert model outputs to this format before sharing them. Hanshiru reads only the file for the active page; it does not bulk-import candidates or store candidate payloads in SQLite.

A minimal `box_json` file looks like this:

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

Coordinates span the full image—including both sides of a two-page spread—with `(0, 0)` at the top-left and `(1, 1)` at the bottom-right. Box IDs are optional and are generated from array order when omitted. Represent a processed page with no boxes as `{"boxes":[]}`; a missing file means no candidate is available. Candidate files must be 32 MiB or smaller. Candidate input accepts rectangles only and rejects saved annotation exports or graph data.

Edits to candidate JSON files take effect on the next load. Write to a temporary file and rename it into place so incomplete JSON is never exposed. Reading candidates neither copies their contents or categories into SQLite nor modifies the shared files. Existing category IDs and names are matched automatically. Unknown labels still render on the canvas, but saving fails until they are reassigned or registered by an administrator; failed saves keep your draft intact. Once you load candidates into a task page and save, the edited state is stored in SQLite.

Opening an unsaved, editable task page with a source selected automatically saves the candidate boxes as that page's current annotations without prompting. Saved pages display their existing annotations, and explicitly reloading a candidate to replace them asks for confirmation. Preview mode never auto-saves. If an automatic save fails, fix the displayed draft or retry with Save.

## VLM type suggestions

In graph mode, Hanshiru can send the selected edge or group along with nearby cropped images to an OpenAI-compatible VLM endpoint to request relation or group type suggestions. Unsaved graph edits can be included in requests. Suggestions affect saved data only when you explicitly apply them.

All VLM suggestion requests go through `/api/tasks/{taskId}/pages/{taskPageId}/vlm/graph-type-candidates`. The separate relation-existence endpoint is no longer provided.

Configure the endpoint under `/admin/settings`:

- `vlm_relation_base_url` accepts only absolute `http:` or `https:` URLs and rejects userinfo, query strings, and fragments.
- `vlm_relation_model` defaults to `google/gemma-4-12B-it`.
- Set the API key via the server environment variable `VLM_RELATION_API_KEY`; it is never stored in the database.
