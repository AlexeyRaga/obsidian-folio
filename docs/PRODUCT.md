# Product requirements

## Goal

The owner likes Reel for films and wants the same interaction quality for books in Obsidian. The existing Bookshelf implementation feels confusing and requires fragile runtime adaptations. Build an independent book adaptation from Reel's source, with clear book semantics, standard Markdown notes, internet metadata search and native reMarkable sync.

## Library and UI

- Match Reel's recognizable poster/cover grid, spacing, typography, detail screen/sheet, search, filters, sorting, stars and liked interaction. Inspect its real source and the installed version before adapting; a generic new gallery is not an equivalent result.
- All UI is English, with consistent capitalization (including `Add`, never `add`). Note titles and user content retain their original language.
- One ordinary Markdown note per library book. Support books added manually without a reMarkable counterpart.
- Clear persistent status: `To read`, `Reading`, `Finished`, `Paused`, `Abandoned`. Status changes are direct actions with immediate visible confirmation; do not present an event-entry dropdown as if it were the current status.
- Clicking a cover opens the familiar Reel-style detail screen. Provide a visible, named `Open note` action there. Notes and annotations must be readily accessible. Additional shortcuts may be added, but must not replace this clear default without the owner's instruction.
- Details include cover, title, authors, series/order, genres, year, publisher, ISBN, language, catalog page count, personal rating/liked, status, device progress, personal notes access and imported annotations access where available.
- Search/filter by title, author, genre, series and status; keep lists. Preserve useful Reel patterns for rating and browsing. Film-specific cast, trailers, streaming, episodes and watch actions must not leak through.
- `More in series` is a rounded icon button aligned right on each detail membership and series shelf. It hides books already attached to the selected series, offers `Add to series` for an existing library book missing that membership, and routes `Add book` for absent catalog identities through normal edition/metadata review. Preserve existing memberships and only supplied volume numbers. Litres candidates must explicitly list the selected series ID; Open Library work search remains a user-confirmed membership choice. When none remain, show a clear empty-result message, scoped to the catalog/page when coverage is incomplete. Saved Litres series IDs open directly; manual memberships require explicit catalog-series selection. Open Library results are search candidates, not a guaranteed complete or ordered series. Never infer missing volumes or library membership from titles.
- Reading dates and deliberate reading history may exist, but device snapshots must never appear as invented `0%-99%` sessions. Re-reading must be explicit.

## Metadata and covers

- `Add book`: search by title/author (ISBN when supplied), inspect results, choose a work/edition, download cover and available metadata, create a note.
- `Update metadata` / `Change cover`: work on an EXISTING book without duplicates. Show proposed changes and preserve manual values. Allow deliberate replacement of selected fields.
- Use provider adapters. Current useful providers: Litres for Russian books and Open Library for English/original works; Google Books is optional only when a suitable user API key/quota is available. Do not depend on an anonymous Google Books quota that has already failed.
- Validate title, authors, volume/part, translation and format. Never pick an audiobook/CD cover or a neighboring volume silently. Exact edition, original work and uncertain matches must be distinguished.
- Fill only facts actually supplied by a source. Genres must be genres, not an unfiltered subjects list containing book titles, character names, archive flags or languages.
- Keep source URLs/provider IDs, work vs edition IDs and provenance. Distinguish original publication year from edition publication date; do not set a Russian book's language to English merely because metadata came from the original work.
- Covers are downloaded images in `Books/Covers`, with a neutral honest missing-cover state. Do not mass-generate fake book jackets as if they were real covers.
- Bulk enrichment needs a preview, conservative matching, per-book failures and retry. Do not overwrite correct manual covers or metadata.

- Provider ratings: fetch an aggregate rating when actually supplied by the selected catalog identity. Display it separately from the personal rating, with provider name, original scale and rating count when supplied; preserve source identity/provenance. Missing ratings stay absent. Never overwrite the user rating or combine scores across providers/works/editions. Verify actual provider payloads before implementing.

## reMarkable

