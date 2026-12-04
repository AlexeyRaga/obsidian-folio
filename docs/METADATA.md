# Metadata workflows — Jacket 0.6.0

## User flows

- **Add book**: choose Open Library or Litres; search by title/author, or ISBN in Open Library. Open Library search returns works, so choose a particular edition from paginated results or explicitly select original work metadata. Review fields and optional catalog cover, then create a normal Markdown note with `type: book` and `status: To read`.
- **Update metadata**: starts from an existing card and always updates that exact note path. Nonempty values default to unchecked. Only checked changes are applied; no new card is created.
- **Change cover**: uses the same provider/candidate selection but applies only a cover. It does not reassign the book's work/edition identifiers or bibliographic provenance. The selected cover's edition may differ from the book's edition; that distinction remains explicit in properties.

Cover preview comes from catalog image endpoints only. Applying reuses validated preview bytes from a bounded four-image memory cache. Images are checked for JPEG/PNG/WebP signatures and a 4 MiB per-image limit. Files use a content hash under `Books/Covers`; existing image files are never overwritten. Referencing a manual/local cover is preserved unless the user explicitly selects replacement. There is no attachment cleanup.

## Sources and identity

Open Library uses documented work search, work/edition JSON and edition listing endpoints. Search candidates have work IDs, while edition choices have separate edition IDs. Work-level metadata supplies neither edition language, publisher/page count nor an arbitrary edition cover. Unknown publication dates such as `xxxx` are omitted. Subjects are restricted to a small explicit genre vocabulary; unrecognized subjects remain absent rather than being imported as genres. Audio formats and explicitly audio-labeled titles cannot be applied as text editions.

Litres reads structured data embedded in anonymous public catalog/search pages. JSON string chunks and bounded Flight record/path references are decoded without executing JavaScript; only the observed `searchData`, `initialArt`, and matching Book JSON-LD records are interpreted. Text-book records are selected explicitly; audiobook hits are omitted. All named series are retained as a structured list, with each explicit `art_order` attached to its own series. Unnumbered publisher collections are kept without invented positions. Genre categories come from `genres`, never arbitrary `tags`. This is a web-schema adapter, not a contracted/stable authenticated partner API; schema changes and network/rate-limit failures surface as errors and can be retried. A 20-second waiting timeout keeps a stalled request from holding the UI indefinitely; the underlying native request cannot be canceled through the current Obsidian requestUrl API. No account or book-file API is called.

Public payload subsets and their source URLs are recorded in `tests/fixtures/README.md`. Live verification used Jane Austen's Pride and Prejudice (work OL66554W, selected hardcover OL50444320M) and Сергей Лукьяненко's Ночной Дозор (Litres 119466, Дозоры volume 1). Full book files and reading samples were not requested.

## Properties and preservation

Existing bibliographic fields are retained: title, author, genre, published, series, position-in-series, publisher, isbn, language and catalog-pages. `original-published-year` is distinct from edition `published`. `written-year` is a year, not an inferred exact date; a padded raw source date is retained under that field's provenance with year precision.

- `metadata-field-sources`: per-field provider, provider ID, scope and source URL. This preserves attribution when deliberately combining facts from different sources.
- `metadata-provider`, `metadata-url`, `metadata-scope`, `metadata-updated`: last applied bibliographic selection; not a claim that all preserved manual values came from that source.
- `openlibrary-work-id`, `openlibrary-edition-id`, `litres-edition-id`: separate catalog identities, independent from `remarkable-uuid`. No title-based matching/merging.
- `cover`: local wikilink; `cover-source`, `cover-url`, `cover-edition` and the per-field provenance describe the chosen image.

An already-added catalog identity cannot be silently added again. Distinct editions are not merged by title. Native reMarkable cards are matched independently by device UUID; catalog enrichment does not merge them by title.

Preview captures current values. Applying checks all selected fields and provenance before mutating any frontmatter keys. A concurrent edit aborts the update and asks for a fresh review. Body text, status/rating/liked, links, lists, unknown properties and source position values are untouched by metadata enrichment. `fileManager.processFrontMatter` is the write boundary. A downloaded image can remain unreferenced after a conflict; retaining it is deliberate, because attachment deletion is not part of enrichment.

## Personal notes and annotations

The detail screen's **My notes** renders the body of the book's ordinary Markdown note using Obsidian's Markdown renderer. **Annotations** renders the separately linked `remarkable-annotations` note. Rendering components are unloaded on navigation/refresh; neither section rewrites its note. Open note and Open annotations remain available.

Native Cloud import also creates linked annotation notes for supported highlights, typed text and local SVG handwriting. See REMARKABLE.md for transport and format limits.

