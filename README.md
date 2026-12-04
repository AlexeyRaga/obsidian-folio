# Folio

Your book library in Obsidian: browse covers, track your reading, rate books and
keep personal notes. Every book is an ordinary Markdown note in your vault.

<img width="1152" height="891" alt="Folio book library" src="https://github.com/user-attachments/assets/40bd13e5-cc86-46ab-88a0-ce4cb11d4502" />

## Features

- **Browse your library** in cover, compact or list view. Search, filter, sort and
  group books by series.
- **Track your reading** with To read, Reading, Finished, Paused and Abandoned
  statuses, half-star ratings and favorites.
- **Find book details and covers** through Litres and Open Library. Review metadata
  changes, update books in batches or choose your own cover.
- **Write personal notes** inside a book’s detail view with Markdown and autosave,
  or open the note in Obsidian’s regular editor.
- **Connect reMarkable Cloud** to sync your book catalog, reading positions,
  highlights, typed notes and handwriting. See which books are on your reader.
  EPUB/PDF book files are never downloaded.

## Install

Folio is not yet listed in Obsidian’s Community Plugins directory.

1. Download **folio-<version>.zip** from
   [GitHub Releases](https://github.com/AlexeyRaga/obsidian-folio/releases/latest).
2. Extract it and copy the `folio` folder into `<your vault>/.obsidian/plugins/`.
3. Restart Obsidian and enable **Folio** in **Settings → Community plugins**.

To update, replace `main.js`, `manifest.json`, `styles.css`, `LICENSE` and `NOTICE`
in that folder. Keep your existing `data.json`.

## Get started

Open Folio from the ribbon or command palette, then choose **Add book** to search
for a book. Click its cover to view details, set a status or rating, and write notes
using the pencil beside **My notes**. The checkmark returns to the rendered note;
your changes save automatically. **Open note** opens the underlying Markdown file.

Use **Update metadata** for one book or **Update library** for a batch. Existing
values and covers are preserved unless you explicitly choose to replace them.
Books are stored in `Books/Library` by default.

For reMarkable, open **Settings → Folio → reMarkable Cloud**, register once,
select a source folder and refresh. See the [connection guide](docs/REMARKABLE.md).
A reMarkable account is optional; the local library works without one.

## Compatibility and privacy

- Requires **Obsidian 1.7.2+**, or **1.11.4+** for reMarkable credential storage.
  Tested on desktop; physical iOS/Android devices have not been verified.
- Catalog searches and cover downloads contact Litres, Open Library and their
  image hosts. Reader sync contacts reMarkable Cloud; its token is stored in
  Obsidian SecretStorage. Imported annotations stay in your vault. No OCR is used.
- Catalog coverage and annotation-format support vary. Reader presence reflects
  the last successful catalog check. Removing a book from the reader keeps its
  local note and annotations. Later progress updates do not automatically finish
  books or overwrite Paused, Finished or Abandoned statuses.
- The inline notes editor supports Markdown source editing, not Obsidian Live
  Preview. Conflicting external edits keep your draft available for review;
  unsaved drafts do not survive a plugin reload or restart.
- No other book plugin is required. Automatic migration from other plugins is
  not included.

## Development

Use Node.js 22, npm and Python 3, or the supplied devenv/direnv environment.

```sh
npm ci --ignore-scripts
npm test
npm run build
npm run package
```

The installable archive is `dist/folio-<version>.zip`. Develop with synthetic
notes in a separate test vault; see [verification and project status](docs/PROGRESS.md).

More details: [metadata and series](docs/METADATA.md) ·
[reMarkable sync](docs/REMARKABLE.md) · [architecture](docs/ARCHITECTURE.md).

## Credits and license

Folio is an independent book adaptation of [Reel](https://github.com/virus7976/2026-08-16_obsidian_plugin-movie-tracker_v1),
based on version 0.9.69. It retains Reel’s recognizable interface while providing
book metadata and reMarkable integration. Both plugins can coexist.

Licensed under [MIT](LICENSE). See [NOTICE](NOTICE) for attribution and
[the recorded upstream baseline](upstream/BASELINE.json).
