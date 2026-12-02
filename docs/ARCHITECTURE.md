# Architecture direction

## Source adaptation

Upstream: https://github.com/virus7976/2026-08-16_obsidian_plugin-movie-tracker_v1
License: https://github.com/virus7976/2026-08-16_obsidian_plugin-movie-tracker_v1/blob/main/LICENSE

Verified on 2026-12-01: the repository declares MIT. Reverify the downloaded revision and retain its notices. The installed reference is Reel 0.9.69; do not assume current main is identical. Record the selected commit/tag in the new repository.

The upstream tree has separable library/model/frontmatter, render/grid, UI/detail/titlePage/stars, provider/TMDB, poster and settings modules. Reuse actual UI/source patterns; replace movie domain logic rather than adapting rendered DOM. First inspect module coupling and the current tests/build stack. Do not promise a trivial rename or estimate before this review.

## Boundaries

Suggested modules (adapt to the upstream structure, avoid needless framework extraction):

- Book model/index: vault notes, filters, status, rating, work/edition identity.
- Vault repository/migration: frontmatter reads/writes and previews, unknown-property preservation, attachments and backlinks.
- Metadata provider interface: search, candidate details, cover download and field provenance; Litres/Open Library adapters.
- reMarkable read-only adapter: token lifecycle, document tree, metadata, page order, highlight/scene data and incremental signatures. No EPUB/PDF download capability should be exposed to consumers.
- Sync coordinator: source identity, periodic/manual refresh, per-document errors and user/source conflicts.
- Reel-derived UI: gallery, details, status/rating, metadata selection and clear `Open note` / `Open annotations` navigation.

## Data ownership

Frontmatter is authoritative for catalog/user state. Source state is separate: a device position and timestamp are not a user's reading completion event. Catalog page counts and reMarkable internal page counts must remain separate. Prefer existing `author`, `genre`, `published`, `cover`, `rating`, `lists`, `series`, `position-in-series` fields unless a concrete source requirement justifies migration. Store `status` and an explicit progress snapshot in properties; design/record their exact schema after inspecting current notes and upstream types.

Avoid two competing writable copies of the same fact. Derived UI values should be computed. Unknown metadata is absent, not zero. Preserve raw timestamps/precision while displaying an honest rounded position. Make date handling timezone-safe and preserve known historical dates.

Source UUID, catalog work ID, edition ID and local note identity serve different roles. Keep matching explicit; the same title is not identity, and reuploading a document creates a new source UUID. Support or explicitly surface duplicate device copies without creating invisible duplicate books.

## Migration

Use an explicit preview-first migration, not an onload rewrite. Current content includes genuine manual Finished events and machine-generated progress snapshots mixed in `Reading Journey`. Extract only known structures, preserve manual chronology, and never promote a snapshot to a historic session. Back up before migration; preserve all unrelated note text/properties and link targets. Legacy managed blocks can remain inert until their verified removal is approved.

No live migration/installation in the initial development session. Use synthetic fixtures and a test vault. Native movie Reel remains installed and independent. Old book plugins are disabled only at a separately authorized cutover, after verifying no two integrations can write the same source state.

## Existing cloud reference

`reference/remarkable-catalog.js` shows the current source folder traversal, modern/legacy progress extraction, annotation parsing/rendering and annotation signatures. It temporarily borrows Tagged Sync's internal SDK; that mechanism is a migration reference, NOT the desired final architecture. Its DOM observer, Bookshelf method interception and prose-based progress bridge must be discarded.

Review its behavior critically: timestamp fallback, CRDT text/stroke parsing, erased/deleted pages, hidden layers, payload limits and concurrent local changes need fixtures and verification. The reference is not a proof of broad device-format compatibility. Verify licensing for any third-party parser/client that would be reused.

## Credentials and packaging

Plugin settings must not be committed with credentials. Use available supported credential storage or an explicit secure token persistence design appropriate to Obsidian desktop/mobile; do not claim a plaintext token is encrypted. No tokens in note frontmatter, diagnostics, previews or fixtures. Do not import the movie plugin's settings blob.

Keep book plugin ID, commands, view IDs and all CSS selectors distinct from Reel. Prefer no Node-specific runtime API in the UI/metadata core; desktop-only sync limitations, if unavoidable, must be explicit rather than silently breaking mobile.
