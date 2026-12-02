# Progress — 2026-12-01

## Current milestone — 0.3.0

The UI now directly adapts Reel’s shell/sidebar, compact toolbar, gallery/list modes, detail hero/panels and catalog-picker patterns. Metadata search/add/update/cover selection and personal-note/linked-annotation display are implemented. Native reMarkable connection/sync, actual annotation import, migration and live cutover are still **not implemented**. The original 0.1.0 handoff below is historical; the 0.3.0 update at the end records the current behavior and checks.

## Delivered milestone — 0.1.0

The first local-library slice is implemented and verified in real Obsidian 1.15.1 with synthetic Markdown notes. This is not the complete Folio product. No live plugin installation, live note migration, plugin disabling, or cloud connection was performed.

Development directory verified: `/Users/alexey/src/github/obsidian-folio`, outside the live vault and installed plugin directories. Existing staged starter changes were preserved; no commit was made.

## Exact upstream baseline and attribution

- Repository: https://github.com/virus7976/2026-08-16_obsidian_plugin-movie-tracker_v1
- Annotated tag: `0.9.69`.
- Tag object: `8de1edf20f3d332b6f36ee9e757482dc08e42ec2`.
- Peeled commit: `f3c873f26371080e2c50a6521ad37e522a016f49` (`0.9.69: IMDb link on title page, diary contrast`). This was also HEAD when cloned.
- Both downloaded and installed Reel manifests declare `0.9.69`. This verifies the version correspondence, not byte-for-byte equality of the installed minified bundle.
- Downloaded LICENSE verified as MIT, `Copyright (c) 2026 Reel contributors`. Preserved verbatim in root `LICENSE`; root `NOTICE` credits Reel and Virus7976.
- Verbatim reference excerpts and SHA-256 hashes: `upstream/reel/` and `upstream/BASELINE.json`. These excerpts are outside the executable TypeScript/build include paths.
- Working upstream clone, including history and tests: `/tmp/folio-reel-upstream` (temporary, not needed to build Folio).
- Never read/copied Reel `data.json` or credentials. Installed Reel source/settings were not modified.

## Source map and adaptation decisions

- Reel `src/render/grid.ts`: adapted poster/caption hierarchy, fixed-corner rating/liked marks, tap/keyboard navigation and 500 ms / 8 px hold thresholds into Folio's grid. Context menu offers explicit book statuses and Open note. Pending hold timers are canceled when cells are discarded.
- Reel `src/ui/detail.ts`: adapted in-view back bar, cover/title hero, immediate controls and responsive detail columns. Replaced film facets and event-entry actions with book metadata and an explicit reading status selector. Open note is a named primary button.
- Reel `src/ui/stars.ts`, `src/util/ratings.ts`, `src/util/haptics.ts`: retained actual source with namespace changes, formatting and accessible star labels. Half-star picking and tap-current-value-to-clear behavior retained.
- Reel `styles.css`: retained applicable component rules in original cascade and media/supports conditions through `scripts/adapt-styles.py`. Only Folio component selectors survive; variables are scoped to the Folio view. `src/book-styles.css` adds book layout and narrow-pane fixes. No unrelated film UI modules are bundled.
- Build: upstream TypeScript + esbuild stack, TypeScript 5.4.5 and esbuild 0.20.2. Obsidian typings pinned to 1.8.7 rather than mutable `latest`; npm lockfile retained. Python 3 generates the source-derived stylesheet. Node 22 used.
- Identity: plugin `folio`, view `folio-library`, command `folio:open-library`, CSS classes/properties `folio-*` / `--folio-*`. No runtime dependencies on Reel, Bookshelf, Book Search Covers or Tagged Sync in this slice.

## Implemented behavior and schema

