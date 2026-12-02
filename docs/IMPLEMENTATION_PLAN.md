# Implementation order

## 1. Establish the source baseline

Read the starter, inspect actual Reel source/build/tests/license, select and record an upstream revision close to installed 0.9.69. Inspect its note schema, UI entry points and provider coupling. Initialize a new repository with a distinct plugin identity and retained attribution. Do not initialize a nested clone that discards the starter or overwrite project instructions blindly.

Create a short source map and adaptation plan in `docs/PROGRESS.md`. Continue into implementation; do not stop at the plan unless a required input genuinely blocks work.

## 2. Deliver a local book-library slice

Adapt the existing library, gallery and detail UI to books using synthetic Markdown fixtures in a test vault. Implement direct statuses, stars/liked, filtering/sorting and explicit Open note. Use frontmatter, keep note bodies free of required progress prose. Remove film/TV integrations from the executable book path. Build and visually verify this slice before adding more features.

## 3. Add metadata workflows

Implement provider interfaces and search/add/enrich/cover-selection flows for new and existing cards. Use real payload inspection and stored synthetic fixtures, provenance and preview-first changes. Handle Russian titles/series, original vs edition, manual values and partial failures. Do not reproduce the current ad-hoc bulk scraper as an unreviewed permanent matching engine.

## 4. Integrate native reMarkable

Evaluate a properly licensed maintained client/parser or a narrow implementation. Use the supplied reference for behavior, not as a final SDK architecture. Add token connection, recursive catalog/presence, modern/legacy position snapshots, annotation import and incremental sync. The transport boundary must exclude book payload downloads. Verify manual status precedence and error handling.

## 5. Prove migration and package

Implement preview/dry-run migration from the known 163-card schema, preserve body/user metadata and manual historical events, support rollback and source identity conflicts. Test against representative synthetic fixtures; use read-only live inspection only when necessary. Produce installation artifacts and an explicit cutover report. Live install/disable/migration remains a separate authorized step.

## Later

Adapt meaningful diary/statistics/re-reading features after the basic product is sound. Discovery/recommendations are a separate capability because book providers do not offer TMDB parity. Do not let those features delay the first usable book library.