## Verification commands

```sh
npm test                       # offline fixture tests
npm run typecheck
npm run build
npm run test:obsidian           # fixed synthetic vault, no live provider requirement
npm run test:catalog-live       # explicit real-provider acceptance test, fixed synthetic vault
node scripts/verify-metadata-writes.mjs
npm run package
```

The live-provider scripts create/modify only synthetic test cards and request only public catalog metadata/images. They do not access a user cloud account or live vault. Rerunning the live test replaces its own test card through Obsidian's recoverable delete command. The metadata-writes script exercises cover-only identity and authoritative concurrent-edit rejection.

## 0.3.0 picker presentation

The picker now follows Reel’s suggestion rows and cover/title preview header, with arrow-key result navigation and debounced search. Open Library work results may carry a representative thumbnail for browsing only; exact edition selection is still explicit and original-work fallback still supplies no edition cover to apply. Personal notes/annotations appear behind content tabs in the Reel-derived detail composition. Data ownership and conflict checks above are unchanged.

## Batch missing covers (0.6.0)

**Find covers** in the toolbar or command palette opens a queue of cards without any existing cover property. **Search next 10** and **Search all** perform paced catalog requests; **Stop** prevents further requests after an in-flight request finishes. Per-card failures can be retried. Closing stops subsequent searches. Reopening retains the in-memory queue until plugin unload/restart.

Since 0.6.1, owner-authorized strong matches save automatically during search through the same guarded repository. Uncertain proposals start unchecked. **Apply selected** remains available for explicitly selected uncertain editions. Each row offers **Review** through the existing edition picker. Missing author/language, partial title matches, multiple plausible editions or further edition pages require review. Known conflicting authors, languages, series volumes and audio formats are rejected. Open Library work thumbnails are never applied as edition covers. Search examines up to three plausible hits and the first 20 editions per work; it is deliberately bounded, not exhaustive.

Default application changes only the cover and its provenance. **Also fill missing metadata (keep existing values)** is optional and off by default. Existing values, manual status/rating, source progress, unknown properties, note bodies and catalog edition identity remain protected. Repository conflict checks reject concurrent edits, including a cover added after the preview. Cover image bytes are signature/size validated and stored locally through the existing repository. A failed transaction may leave an unreferenced image; no attachment cleanup occurs.

Source refresh does not automatically select catalog editions. Sparse source filenames may produce no reliable proposal; use Review to edit the query or provider. This queue is independent of reMarkable file transport and never requests book payloads.

## 0.7.0 — saved editions, titles, filenames and descriptions

**Fill details** in the toolbar (command: Fill missing book details) previews missing fields across the existing library, including books that already have covers. Uses a saved bibliographic edition first; a cover edition is only a fallback when no bibliographic edition identity exists and its provider/ID/provenance agree. Missing/ambiguous identities need Review; no title-based merging. Apply updates writes only reviewed empty fields and eligible managed titles. Covers are not redownloaded or replaced. Requests are paced; per-book failures remain retryable. Closing stops subsequent requests and retains proposals until plugin unload/restart.

Titles matching `folio-managed-title` or the original `remarkable-name` can be replaced with a chosen catalog title. Manually changed titles are preserved. New cards record `folio-managed-title` and `folio-managed-filename`. Filenames use `Title (year) — Author.md`, omit unknown year/author, sanitize invalid characters and bound UTF-8 length. Collisions receive a short identity suffix; copies are not merged. Only unchanged managed filenames or exact legacy `reMarkable UUID.md` source names are eligible for automatic rename. Supported Obsidian fileManager rename preserves links. A manually renamed file is not reclaimed. The Update Jacket-managed book filenames command also handles source-only cards.

`description` is ordinary frontmatter text with per-field catalog provenance. Provider HTML is converted to plain text without loading resources; existing descriptions stay protected. Long descriptions appear as four lines with Read more/Read less. Verified catalog page URLs appear as clickable View on Litres / View on Open Library links, with separate description/cover links where sources differ. See PROVIDERS.md for researched future providers.

## Unified library update (2026-12-03)

The library toolbar now exposes one **Update library** action for covers and metadata. It includes All books / Without covers / Missing details / Needs review filters, scoped Update next 10 / Update all, automatic confident updates, and explicit Review/Apply selected for uncertainty. Legacy cover/detail command IDs redirect to the same window. Per-book Change cover remains a deliberate replacement action.

The list is reconciled with current book notes on opening and on metadata/file changes. Queue identity uses the stable vault file object, with unique source UUID recovery after an external rename/cache rebuild. Titles and catalog IDs are never used to merge local notes; duplicate source UUIDs remain distinct. Pending proposals survive close/reopen and renaming. Source rebinding invalidates the previous document's proposal. The queue remains session-only.