- Index Markdown notes under configurable `Books/Library` with `type: book`. A file path identifies a local note; same-title notes remain distinct. No title-based deduplication.
- Gallery with title/author/genre/series/list text search; status, genre, list and liked filters; title/author/rating sort. Filters and gallery scroll survive detail/back navigation within the view.
- Detail: author, series/order, genre, publication value, language, publisher, ISBN, catalog page count, lists, personal rating/liked, manual status and available device position. Open annotations resolves the existing `remarkable-annotations` note link.
- Existing local covers are resolved through Obsidian link resolution; no remote cover downloads yet. Missing cover is honestly labeled No cover.
- `status`: `To read`, `Reading`, `Finished`, `Paused`, `Abandoned` (case-insensitive reads; canonical English writes). Missing/unknown status stays unset/visible until deliberately selected. This avoids inventing To read for legacy cards with unparsed manual completion history.
- `rating`: numeric 0.5–5 in half steps; clearing deletes only this property. `liked`: boolean. Updates use `fileManager.processFrontMatter` and touch only explicitly changed keys. Unknown fields and dates stay intact; no required body blocks.
- Source properties remain separate: `remarkable-page`, `remarkable-page-count`, `remarkable-progress`. `catalog-pages` never supplies the device denominator. 100% does not change status. No snapshots are promoted to sessions, no completion dates or rereading events are fabricated.
- Metadata-cache changes update the view. Exact note navigation, external property edits, returning to detail and plugin reload are exercised against real Obsidian.

## Verification actually performed

- `npm test`: **15 tests passed**. Non-book exclusion, missing/unknown statuses, manual status precedence at 100%, unknown metadata preservation, idempotent patches, rating clearing/validation, separate page denominators, malformed positions, Cyrillic search, composed filters, same-title identities and retained Reel half-star semantics.
- `npm run typecheck`: passed.
- `npm run build`: passed (stylesheet generation, strict TypeScript, production esbuild).
- `npm --prefix /tmp/folio-reel-upstream test`: entire upstream test chain passed, exit 0. Log: `/tmp/folio-upstream-tests.log`. This checks the selected upstream baseline; it does not substitute for Folio's own tests.
- `node scripts/verify-obsidian.mjs`: **16 integration checks passed**, final rerun against the packaged source. The script refuses any vault path other than `/tmp/Folio-Test-Vault`. Real API writes preserved the synthetic note body byte for byte and kept unknown fields/lists/source values. Checked Cyrillic/series search, filters, rating sort, 100% remaining Reading, direct Finished, half-star write, Open note, property edits reflected on return, Open annotations, reload persistence and no captured runtime errors.
- Actual Obsidian screenshots inspected: desktop gallery/detail and 390 px mobile-emulated gallery/detail. Narrow detail initially overflowed; fixed min-width, wrapping and cover sizing. Confirmed final `clientWidth = scrollWidth = 390`. Mobile emulation was returned to desktop mode afterward. This is desktop Electron emulation, not a real iOS/Android device test.
- Screenshots retained in `docs/verification/`. All content is synthetic; no live notes/images are included.
- CSS parsed with esbuild without warnings. Source excerpts checked against their baseline hashes.
- `npm run package`: produced `dist/folio-0.1.0.zip`, containing main.js, styles.css, manifest.json, LICENSE and NOTICE.
- npm install reported three moderate dev-dependency advisories in the retained stack. No automatic major-version upgrade was applied; assess toolchain upgrades independently of the adaptation baseline.

## Isolated test environment

- Fixture sources: `test-vault/`, six invented English/Russian books covering five statuses plus unset, with an annotation navigation fixture. No real book files, credentials, private notes or fake catalog covers.
- Runtime test vault: `/tmp/Folio-Test-Vault`.
- Separate Obsidian profile: `/tmp/folio-obsidian-profile`. Only that profile was configured/restarted for verification; the default profile and live vault configuration were not changed.
- `npm run prepare:test-vault` copies a fresh build and resets only the fixed synthetic destination. Never accepts an arbitrary live destination. `npm run test:obsidian` requires the synthetic vault open in a CLI-enabled Obsidian instance. CLI scripts inspect returned output because CLI failures can have exit status 0.
- Native computer-use startup failed (`Sky Computer Use native pipe startup failed`); actual Obsidian CLI/DOM/screenshots provided the verification path instead. No browser login was used.

## Remaining work recorded at 0.1.0 (superseded below)

