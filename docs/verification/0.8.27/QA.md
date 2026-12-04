# Folio 0.8.27 reliability audit

Date: 2026-12-04. Focus: data preservation, sync idempotence and surprising behavior. All write tests used synthetic data in the isolated Folio-Test-Vault; no real Cloud token or full EPUB/PDF payload was used.

## Confirmed defect and correction

SourceRepository indexed UUIDs only through Obsidian's asynchronously published metadata cache. With publication delayed, a second refresh treated the already-created note as absent and created another card. A new coordinator regression failed on 0.8.26 with two cards instead of one.

The source index and no-change comparison now read authoritative note frontmatter through Obsidian's YAML APIs. The index is completed before any source write. A read/parse failure aborts the source apply safely rather than risking a duplicate. Normal mutations still use processFrontMatter and keep unknown/user properties and body text. Added regressions for delayed publication, duplicate identities hidden from cache, unreadable local notes and recovery. The same delayed-cache case also passes through actual Obsidian vault APIs with a test-only companion plugin.

## Passed checks

| Area | Evidence |
| --- | --- |
| Offline regression suites | All 16 npm test suites passed, including 10 coordinator tests and retained parser/transport/download/redaction/conflict checks. |
| Production artifact | npm run package: type checker, production bundle and folio-0.8.27.zip passed; git diff --check passed. |
| Actual source storage | 11 native checks: create, personal body/status/rating preservation, unchanged mtime, move outside folder/tags, removal, partial catalog, return, immediate repeat with unpublished cache, settings and supported SecretStorage availability (no secrets read). |
| Annotation storage/rendering | 12 native checks: synthetic highlight/typed text/handwriting SVG, manual-property/body preservation, unchanged mtime, local managed-block conflict, Finished hides progress, annotation tab, exact source-page reference and Open annotations navigation. A 390px annotation view fit check also passed. |
| Gallery/details/reader controls | Synthetic native checks: separate personal/provider scores, presence states, real On reader/Not on reader buttons, Clear filters, last-known presence, Reading/Paused progress and Finished hiding progress. Screenshot inspected: /tmp/folio-book-signals-gallery.png. |
| Series browser | 18 native assertions: saved series identity, owned exclusion, hydration route, delayed-cache rows, all-linked state, attaching an owned book, no duplicate-add action, empty state, provider/query controls and listener cleanup. |
| Series editor | 13 native assertions: explicit Open note/menu actions, editor opening, empty state, invalid/optional volume handling, suggestions, row removal, successful in-memory save and dialog lifecycle. |
| Metadata writes | 2 native checks: a cover-only update preserves catalog/source identity, personal metadata and note body; a concurrent title edit aborts the entire metadata transaction. The cover request was a public catalog image for a synthetic fixture. |
| Main vault inspection | Aggregate-only read: 163 linked cards, zero duplicate source UUID groups. No titles, note bodies or UUID values exported. |

## Test infrastructure corrections

The registered macOS path is /private/tmp/Folio-Test-Vault, equivalent to /tmp/Folio-Test-Vault. Guards now accept only these exact fixed paths. Other changes update old expectations (Finished/progress, hero fact selectors, rating pills), await a fully opened view, and use a test-only companion plugin for Obsidian module loading instead of a fake YAML parser. Directly switching a test view's private selected state requires render, not a partial refresh; harnesses restore state accordingly. These failures were test-infrastructure issues, not additional confirmed product defects.

## Limits

No full physical-device/network-outage end-to-end test or physical mobile acceptance is claimed. Transport faults and delayed publication were simulated; actual file/YAML/rendering behavior was exercised in Obsidian. No automatic repair of previously bound catalog identities was attempted. No GitHub release/commit/push is part of this audit. The existing 0.8.26 release remains unchanged.