Without covers checks whether the referenced local supported image exists and is nonempty, independently of previous Applied status. Broken/unsupported cover properties remain protected against automatic replacement and are offered for Review. Missing details means missing author, publication value or synopsis; optional series/volume do not make a standalone book incomplete. These are view filters, not claims that a provider can supply every missing fact.

Saved bibliographic edition identity takes precedence over a potentially different cover edition. Known editions fill missing fields without downloading/replacing an existing cover. Confident new matches can save cover plus missing fields in one guarded repository transaction. Unknown bindings and malformed/mismatched identities require Review. No reMarkable transport, note-body, token or property-storage architecture changes are included.

## English search and canonical genres; Litres text records (2026-12-03)

Open Library retries an unmatched English title query without a leading The/A/An, merges by provider identity and promotes matching titles. This is query normalization only: it does not rewrite note titles or weaken edition/author matching. Verified public example: The Last Argument of Kings otherwise misses canonical Last Argument of Kings (OL8400952W).

Open Library works may now contain `genres: ["/tags/OL169T"]`. The adapter reads these public JSON tag records, verifies exact identity/type and `tag_type: genre`, and forwards canonical labels into edition metadata with work-level provenance. Existing genre values remain protected. Optional tag failures use a small explicit subjects/synonym vocabulary; people/places/themes are not copied as genres. No arbitrary tag URL, book file or reading endpoint is requested. A real OL48141312M → OL8400952W → OL169T metadata-chain check produced Fantasy and a synopsis.

Litres Flight record parsing now handles anonymous hint records and UTF-8 byte-counted T text blocks with no newline before the next record. Named fields are read from parsed models, never synopsis text that merely resembles JSON. This fixes actual public edition 118971 (Власть несбывшегося); identity, authors and synopsis were validated on its downloaded public catalog page. Missing/unreadable edition data now has a distinct message from a real ID mismatch. The parser still evaluates no provider JavaScript.

## Local covers (0.8.1)

A book's detail actions include Choose local cover. Choose from vault searches existing JPG/PNG/WebP files, or Upload image opens the native file chooser. A decoded image preview and Save cover confirm the selected image. Images are limited to 4 MiB and signatures are checked; uploads are header-checked before the full file is read. No provider lookup, account, OCR or external upload is involved.

An existing vault image is linked in place. Uploads are copied into Books/Covers using a local content hash; existing attachments are never overwritten or deleted. The book's cover source becomes local and obsolete cover URL/edition attribution is removed. Bibliographic provider IDs and all unrelated field provenance remain. Only cover-related properties change via processFrontMatter, with checks for concurrent cover edits, note source rebinding and image modifications after preview. Automated enrichment preserves these local covers.

Choose from vault displays local image thumbnails, filenames and searchable/highlighted paths. Thumbnail loading is lazy and has a neutral unavailable-preview fallback; choosing/saving behavior is unchanged.

## Multiple series — 0.8.7

`series` is now a list of `{name, position?}` objects; `position` is an optional
nonnegative numeric position within that specific series, not a split physical
volume parsed from the title. Litres preserves every named series and each
explicit art_order, including unnumbered publisher collections. Open Library
retains all supplied series names without inventing positions. Provider/series IDs
are recorded under metadata-field-sources.series.identities.

Legacy scalar series/position-in-series and string-list series remain readable.
No onload migration occurs. The metadata preview presents the entire series list
as one selectable change; a nonempty legacy series is protected by default.
Explicit application replaces series and removes position-in-series atomically,
checking both old values against the preview first. Structured series never
borrow the stale scalar position. Normal source/file identity and provenance
conflict checks still apply. No separate series-memberships field is shipped.

The same note appears on each applicable series shelf, ordered by that shelf's
position. Search includes all series names; totals still count unique notes.
Missing positions stay unknown. Same-name series author boundaries remain
conservative. Use the detail screen’s … → Edit series… editor for nested series values; YAML
source editing remains optional.

## Manual series editor — 0.8.10

The editor writes through processFrontMatter with a captured TFile identity,
book/source/catalog identity guard and exact checks on prior series, legacy
position and series provenance. Replacement files and concurrent edits reject
before mutation; unrelated metadata and bodies remain untouched. Explicit Save
removes the obsolete standalone position and marks series provenance as manual.
Catalog fill-empty logic respects manual provenance even for an empty series list.
Unchanged series names retain valid source identities for grouping; renaming or
removing a series drops its old identity. No provider requests are made.