1. Metadata is next: inspect real Open Library and Litres payloads/schema, retain public provider fixtures, implement separate Add book and Update metadata/Change cover flows with candidate/edition selection and field previews. Cover persistence/offline rendering and manual cover preservation still need verification with real catalog images. Author/series search exists, but separate author/series dropdown filters and list editing are not yet provided.
2. Native reMarkable transport/token storage and parser licensing evaluation are **not implemented**. Reference integration was inspected as evidence of legacy behavior; no borrowing of Tagged Sync internals was retained. There is currently no network transport or EPUB/PDF retrieval code in Folio. Forbidden-download instrumentation, sync/annotation idempotence, credential redaction and malformed provider payload tests belong to that implementation stage and have not been claimed as passed.
3. Explicit reading dates/history and rereading UI, source presence, highlighting and ink SVG import remain to be implemented. Existing properties are preserved, not migrated/interpreted.
4. Migration preview, backups, apply/rollback and legacy block handling are **not implemented**. No migration preview can yet be supplied for the actual 163-card library. Do not install this slice live or disable the old setup. Live cutover still requires a concrete reviewed preview and separate authorization.
5. Coexistence has independent identifiers and no Reel selectors in executable code/styles, but simultaneous Reel+Folio runtime behavior has not yet been visually tested. No first-slice completion claim extends to that final acceptance item.


## 0.2.0 update — metadata, covers and note display

### Implemented

- Open Library work search, ISBN queries, paginated edition selection, explicit original-work fallback and individual edition detail lookup. No automatic work/edition/neighbor-volume match is made.
- Litres text-book search and selected-edition metadata via verified public-page structured data. Verified Ночной Дозор 119466, series Дозоры, volume 1, written year 1998, edition publication 2010. Audio search hits are excluded; audio formats/explicit audio titles cannot be applied as text editions.
- Separate Add book, Update metadata and Change cover actions. Preview shows current/proposed values; only missing values are selected by default. Existing-card updates target the exact path and create no duplicate notes. Selected catalog identities and deterministic filenames prevent accidental repeat adds.
- Field-level provenance, distinct work/edition IDs, original vs edition publication values, and year-precision written dates. The raw padded written date is retained in provenance, not presented as a known exact day. Unknown `xxxx` dates and unknown metadata remain absent.
- Catalog image preview/selection and content-hashed local JPEG/PNG/WebP persistence under Books/Covers. Four-image bounded memory cache reuses the approved preview bytes on apply. Covers are separate from catalog/device identity: Change cover preserves bibliographic identifiers and records cover-source/cover-url/cover-edition separately.
- Frontmatter conflict checks reject all selected changes before mutation when a selected value or provenance changed since preview. Cover metadata also has a conflict guard. Unknown/manual fields, links, status/rating/liked, device position and note body survive enrichment. No attachment deletion is performed; a download preceding a conflict can leave a harmless unreferenced cover.
- My notes renders the main book note body through Obsidian MarkdownRenderer. Annotations renders the separately linked annotation note. Both remain ordinary independent Markdown notes; named navigation actions remain available. No cloud annotation import is implied by this display.
- Provider errors are retryable and transport details are not surfaced. Requests stop waiting after 20 seconds; the requestUrl API does not expose cancellation, so this is a waiting timeout rather than a claim that a native in-flight request was aborted. Catalog JSON/HTML and cover endpoints are explicitly allowlisted; book/download/reader endpoints are not exposed.
- Catalog dialogs are closed on plugin unload and stale async replies cannot replace a newer dialog state. Personal/annotation render components unload on refresh/navigation.

### Checks actually performed for 0.2.0

