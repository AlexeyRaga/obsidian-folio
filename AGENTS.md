# Agent instructions

## Product and authority

Build Jacket: an independent book adaptation of Obsidian Reel with the same recognizable UI/UX, plus book metadata lookup and native reMarkable Cloud synchronization. Read `docs/PRODUCT.md`, `docs/ARCHITECTURE.md`, `docs/CURRENT_STATE.md`, `docs/ACCEPTANCE.md`, and `docs/IMPLEMENTATION_PLAN.md` before implementation. The user's later instructions take precedence. Use Russian for conversation and English for all product UI, including labels, errors, tooltips and settings.

## Development boundaries

- Work in this repository, outside the live vault. First verify the current directory is not the live vault or an installed plugin directory.
- Obtain actual Reel source. Verify a baseline corresponding to installed Reel 0.9.69 where possible; inspect tags/history rather than inventing a commit. Record the actual baseline and preserve its MIT license and copyright notices.
- Make a real source adaptation. Never modify the installed Reel or Bookshelf files; never use DOM observers, monkey patches or intercepted private methods to customize another plugin.
- Keep a distinct plugin identity and CSS namespace so both movie Reel and Jacket can coexist. No movie/series folder access or TMDB credentials are needed for book operations.
- Prefer the upstream build stack and small cohesive changes. Avoid rebuilding an unrelated UI or carrying dormant film/TV integrations into the product.
- No subagents unless explicitly requested by the user or applicable higher-priority instructions.

## Data and account boundaries

- Native reMarkable EPUB/PDF documents are source catalog entries. NEVER request/download full EPUB/PDF payloads, render full books, or import book files into any vault, even temporarily. Allowed payloads are catalog JSON, document/page metadata, separate `.rm` annotation files and highlight data. Covers come from book catalogs.
- Connect with reMarkable Cloud tokens. No recurring web login, browser-cookie extraction or browser automation. An initial official device-registration step may be required; explain it and persist the resulting credential securely.
- No automatic OCR, paid service, subscription or external upload of handwriting. Keep annotations local unless explicitly authorized otherwise.
- Never print or commit tokens, provider keys, existing plugin settings blobs, user notes or full catalog exports. Reference code is supplied without `data.json`. Do not copy Reel's credentials or migrate unrelated settings.
- A remote document UUID identifies a device document. Catalog work IDs and edition IDs are different identities. Do not merge by title. Handle multiple device copies of a work explicitly and make ambiguous matches selectable.
- Owner-approved later status policy: classify a new/unset/default card only on its first valid progress snapshot: 0% To read, 0<position<100% Reading, 100% Finished. Preserve explicit existing/manual/unknown states on initial classification. Subsequently only a 0-to-positive position transition may promote To read to Reading (even 0-to-100 means Reading); never auto-finish later or overwrite Finished/Paused/Abandoned. Persist initialization/provenance in properties. Never invent dates or reading sessions from snapshots.
- Preserve user note bodies, links, ratings, lists, covers and manually edited metadata. Use Obsidian frontmatter APIs; keep unknown properties. Deleting/moving a source book must not delete its note.

## Migration and verification

- Develop against synthetic fixtures and a separate test vault. Read-only inspection of the known live plugin code/schema is appropriate; do not copy private notes into this repository.
- Implement migration preview/dry run and backups before any live migration. Do not install/enable a new live plugin, disable the old setup, or rewrite live notes without explicit authorization of that concrete migration. Do not ask for permission for normal repository implementation and tests.
- Preserve manual Started/Finished/Abandoned events and their known dates; distinguish them from imported snapshots. Do not remove managed legacy blocks until their data is verified in the new properties and a reviewed migration is applied.
- Inspect real source schemas and actual provider payloads before coding adapters. Date, edition, author, volume and format matching matter. Do not invent missing metadata.
- Run meaningful tests for migration, identity, sync idempotence, conflict handling, credentials redaction and forbidden file downloads. Use provider fixtures rather than live-network unit tests.
- Run the type checker, build and appropriate upstream tests; visually verify gallery, detail, search, status and note navigation in an isolated vault. Report what was actually tested and remaining limitations.
- Maintain `docs/PROGRESS.md` with completed work, exact upstream baseline, checks, decisions and next step so another session can resume. Do not claim completion from compilation alone.