- Native reMarkable Cloud, token-based connection; no replacement device OS, SSH/SFTP requirement, or repeated browser sign-in.
- Select the device `Books` folder recursively, including both EPUB/PDF document catalog entries and excluding trash. A tag is not required. Offer optional multiple-tag filtering with OR semantics and inherited folder tags.
- After upload and device-to-cloud sync, newly discovered books appear in the local library on manual refresh or scheduled refresh while Obsidian is open. Clearly distinguish source sync from metadata enrichment.
- Track positions and page counts from metadata, including modern page UUIDs and legacy last-opened indexes. Preserve page-order/deletion semantics. Treat progress as a position snapshot, not proof every intervening page was read.
- When sync is connected, show an accessible reader-device overlay icon on the cover for books confirmed present, and explain presence in book details. Distinguish confirmed present, confirmed absent and unknown/stale; a saved UUID alone is not current presence. Presence is cloud-catalog evidence, not proof of a locally downloaded/offline device file. Owner reconfirmed current-presence reconciliation: reuse the catalog already fetched by ordinary sync, with no additional presence requests and no network access when rendering cards. Reconcile against the full catalog independently of import folder/tag filters; only a successful authoritative catalog can establish absence. Failed/partial sync or disconnection must not falsely mark books absent. Preserve notes and source UUIDs on removal; treat multiple device copies explicitly.
- Device presence/progress and optional source tags come from reMarkable. Bibliographic enrichment comes from internet book catalogs. Do not scrape covers from the reMarkable web app or download EPUB/PDF to obtain them.
- Import textual highlights as text, typed notes as text, handwritten strokes as locally rendered SVG without the book background. No OCR. Link annotations to their exact source document/page and library note.
- Sync must be incremental, idempotent and resilient; unchanged annotations should not be reparsed unnecessarily. Handle source removal, token expiry, malformed/large annotation files and partial failures without losing local notes.
- Later owner-approved policy: first valid progress classifies new/default cards as To read at 0%, Reading at intermediate positions and Finished at 100%. Preserve existing explicit/unknown statuses at initialization. On later syncs, only a 0-to-positive movement promotes To read to Reading; later 100% never completes a book. Finished/Abandoned/Paused remain unchanged. Persist initialization and status provenance; do not invent dates/sessions. Re-reading requires explicit intent.
- Final product should not require Bookshelf, Book Search Covers or Tagged Sync. Inspect licensing and use a maintained cloud client or implement a narrow read-only client; do not simply hide a runtime dependency on the old plugins.

## Data expectations

Keep existing `Books/Library`, `Books/Covers` and `Books/Annotations` paths where practical. Store status/progress and reading history in properties. Do not require a `Reading Journey` paragraph or any prose/HTML marker in note bodies for the interface to work. Standard Obsidian navigation and editing must remain usable without the plugin.

## Not required for the first working version

Movie/TV integrations, episode tracking, Trakt, Mastodon, AI recommendations, new-episode checks, social publishing, paid OCR, remote book storage or a universal media framework. Discover, diary and statistics can be adapted later where meaningful; do not fabricate parity with TMDB's recommendation ecosystem.

## Reader presence filtering — owner clarification (2026-12-03)

Use the last saved presence boolean for badges and Reader filters; an overall sync/annotation failure or a stale marker does not hide a previous known result. On reader includes saved true. Not on reader includes saved false and library books without a reader UUID/presence link. Linked books without any presence snapshot remain unknown. Ordinary sync updates known presence/absence from catalog evidence and preserves the previous value on incomplete evidence; keep UUID/progress/annotation links after removal. No title-based identity inference or additional presence network requests. Reader filters compose with other library filters, expose a removable active chip and reset via Clear filters.

## Inline personal notes

My notes supports Edit inside the detail view, automatic body saving and Done to return to Markdown preview. There is no manual Save requirement. Rating/status/liked/metadata/source property writes preserve the text; body writes preserve all latest properties. External body edits cause a visible conflict without overwriting the external text or discarding the local draft. Keep explicit Open note navigation. Draft editing state survives ordinary redraw/navigation within the plugin session; unsaved conflicts are not claimed durable across restart.

Inline notes use a themed CodeMirror 6 source editor with Markdown support and undo/redo. Do not describe it as the full native Obsidian Live Preview editor or imply automatic support for vault-link completion, image paste or all editor extensions. Keep font/colors integrated with Obsidian theme variables.

Normal note autosave is silent: do not show Saved/Unsaved/Saving labels. Keep Done fixed at the toolbar's right edge. Only errors/conflicts show a separate message and Retry; these must not move or resize Done.