- `npm test`: **39 offline tests passed** (15 library + 24 metadata). Real public fixture subsets cover English work/edition separation, Russian series/order, audio exclusion, invalid/missing dates, genre filtering, manual-value defaults, concurrent changes, provenance, source-field protection, repeated enrichment, cover-only identity preservation, approved-byte reuse, URL/payload guards, error sanitization and stalled-request timeout.
- `npm run typecheck`, `npm run build`, `npm run package`: passed. CSS parsed by esbuild without warnings. `git diff --check`: passed.
- `node scripts/verify-obsidian.mjs`: **18 checks passed**, including personal body and separate annotation rendering in real Obsidian, plus the previous status/rating/search/navigation/body-preservation checks. Test fixtures are reset at the fixed temporary target; any additional catalog acceptance card is kept separate.
- `node scripts/verify-catalog-live.mjs`: **14 live-provider checks passed** on 0.2.0. Real Open Library work/edition selection and cover preview, local image persistence, My notes rendering, real Litres series preview, manual field/cover defaults, no duplicate on update/re-add, exact body preservation, 390 px metadata preview without horizontal overflow, and no captured runtime errors. This is an explicit acceptance test; unit tests remain offline.
- `node scripts/verify-metadata-writes.mjs`: **2 real Obsidian checks passed** for cover-only book identity preservation and all-or-nothing rejection after concurrent manual edits.
- Offline renderer test: with CDP network offline, reloaded Folio and opened the saved catalog cover. Its image source was local app:// and `complete && naturalWidth > 0` was true. Network emulation was restored afterward. Narrow detail and modal checks also returned equal client/scroll widths (346 px detail panel and 310 px modal within a 390 px viewport). Desktop metrics were restored.
- Screenshots inspected and saved under `docs/verification/0.2.0`. Screenshots now use Page.captureScreenshot after animation frames to avoid the prior CLI screenshot helper capturing a later screen. All notes are invented test content; only bibliographic metadata and real covers come from public catalogs.
- A repeated live run encountered a delayed provider request. Added/tested the 20-second waiting timeout and reran the acceptance flow successfully. Earlier test-driver failures (stale dialog selectors, CLI quote/newline handling) were corrected; no failed run is counted as passed.
- Package: `dist/folio-0.2.0.zip` with main.js, styles.css, manifest.json, LICENSE and NOTICE. No runtime third-party dependency was added. Upstream baseline/attribution remain unchanged.

Detailed behavior/schema: `docs/METADATA.md`. Public fixture sources: `tests/fixtures/README.md`. Scripts and evidence contain no user vault/account data or credentials. No book PDF/EPUB bytes, reading samples or book backgrounds were requested.

### Current remaining work and next step

1. **Native reMarkable is next and remains unimplemented.** Inspect actual client/parser source and licensing, define a metadata/annotation-only transport, implement token storage/registration, folder tree/presence/UUID binding and position snapshots before highlights/ink. Never reuse Tagged Sync internals or add book-payload methods. Native protocol fixtures, forbidden-download instrumentation, credentials tests and actual cloud verification are still needed.
2. **Annotation synchronization remains unimplemented.** The UI only displays an existing linked Markdown source note. No remote highlights/typed notes/handwriting are imported yet. Preserve per-document UUID identity and render separate local SVG strokes when this stage is implemented; no OCR.
3. **Migration preview/backups/apply/rollback remain unimplemented.** Old body-based statuses/history have not been interpreted, removed or migrated. No live cutover authorization has been requested or exercised.
4. Metadata bulk enrichment/retry queues, configurable cover folder, more edition search refinements and automatic matching are not included. Source schemas may change, especially the Litres public website; failures are surfaced conservatively. The small Open Library genre vocabulary intentionally leaves unsupported subjects absent. Mobile verification is desktop emulation only.
5. Simultaneous live Reel+Folio coexistence still has independent identifiers/styles but has not been tested with both plugins running. The installed movie Reel, Bookshelf, cover search and legacy sync remain untouched and operational in the live vault.


## 0.3.0 update — direct Reel UI adaptation (2026-12-02)

### User correction and implementation

The owner confirmed that the intended approach is to take Reel's actual UI as the base, rename its identity and replace the movie domain. The first local slice had reused individual components but rebuilt the surrounding screen too generically. This milestone replaces that simplified shell before advancing native reMarkable work.

Additional original source retained verbatim from the same f3c873f26371080e2c50a6521ad37e522a016f49 baseline: src/view.ts, ui/filterSheet.ts, ui/searchModal.ts, ui/titlePage.ts, util/panewidth.ts, util/suggest.ts and tests/suggest.test.ts. SHA-256 records are updated in upstream/BASELINE.json; MIT notices remain intact.

