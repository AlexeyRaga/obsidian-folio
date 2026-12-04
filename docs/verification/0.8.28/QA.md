# Inline My notes acceptance — 0.8.28

Checked 2026-12-04. Synthetic fixture only; native write checks ran in /private/tmp/Folio-Test-Vault, never in the primary library.

## Behavior

My notes opens as rendered Markdown. Edit starts an inline Markdown textarea. Text autosaves after a 500ms pause and flushes on blur/navigation. Done returns to preview after pending changes are saved; there is no Save button. Normal rating, status, liked, series, cover and sync/metadata updates remain independent.

Each body write uses vault.process against the latest content and preserves the complete latest frontmatter prefix byte-for-byte. It compares the current body to the session baseline to detect external text edits. Catalog enrichment/identity additions are allowed; reassigning an existing device UUID, deleting or replacing the file rejects the old draft. A rename of the same TFile remains supported.

Drafts are shared within the current plugin session and survive view redraw, navigation and view close/reopen. Drafts that cannot be saved remain in the inline editor with an error and Retry; Open note is available for merging. Unsaved/conflicting drafts are held in memory, not persisted across application/plugin restart. No overwrite/force-save action bypasses conflict checks.

## Verification

- All 17 offline suites passed; the new 8-case note suite covers latest-property preservation, changes made inside the atomic transaction, concurrent body conflict, typing during an in-flight save, automatic debounce/idempotence, write-error retry, identity/replacement/deletion rejection and rename handling.
- Production typecheck/build/package and git diff --check passed. Initial build exposed a test TFile constructor signature mismatch; corrected fixture construction and reran the focused suite/typecheck/build successfully.
- Six native UI acceptance groups passed through actual Obsidian APIs: no Save button; body saved with concurrent rating/status/like/series/cover/catalog-ID/progress changes; focus/caret/draft survive metadata repaint; normal Folio property actions preserve text; Done returns to Markdown; external body remains untouched while local draft remains visible on conflict.
- Native screenshot inspected: /tmp/folio-inline-notes-conflict.png (synthetic data). No physical mobile acceptance claimed.
- Installed 0.8.28 after exact-vault/idle checks; five artifact SHA-256 comparisons passed, settings/queue/view preserved and book count unchanged. Deployment did not write book notes. No commit/push/release in this task.
