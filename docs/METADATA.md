# Metadata workflows — Folio 0.3.0

## User flows

- **Add book**: choose Open Library or Litres; search by title/author, or ISBN in Open Library. Open Library search returns works, so choose a particular edition from paginated results or explicitly select original work metadata. Review fields and optional catalog cover, then create a normal Markdown note with `type: book` and `status: To read`.
- **Update metadata**: starts from an existing card and always updates that exact note path. Nonempty values default to unchecked. Only checked changes are applied; no new card is created.
- **Change cover**: uses the same provider/candidate selection but applies only a cover. It does not reassign the book's work/edition identifiers or bibliographic provenance. The selected cover's edition may differ from the book's edition; that distinction remains explicit in properties.

Cover preview comes from catalog image endpoints only. Applying reuses validated preview bytes from a bounded four-image memory cache. Images are checked for JPEG/PNG/WebP signatures and a 4 MiB per-image limit. Files use a content hash under `Books/Covers`; existing image files are never overwritten. Referencing a manual/local cover is preserved unless the user explicitly selects replacement. There is no attachment cleanup.

## Sources and identity

Open Library uses documented work search, work/edition JSON and edition listing endpoints. Search candidates have work IDs, while edition choices have separate edition IDs. Work-level metadata supplies neither edition language, publisher/page count nor an arbitrary edition cover. Unknown publication dates such as `xxxx` are omitted. Subjects are restricted to a small explicit genre vocabulary; unrecognized subjects remain absent rather than being imported as genres. Audio formats and explicitly audio-labeled titles cannot be applied as text editions.

Litres reads structured data embedded in anonymous public catalog/search pages. JSON string chunks are decoded without executing JavaScript; only the observed `searchData`, `initialArt`, and matching Book JSON-LD records are interpreted. Text-book records are selected explicitly; audiobook hits are omitted. A single supplied series and its `art_order` are retained; multiple series are not arbitrarily collapsed. Genre categories come from `genres`, never arbitrary `tags`. This is a web-schema adapter, not a contracted/stable authenticated partner API; schema changes and network/rate-limit failures surface as errors and can be retried. A 20-second waiting timeout keeps a stalled request from holding the UI indefinitely; the underlying native request cannot be canceled through the current Obsidian requestUrl API. No account or book-file API is called.

Public payload subsets and their source URLs are recorded in `tests/fixtures/README.md`. Live verification used Jane Austen's Pride and Prejudice (work OL66554W, selected hardcover OL50444320M) and Сергей Лукьяненко's Ночной Дозор (Litres 119466, Дозоры volume 1). Full book files and reading samples were not requested.

## Properties and preservation

Existing bibliographic fields are retained: title, author, genre, published, series, position-in-series, publisher, isbn, language and catalog-pages. `original-published-year` is distinct from edition `published`. `written-year` is a year, not an inferred exact date; a padded raw source date is retained under that field's provenance with year precision.

- `metadata-field-sources`: per-field provider, provider ID, scope and source URL. This preserves attribution when deliberately combining facts from different sources.
- `metadata-provider`, `metadata-url`, `metadata-scope`, `metadata-updated`: last applied bibliographic selection; not a claim that all preserved manual values came from that source.
- `openlibrary-work-id`, `openlibrary-edition-id`, `litres-edition-id`: separate catalog identities, independent from `remarkable-uuid`. No title-based matching/merging.
- `cover`: local wikilink; `cover-source`, `cover-url`, `cover-edition` and the per-field provenance describe the chosen image.

An already-added catalog identity cannot be silently added again. Distinct editions are not merged by title. Native reMarkable multi-copy handling is not implemented in this release and must treat device UUIDs independently.

Preview captures current values. Applying checks all selected fields and provenance before mutating any frontmatter keys. A concurrent edit aborts the update and asks for a fresh review. Body text, status/rating/liked, links, lists, unknown properties and source position values are untouched by metadata enrichment. `fileManager.processFrontMatter` is the write boundary. A downloaded image can remain unreferenced after a conflict; retaining it is deliberate, because attachment deletion is not part of enrichment.

## Personal notes and annotations

The detail screen's **My notes** renders the body of the book's ordinary Markdown note using Obsidian's Markdown renderer. **Annotations** renders the separately linked `remarkable-annotations` note. Rendering components are unloaded on navigation/refresh; neither section rewrites its note. Open note and Open annotations remain available.

This is display of existing linked annotation notes. It does not yet import highlights or ink from reMarkable. Native token authentication, cloud catalog/progress/annotation transport, ink parsing and migration remain separate upcoming work.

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