- **Library shell:** actual Reel shell/side/main hierarchy with a 212 px desktop sidebar, functional book sections (Library, Reading, To read, Finished, Paused, Abandoned), counted genres/lists and pinned Add book. Unimplemented movie-oriented Discover/Diary/Up Next/Stats sections are not presented as fake features.
- **Toolbar:** source search row, library-derived Try suggestions using the retained ranking utility, Filters sheet, Covers/Dense/List segmented control, sort menu/direction, liked filter, removable active-filter chips and the flat library summary. Layout/sort/direction persist as view preferences. Search and filters survive detail/back navigation.
- **Filters:** source set semantics: OR within statuses/genres/lists, AND between groups. The sheet toggles multiple choices; clear returns the full library. No note schema change is needed for this UI state.
- **Detail:** source back bar and visible Open note, poster/title hero, Your entry panel, direct status pills, rating/liked, metadata/cover actions, book metadata rows and My notes/Annotations tabs. Personal Markdown and linked annotations remain separate notes. Escape returns locally to the library and restores scroll instead of bubbling to Obsidian's editor-focus shortcut.
- **Add/update/cover picker:** Reel suggestion-row and title-page header patterns, cover thumbnails, compact author/edition facts, keyboard arrow navigation, debounced search with stale-reply guards, and a preview header with the selected cover. The existing conservative per-field preview and local-cover persistence remain. Open Library work thumbnails are explicitly search-only representative images; they never become an edition cover on apply. No movie API dependency was reintroduced.
- **Responsive/theme behavior:** copied pane-width stamping logic with the actual source breakpoints. Desktop sidebar gives way to narrow navigation; local search remains visible, and controls inherit host theme colors. DOM menus use Obsidian's supported Menu API for consistent themed rendering. Mobile checks are desktop emulation, not physical-device validation.

### Reported toolbar defect

The user spotted that the layout buttons sat above Filters/sort/Liked. The source segment component also served forms and retained a 16 px bottom margin. Its toolbar adaptation now explicitly resets that margin and establishes one common control row: 30 px desktop controls, 44 px narrow-pane targets. Measured vertical centers match. UI checks cover the baseline row, changed layout, active filters and the narrow row so this specific regression is not accepted again.

### Verification actually performed

- `npm test`: **66 checks passed**: 16 library/domain cases, 25 metadata cases and 25 retained upstream suggestion assertions. The added domain case verifies multi-select OR/AND behavior; the thumbnail case verifies work imagery cannot silently become an edition cover.
- `npm run typecheck`, `npm run build`, `npm run package`: passed. `git diff --check`: passed. Baseline reference hashes verified.
- `node scripts/verify-obsidian.mjs`: **18 real Obsidian checks passed** after the shell/controls replacement, including actual frontmatter/body preservation, status/rating persistence and note/annotation navigation. Selectors now operate the real sheet/status pills instead of the removed generic dropdown toolbar.
- `node scripts/verify-catalog-live.mjs`: **14 real-provider checks passed** during this milestone: English work/edition selection and real cover, Russian series preview, existing-card preservation/no duplicates, local notes and narrow preview. Ordinary unit tests remain offline; live provider tests are explicit.
- `node scripts/verify-reel-ui.mjs`: **25 real Obsidian UI checks passed** on the final visual pass: sidebar/sections, local covers, toolbar geometry in four states, filtering, Dense/List, remembered sort/layout, hero, direct status controls, content tabs, Escape/scroll restoration, narrow search availability/functionality, horizontal-overflow checks, host light/dark switching and no captured runtime errors.
- Inspected actual screenshots for gallery, list, dense grid, filter sheet, detail, Add book, narrow gallery/detail and light detail. A hidden narrow search field inherited from Reel's alternate mobile search mode was found and fixed by using the source header's open state. No source DOM observer/private-method interception is used; our layout uses flex sizing and ResizeObserver.
- Visual fixture area: `/tmp/Folio-Test-Vault/Visual`, separate from the six ordinary behavioral fixtures. Eleven public catalog books have locally downloaded verified edition-cover images. Personal text, ratings, statuses and QA category labels are explicitly invented/manual fixtures, not the owner's library/history or claims returned by the provider. The public metadata/asset reference subset is tests/fixtures/visual-books.json. No live vault content, film notes, credentials, EPUB/PDF payloads or book backgrounds were copied/downloaded.
- Evidence: docs/verification/0.3.0. Comparisons used the user's reference composition and actual upstream code; this is not a claim of pixel identity under every theme. The user's private reference screenshot was not copied into the repository.
- Package: `dist/folio-0.3.0.zip`, with the retained LICENSE/NOTICE. Only the isolated test plugin was loaded. No live installation/migration/old-plugin disabling occurred.

### Current next step and remaining scope

