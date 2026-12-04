# Acceptance checks

## UI and library

- Jacket and movie Reel coexist without command/view/CSS/settings collisions.
- Reel-style gallery, search/filter/sort, details and stars are visually verified in an isolated vault, not just compiled.
- All UI is English with consistent capitalization. Film/TV terminology and irrelevant integrations are absent.
- The current status is always clear. Finishing a book updates it directly; a reset event form must not suggest the completion was undone.
- A visible `Open note` action opens the exact ordinary Markdown book note. `Open annotations` reaches that book's source notes. Editing the note then returning to the UI reflects changes.

## Metadata

- Search/add a new book and enrich an existing card are separate working flows; existing-card updates do not create duplicates.
- Candidate selection distinguishes neighboring volumes, original work vs edition, and audio vs print. At least one Russian series and one English book are verified against real source payloads.
- Metadata update preview preserves manual values and allows deliberate field replacement. Missing source data stays missing. Genre lists exclude titles/characters/archive flags.
- Covers remain available offline and manual covers survive source sync. Catalog page count never changes the denominator of device progress.
- More in series respects the selected membership/provider ID, excludes Litres audio editions, preserves explicit order and unknown numbers, and labels incomplete results honestly. Manual selection, provider switching, retry, stale responses, owned-book exclusion, all-owned empty state and Add book review require native isolated-vault acceptance. Catalog identities hide existing series members without title matching or silently merging device copies. Owned books missing the selected membership offer Add to series, preserve all existing series/provenance/manual values, and update only the chosen local copy. Verify Litres and Open Library, concurrent edits and delayed cache publication.

- Provider rating retains the supplied scale, optional count, provider and exact catalog identity; personal rating is unchanged. Missing/malformed ratings are omitted, and changing catalog identity cannot leave a previous book’s score attached. Verify actual payload fixtures and gallery/detail presentation.

## reMarkable

- Cover presence overlay and detail state agree. Test confirmed presence/removal, unknown/stale state, failed/partial sync, folder/tag filtering, disconnect, reupload with a different UUID and multiple device copies. A filtered-out book is not automatically absent; no note or UUID is deleted. Verify accessible labels and isolated-vault visual layout.
- A newly discovered EPUB/PDF catalog entry under the selected folder creates a card without requesting its EPUB/PDF bytes. When an unlinked same-title library card exists, refresh offers an explicit link or separate card before creating anything. Review distinguishes editions and volumes. Repair of an existing reader duplicate retains both notes and hides the retired card. Partial writes can resume without touching unrelated UUID conflicts.
- Recursive folder membership works without tags; multiple tags use OR with inherited tags. Trash and unrelated folders are excluded.
- Legacy and modern page order/UUID metadata, zero-based positions, deleted pages, first-page-only positions, malformed timestamps and missing metadata have meaningful tests.
- First valid progress initializes new/default statuses as 0% To read, intermediate Reading, 100% Finished. Later 100% does not auto-finish; only 0-to-positive may promote To read to Reading. User Finished/Abandoned/Paused and unknown states survive later device activity. Re-reading is explicit.
- Highlights, typed notes and handwriting attach to the correct UUID and page. Empty/erased pages and hidden layers do not create misleading annotations. No book background/OCR payload is imported.
- Repeat sync creates no duplicates, does not rewrite unchanged data, and avoids reparsing unchanged annotation data. Partial failures are reported per book without losing successful work.
- Test instrumentation fails if a provider attempts full EPUB/PDF retrieval. Expired credentials and oversized/malformed annotation files fail safely; logs contain no secrets.
- Final product operates without Bookshelf, Book Search Covers or Tagged Sync installed. If that milestone is not achieved yet, state the remaining dependency rather than claiming independence.

## Migration and delivery

- Dry run reports exact note/property changes and conflicts before applying anything.
- Synthetic migration fixtures include Cyrillic filenames, wikilink covers, missing properties, unknown fields, manual completion dates, legacy plain and collapsed-callout snapshots, annotations and duplicate source UUID conflicts.
- User text, links, rating, lists and metadata survive; imported snapshots are not fabricated reading history. Migration is restart-safe and has an actual rollback path.
- No live installation or migration is performed until the concrete cutover is authorized. Existing movie Reel and movie/series notes are untouched.
- Type checking, build, meaningful tests and visual verification pass; exact commands/results and remaining gaps are documented. Produce installable plugin artifacts and a concise migration preview.
