# Folio

An independent Obsidian book-library plugin adapted from Reel 0.9.69. It uses Reel’s sidebar, compact toolbar, cover/dense/list modes and detail composition. It provides a cover grid, book details, explicit reading status, half-star ratings, liked/filter/sort controls and visible Open note navigation. Ordinary Markdown frontmatter is authoritative.

Open Library and Litres search, Add book and Update metadata work with previews and local cover storage. My notes renders the book note body and supports inline Markdown editing with
autosave in a themed CodeMirror 6 Markdown source editor. Choose Edit to write and
Done to return to preview. Full Obsidian Live Preview and editor-extension parity
are not included. Status, rating and
other property changes remain independent; conflicting external text edits keep
the draft visible for review. Unsaved drafts are session-only. Annotations
displays an existing linked annotation note. Native reMarkable Cloud catalog, progress and annotation synchronization are implemented; see the documented format limits. See [progress and verification](docs/PROGRESS.md) for the exact baseline, scope, checks and remaining gaps.

<img width="1152" height="891" alt="image" src="https://github.com/user-attachments/assets/40bd13e5-cc86-46ab-88a0-ce4cb11d4502" />


## Install

Download the latest **folio-<version>.zip** from
[GitHub Releases](https://github.com/AlexeyRaga/obsidian-folio/releases/latest),
extract it, and copy the `folio` directory into `<your vault>/.obsidian/plugins/`.
The plugin files must be directly inside `.obsidian/plugins/folio/`.
Restart Obsidian, then enable **Folio** in **Settings → Community plugins**.
When updating an existing installation, replace only `main.js`, `manifest.json`,
`styles.css`, `LICENSE` and `NOTICE`; keep your existing `data.json`.

Folio has not yet been approved for the Obsidian Community Plugins directory.
GitHub publication does not make it available in the in-app catalog automatically.

## Get started

- Open Folio from the ribbon or command palette.
- Use **Add book** to search Litres or Open Library and choose a catalog result.
- Open a cover to see details, change status/rating or choose **Open note**.
- Use **Update metadata** for a selected book or **Update library** for a batch.
- Use **Choose local cover** when a catalog has no suitable image.
- To connect reMarkable, open **Settings → Folio → reMarkable Cloud**, register
  once, select a source folder and refresh. See the [connection guide](docs/REMARKABLE.md).

## Compatibility, privacy and limits

The local library requires Obsidian 1.7.2 or later. reMarkable connection also
requires a version providing SecretStorage (introduced in Obsidian 1.11.4);
update Obsidian if connection reports that storage is unavailable.
Desktop has been exercised; physical iOS/Android behavior has not been verified.

Catalog searches send the search terms to Litres/Open Library; enrichment and
cover retrieval contact those providers and their image hosts. reMarkable sync
contacts reMarkable Cloud and keeps its device token in Obsidian SecretStorage.
The local library and public catalog search do not require an account. Optional
reMarkable synchronization requires a reMarkable account and device registration.
Folio does not download EPUB/PDF book files. Imported annotations stay in the
vault; no OCR service is used. No other book plugin is required.

Catalog coverage varies: some books and exact editions are absent. Existing
manual values are preserved, and uncertain batch matches require review. Pending
metadata proposals are kept only for the current plugin session.

The reMarkable protocol is reverse engineered. Uncommon annotation formats or
ambiguous erasures can be rejected while preserving existing local annotations.
Removing a source document updates its saved reader presence without deleting
its local note, source UUID, progress or annotation links. Reader filters use the
last known presence; failed refreshes keep the previous value. Automated migration/rollback from other book
plugins is not included. Device positions do not create reading-history dates.

## Development

Use the supplied devenv/direnv environment, or Node.js 22, npm and Python 3.

```sh
npm ci --ignore-scripts
npm test
npm run typecheck
npm run build
npm run package
```

Installable development artifact: `dist/folio-<version>.zip`. MIT attribution is included. Develop and verify with synthetic cards in a separate test vault.

## Isolated verification

```sh
npm run prepare:test-vault
# Open /tmp/Folio-Test-Vault in a separate Obsidian test profile with CLI enabled.
npm run test:obsidian
# Explicit live public-catalog acceptance check:
npm run test:catalog-live
```

Preparation resets synthetic fixtures only at that fixed temporary destination. The integration script rejects other vault paths. The verification scripts target only the synthetic test vault. Folio does not need other book plugins.

Book cards live in `Books/Library` by default:

```yaml
---
type: book
title: Example book
author: [Example author]
status: To read
rating: 4.5
liked: true
---
```

Status values: To read, Reading, Finished, Paused, Abandoned. Manual cards without a status stay unset. Source initialization follows the policy below. Local cover wikilinks, existing metadata and custom properties are preserved; body text is not required for the library UI.

## Source and requirements

- [Metadata workflows and schema](docs/METADATA.md)
- [Product requirements](docs/PRODUCT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Existing environment](docs/CURRENT_STATE.md)
- [Acceptance](docs/ACCEPTANCE.md)
- [Implementation sequence](docs/IMPLEMENTATION_PLAN.md)
- [Baseline hashes](upstream/BASELINE.json), [license](LICENSE), [attribution](NOTICE)
- `reference/`: legacy integration evidence, excluded from the runtime

Reel's installed plugin, movie settings and film/series notes remain independent.

## UI reference

The 0.3.0 interface directly adapts Reel’s view/filter/detail/picker structures. See [gallery](docs/verification/0.3.0/gallery.png), [detail](docs/verification/0.3.0/detail.png) and [progress](docs/PROGRESS.md).

`npm run test:ui` checks the fixed test vault after preparing the optional public-book visual fixtures with `node scripts/prepare-visual-fixtures.mjs`. That preparation requests only public catalog metadata/images and writes only the isolated Visual fixture area.

Native source preview (0.5.4): token/code connection through Obsidian SecretStorage,
recursive reMarkable catalog, independent position snapshots, highlights, typed notes
and local handwriting SVGs. Automatic refresh runs on vault open and every six
hours while Obsidian is open; manual refresh remains available. The observed 163-book
library now syncs without errors; uncommon scene formats remain conservative. See
[connection, schema, verification and limits](docs/REMARKABLE.md).

Status policy: the first valid source position initializes default cards as To read
at 0%, Reading between 0 and 100%, or Finished at 100%. Later zero-to-positive
movement only promotes To read to Reading; it does not auto-finish or override
Finished/Paused/Abandoned. No dates or reading-history events are inferred.

**Update library** is the shared workflow for covers and book details. Choose **All books**, **Without covers**, **Missing details** or **Needs review**, then **Update next 10** or **Update all**. Saved edition identities are reused; confident new matches save automatically, uncertain matches remain for Review/Apply selected. Existing nonempty values and covers are preserved. A missing local cover file is shown by Without covers but requires deliberate replacement in Review.

Closing stops further requests; reopening refreshes the current library and retains this session's proposals across note renames. Restarting/reloading the plugin discards pending proposals. The detail screen shows a collapsible synopsis, clickable catalog sources and pinned Library/Open note navigation. See [metadata workflows](docs/METADATA.md) and [provider review](docs/PROVIDERS.md).

For your own image, open a book and choose **Choose local cover** → **Choose from vault** or **Upload image**, review the preview and **Save cover**. Local covers are kept during automatic updates.

## Series grouping

Use **Group by series** in the Library toolbar to display collapsible series
sections in Covers, Dense or List view. Each section shows the author and the
number of books matching the current search/filters. Books follow numeric
series membership order (`position` in the structured list, or legacy
`position-in-series`); missing or ambiguous volume numbers appear last.
Ties and **No series** retain the selected library sort. Series sections are
alphabetical, with **No series** last. A shared saved Litres series ID groups books across authors. Without an
unambiguous provider identity, same-name series with different author sets
stay separate; unknown authors remain conservative.
The grouping preference is saved; collapsed sections are remembered within the
current view. Grouping does not move files or modify book properties.

Optional isolated native verification: `node scripts/verify-series-ui.mjs` after
preparing and opening Folio-Test-Vault. It refuses other vaults and creates only
synthetic notes under that vault's Series QA folder.

Multiple series are stored in one property, with independent optional book numbers:

```yaml
series:
  - name: Example cycle
    position: 4
  - name: Publisher collection
```

A book can appear in several sections; the library total counts unique notes.
Plain legacy `series: Example cycle` with `position-in-series: 4` still works.
Catalog updates propose the complete structured list; existing values require
explicit replacement. Applying that replacement removes the obsolete standalone
`position-in-series` in the same frontmatter transaction. Provider identities stay
in `metadata-field-sources.series`, outside the user-facing series list.
Edit structured values in YAML source; Obsidian's standard Properties panel does
not provide a full editor for nested objects.

Library updates default to **Needs attention**, showing missing covers/details,
legacy series formats, protected metadata replacements and failures. **All books**
shows the complete queue. **Update all** checks every unprocessed book, including
ones hidden by the current display filter; after completion the queue returns to
the first Needs attention page. Existing values are never automatically replaced.
Rows explain available changes, and **Review** opens a fetched edition directly
in the metadata preview. A complete card with no differences stays out of the
attention list; source-unavailable facts are distinguished from up-to-date data.

## Editing series

Open a book, choose **… → Edit series…**, then add, remove or rename series and
set an optional nonnegative book number for each. Suggestions come from existing
library series. **Save** writes the structured property; **Cancel** leaves it
unchanged. Duplicate names and invalid numbers are rejected. Saving checks for
concurrent changes to the book/source/series. Manual series values, including an
explicit empty list, are not automatically replaced by catalog updates.

The detail toolbar keeps **Open note** visible. **…** also offers **Open note**,
**Open note in new tab**, and **Copy link**.

Manual/legacy memberships without provider IDs join an existing provider series
shelf when the normalized series name and complete author set identify exactly
one known source series. Ambiguous IDs remain separate. Matching uses the full
library so filtering cannot create a false unique match; no provenance is
invented or written back to the note.