The Reel-derived UI is now concrete and reviewable. Further UI corrections should preserve the upstream composition instead of adding isolated form styles. Native reMarkable authentication/catalog/progress/highlight/ink synchronization and migration preview/backups/rollback remain unimplemented. Those are the next product stages; displaying an existing annotation Markdown note is not cloud annotation import. Physical mobile devices, simultaneous Reel+Folio coexistence, source-specific rare editions and arbitrary third-party themes still need broader acceptance coverage before live cutover.

## 0.4.0 — native catalog/position preview (2026-12-02)

- Previous approved slice committed as `1c53fdf` (Folio 0.3.0). Working directory remains the repository, outside the live vault.
- Inspected rmapi-js 14.4.3 at `7967ecb5177d4bacba0527bed0b384aedb889308`; MIT copyright Erik Brinkman retained in NOTICE. Pinned raw.ts matches inspected archive. Evaluated SDK, chose a narrow independently bundled read-only transport rather than exposing writable/full-book methods. Exact sources, storage choices, schema and limitations: docs/REMARKABLE.md.
- Implemented official device-code exchange, saved-token connection through host SecretStorage, in-memory user sessions, fixed endpoint/filename/hash boundaries, bounded indexes/metadata and sanitized errors. No account token read/copied; no actual owner catalog or book payload requested.
- Added Folio connection settings, source folder loading/selection, inherited tag OR filter, manual refresh command, recursive catalog selection, source UUID matching, ordinary Markdown card creation and conservative source-only frontmatter updates. 100% never changes manual status; invalid positions retain the prior snapshot explicitly marked stale. Duplicate local UUIDs are skipped. Source disappearance never deletes notes.
- Native Cloud schemas were inspected in actual client source; new provider tests are synthetic, not claimed as captures from an authenticated account. Authentication/actual catalog interoperability remains unverified pending a connection in the isolated test vault.
- Checks: `npm test` **84 passed** (16 library, 25 metadata, 25 retained upstream UI, 18 new native-source checks). Native tests instrument the transport with forbidden PDF/EPUB/archive/thumbnail references, schema 3/4, modern/deleted/legacy positions, tag inheritance/trash/cycles, credential redaction/session expiry, oversized metadata, partial failure, UUID duplicates, unchanged writes, manual-state/body preservation, stale positions and cancellation.
- Real isolated Obsidian: `node scripts/verify-obsidian.mjs --remarkable` passed the existing **18 integration checks** plus **6 native-source checks** (actual Markdown creation, personal edits, processFrontMatter preservation, unchanged mtime, settings DOM and presence of supported SecretStorage without reading secrets). First harness attempt could not resolve Obsidian from CLI eval; corrected its normalizePath-only test shim. A repeated old-library check required restoring its known synthetic fixtures; final run passed. No live vault mutation or plugin disable/install occurred.
- Settings DOM is checked, but native Settings opens in a separate window; the attempted main-window screenshot was the gallery and is not accepted as settings visual evidence. Existing gallery/detail visual evidence remains the approved 0.3.0 milestone.
- Remaining: authenticated isolated Cloud validation; source absence reconciliation, incremental metadata cache, scheduler/per-document errors, highlights/typed notes/ink SVG; migration preview/backups/rollback and eventual separately authorized cutover. Current source sync does not claim annotations or full acceptance.

## 0.5.0 — annotations and visible device progress (2026-12-02)

