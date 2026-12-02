# Existing environment and handoff

Update 2026-12-02: the owner explicitly discarded the old local Books library and four old book plugins without backup, then authorized Folio installation and a clean Cloud rebuild. The primary vault now has 163 fresh Folio source cards. Later status-policy instructions seed from the first valid position and permit To read → Reading on later zero-to-positive movement. See PROGRESS.md for current verified state; the sections below describe the historical pre-Folio environment.

Verified locally on 2026-12-01 unless stated otherwise. Re-read actual state before migration: the owner continues editing the library.

## Paths and installed plugins

Live vault: `/Users/alexey/Documents/Obsidian/SecondBrain`.

- `Books/Library`: 163 Markdown book cards.
- `Books/Covers`: real catalog covers and legacy generated SVG placeholders. Do not delete unreferenced attachments as routine cleanup.
- `Books/Annotations`: UUID-named source notes, with handwriting SVGs under `Ink`. Some source documents have no meaningful marks.
- `Books/README.md`: operating guide.
- `Books/Metadata review.md`: 29 books without reliable enrichment matches.
- `.obsidian/plugins/reel`: movie reference, version 0.9.69. Do not read/copy its `data.json`; it contains unrelated credentials/settings.
- `.obsidian/plugins/bookshelf`: 0.21.3, currently the gallery.
- `.obsidian/plugins/book-search-covers`: 1.3.0, enabled, Open Library search.
- `.obsidian/plugins/bookshelf-remarkable-link`: custom reMarkable Book Catalog, manifest 2.1.1.
- `.obsidian/plugins/remarkable-tagged-sync`: 1.12.1, installed but disabled as an importer. Its connected cloud client is temporarily loaded by the custom integration.

Cloud source: device Books folder UUID `3d906987-6611-4471-ac9c-111ee746fbf0`. This is user configuration, not a universal default to hardcode in the new plugin. Its recursive catalog contained 163 book documents. Optional tag filter is empty; auto sync is enabled every 6 hours while Obsidian is open, with progress and annotation sync enabled. Never enable Tagged Sync's full importer: user explicitly prohibits book PDF/EPUB payloads.

## Existing frontmatter

Observed fields include `type: book`, `date`, `tags: [book]`, `ai-first: true`, `title`, `author` (array), `cover` (often an Obsidian wikilink), `cover-source`, `rating`, `lists`, `sources`, `links`, `genre`, `published`, `series`, `position-in-series`, `publisher`, `isbn`, `language`, `catalog-pages`, `metadata-provider`, `metadata-url`, `metadata-title`, `metadata-scope`, `metadata-updated`, `cover-url`, `cover-edition`, `original-language` and `written-year`.

Source fields: `remarkable-uuid`, `remarkable-name`, `remarkable-folder`, `remarkable-tags`, `remarkable-format`, `remarkable-page`, `remarkable-page-count`, `remarkable-progress` (0-100 numeric), `remarkable-last-opened`, `remarkable-annotations`.

UUID is the current device-document matching key. One card per imported document was created, not canonical deduplication by work. Current custom sync fills only empty title/author and preserves local catalog values. It never automatically deletes a local card on source disappearance.

## Progress and annotation bridge

137 cards initially received non-first-page progress. This is NOT a current count of Reading books: the owner subsequently marked books Finished manually.

Bookshelf derives progress/status from body list events under `Reading Journey`, rather than properties. Existing machine progress blocks look like:

```markdown
<!-- remarkable-progress:start -->
> [!info]- Прогресс reMarkable
> - 2023-07-29: 97%
>
> Страница 268 из 276.
<!-- remarkable-progress:end -->
```

These are snapshots, not genuine reading-session history. Current custom plugin intercepts a Bookshelf private reader method to parse the callout; an additional DOM observer changes form labels/capitalization. The owner reluctantly accepted these temporarily and wants the new product to avoid this architecture. Do not carry those mechanisms into Folio.

Annotations are embedded/linked via `remarkable-annotations` and `remarkable-notes` managed blocks. Quotes/typed notes are text; handwriting is SVG without the book background, not OCR. Manual changes to managed source annotation blocks currently prevent overwrites. Preserve user-authored material outside them and devise an explicit conflict policy for edits inside them.

## Enrichment already done

134 existing cards enriched using Litres/Open Library; 132 generated covers replaced, two preexisting real covers preserved. Genre/year available on 134 cards. ISBN/publisher/series/language filled when supplied; catalog page count is separate from device page count. 29 cards still have generated placeholders, listed in `Books/Metadata review.md`.

Some translated books use original-work metadata and covers from another edition. `metadata-scope: original work` marks this; do not treat it as an exact Russian edition match. Work-level first publication year and edition publication date must be separated in the new model. Open Library raw subjects were filtered to genre categories and print-edition covers selected where identifiable to avoid audio/CD art.

Verification at the end of enrichment: 163 cards, all note bodies unchanged, no PDF/EPUB files under Books. Reverify before any cutover.

## Reference contents and exclusions

The included local integration code is a source reference only. No tokens, plugin data/settings files, actual book notes, annotation contents, covers or account data are included. The new session can inspect local implementation/schema read-only when necessary. Never export private notes or credentials to the new Git repository.

The current setup must remain operational until a reviewed cutover. This starter does not install, disable or migrate anything.
