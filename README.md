# Folio

An independent Obsidian book-library plugin adapted from Reel 0.9.69. It uses Reel’s sidebar, compact toolbar, cover/dense/list modes and detail composition. It provides a cover grid, book details, explicit reading status, half-star ratings, liked/filter/sort controls and visible Open note navigation. Ordinary Markdown frontmatter is authoritative.

Open Library and Litres search, Add book, Update metadata and Change cover now work with previews and local cover storage. My notes renders the book note body; Annotations displays an existing linked annotation note. Native reMarkable Cloud synchronization/annotation import and migration tools are not shipped yet. See [progress and verification](docs/PROGRESS.md) for the exact baseline, scope, checks and remaining gaps.

## Development

Use the supplied devenv/direnv environment, or Node.js 22, npm and Python 3.

```sh
npm ci --ignore-scripts
npm test
npm run typecheck
npm run build
npm run package
```

Installable development artifact: `dist/folio-0.5.4.zip`. MIT attribution is included. Do not install into the live library before a reviewed migration/cutover.

## Isolated verification

```sh
npm run prepare:test-vault
# Open /tmp/Folio-Test-Vault in a separate Obsidian test profile with CLI enabled.
npm run test:obsidian
# Explicit live public-catalog acceptance check:
npm run test:catalog-live
```

Preparation resets synthetic fixtures only at that fixed temporary destination. The integration script rejects other vault paths. This plugin is enabled only in the synthetic test vault; it does not need other book plugins.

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

Status values: To read, Reading, Finished, Paused, Abandoned. Missing status stays unset. Device position cannot auto-finish a book. Local cover wikilinks, existing metadata and custom properties are preserved; body text is not required for the library UI.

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