- At the owner's request, committed the preceding 0.4.0 slice as `6c32eab` before implementing annotations. Continued in the repository and isolated test vault only.
- Extended the narrow native transport with document/page-scoped annotation sidecars only: `.rm`, `.highlights/<page UUID>.json` and `<page UUID>-metadata.json`. No generic file download or book/image/archive/OCR path. Sidecar byte hashes, declared/actual per-file/document limits, active page UUIDs and document identity are checked. Page-order/parser/sidecar signatures skip unchanged downloads and parsing.
- Retained MIT rmapi-js parser source/tests at `7967ecb5177d4bacba0527bed0b384aedb889308` under upstream/rmapi-js, with hashes and license; runtime copies add count/bounds limits and portable hex conversion. This adds no SDK runtime dependency. Original SDK scene convenience methods are not relied on for deletion/visibility rendering: strict Folio resolution handles known hidden/tombstoned state and refuses ambiguous/unsupported state. Reference's tool 23 misclassification and unresolved-eraser skipping were not copied.
- Implemented textual highlight fragments, modern glyph highlights, CRDT typed runs and visible ink SVGs. One source Markdown note per device UUID links from the ordinary book card; Annotations renders it and Open annotations navigates to it. Personal book bodies/status/rating/catalog/user fields remain untouched. Source references are collapsed. SVG contains numeric vector shapes, no book background, OCR, scripts or external assets; a neutral CSS canvas makes dark ink readable.
- Added the actual retained Reel cover/detail progress rules, source-position percentage caption, accessibility labels and page/count in detail. Source progress remains separate from manual status; Finished/Paused/Abandoned are not inferred or reset.
- Initial uncommitted prototype put signature/checksum/asset JSON inside a managed body comment. The owner rejected that presentation. Removed it: source state now uses separate `folio-annotation-version`, `folio-annotation-signature`, `folio-annotation-body-hash`, `folio-annotation-assets` properties. No state JSON is stored in one property or in the body. Only the two block-boundary comments remain. Source body+state commit atomically through vault.process with supported Obsidian YAML helpers; unknown property values and outside text are preserved. Book frontmatter still uses processFrontMatter.
- Local block/SVG changes, duplicate identities and legacy source notes are conflicts, never automatic adoption. Content-addressed SVGs are immutable and not cleaned up. Empty imports do not manufacture empty source notes; erased remote marks update only the managed block of an existing note. Missing/invalid page order cannot wipe previous annotations. Annotation errors are isolated per book and listed by card path in settings with fixed reasons.
- Offline: **140 checks passed** (`npm test`: 16 library, 25 metadata, 25 retained Reel assertions, 18 source sync, 28 annotation cases and 28 retained upstream parser cases). Covers transparent SVG, actual v3/v5/v6 binary schemas, hidden/tombstoned/empty/erased state, strict cycles/unsupported state, literal quoting, hash/size/download boundaries, repeat sync, stale/missing pages, user edits, concurrent writes, duplicates, cancellation, separate state properties and preservation of user data. Full `npm run typecheck`, build/package and diff whitespace check passed.
- Real Obsidian: existing **18 library checks**, **6 native catalog/position checks** and **12 annotation/progress checks** passed in the fixed `/tmp/Folio-Test-Vault`. The annotation checks use the actual native importer, real Markdown/frontmatter operations, rendered quotes/text/local SVG, Open annotations, independent 100%/Finished, unchanged source-note mtime, manually edited block conflict, separate properties, unknown source-property preservation and 390px overflow. No real account credentials or live notes were used.
- Test harness corrections: bounded background rAF waits (a hung test was stopped); null-safe asynchronous metadata-cache polls; updated old settings-preview assertions. The obsolete unreleased JSON-comment fixture was trashed only under the fixed synthetic QA UUID/path in the isolated vault, not migrated in product code. Failed/intermediate runs are not counted as passes.
- Visually inspected the actual detail/Annotations view and visible SVG canvas at desktop and 390px; first narrow capture was above the annotation content, corrected scroll and recaptured the actual content. Evidence: docs/verification/0.5.0. Narrow checks remain desktop emulation, not physical mobile acceptance.
- Package: dist/folio-0.5.0.zip, retaining Reel and rmapi-js MIT attribution. No live plugin install/disable/migration.
- Remaining: authenticated isolated Cloud validation is still outstanding. Some scene erasure/duplicate/visibility/unknown-block cases intentionally fail rather than fabricate output. No scheduler, persistent catalog cache, source absence reconciliation or migration preview/backups/rollback yet. Next: actual token/catalog/position/annotation-sidecar validation in the isolated preview, then address observed format cases and migration tooling; no live cutover is authorized.

## Folio icon correction (2026-12-02)

Replaced the generic Obsidian `library-big` identity mark with an original open-book SVG (two curved pages and a central spine, replacing the initial folded-page draft after user feedback), registered as `folio-book`. Ribbon, view/tab and library navigation identity use the same namespaced mark; section/action icons retain their functional meanings. No Bookshelf code or installed plugin files were involved. Type check/build passed; reloaded and inspected the icon in the isolated test vault. Native Cloud validation remains the next functional step.
