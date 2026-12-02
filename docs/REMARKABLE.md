# Native reMarkable source preview — 0.4.0

## Implemented boundary

Folio has its own narrow read-only Cloud client. It does not load Tagged Sync,
read other plugin settings, use cookies or automate browser authentication.
The only Cloud endpoints in the executable client are the official device/user
token exchanges, `/sync/v4/root` and `/sync/v3/files/<hash>` for validated index,
`.metadata` and `.content` references. There is no public arbitrary-file/hash
retrieval method. PDF/EPUB/ZIP/thumbnail and all annotation payloads are ignored
in this catalog/position preview. Covers continue to come from book catalogs.

Protocol reference inspected: [rmapi-js](https://github.com/erikbrinkman/rmapi-js/tree/7967ecb5177d4bacba0527bed0b384aedb889308),
version 14.4.3, commit `7967ecb5177d4bacba0527bed0b384aedb889308`.
`src/index.ts` supplies endpoint/auth semantics; `src/raw.ts` supplies schema
3/4 index formats and metadata types. MIT, copyright 2024 Erik Brinkman;
notice retained in NOTICE. The pinned raw.ts was byte-compared against the
inspected archive. The full SDK was evaluated but is not bundled: its writable
and book-file APIs and runtime/polyfill dependencies are unnecessary here.
This protocol is reverse engineered, not a promise of a stable official API.

Tests use synthetic payloads shaped from those actual schemas. No owner account
payloads or credentials have been fetched, exported or committed. Live Cloud
compatibility remains unverified until the owner connects the isolated preview.

## Connection in the isolated test vault

Open Settings → Folio → reMarkable Cloud. Paste a device token or follow the
link to the [official one-time registration page](https://my.remarkable.com/device/browser/connect)
and enter its eight-character code. Later refreshes exchange the saved device
token for an in-memory session; no recurring browser login is used.

The device token is stored only through Obsidian's supported SecretStorage,
under `folio-remarkable-device-token`; settings contain just folder UUID and
tag names. Folio does not copy or inspect other stored secrets. If the API is
unavailable, connection fails with an update instruction rather than falling
back to a plaintext settings file. The host controls encryption/storage and
platform behavior; Folio makes no independent encryption or cross-device sync
claim. See [Obsidian's guide](https://github.com/obsidianmd/obsidian-developer-docs/blob/main/en/Plugins/Guides/Store%20secrets.md).
Connect separately on each device. No token is requested in chat or frontmatter.

Load folders, select the source folder, optionally enter exact comma-separated
tags, then Refresh now. The command **Refresh reMarkable catalog and positions**
also runs a manual refresh. The source folder is never hardcoded. Nested folder
membership and inherited tags use OR filtering; deleted entries, trash chains,
cycles, missing parents, notebooks and unrelated folders are excluded.

## Local state and ownership

A document UUID is the matching key. New notes use a deterministic UUID filename
inside the configured library; same-title documents remain separate cards.
Multiple local notes with one UUID are conflicts and are skipped. No title-based
merge or canonical work match is attempted. Existing note bodies, status,
rating, covers, catalog identities, history and unknown properties are untouched.
Only source-owned properties are updated via processFrontMatter. Identical
snapshots skip writes entirely. Source disappearance never deletes/detaches a
card. `remarkable-present: true` means last confirmed discovery, not an
assertion that a later incomplete/missing source is still present; absence
reconciliation is not implemented in this preview.

Existing source properties are retained: remarkable-uuid/name/folder/tags/format,
page/page-count/progress/last-opened. Additional source fields:

- `remarkable-source-hash`: last applied document index hash.
- `remarkable-page-id`: the exact current page ID when known.
- `remarkable-position-stale`: current metadata has no trustworthy position;
  previous snapshot remains visible as **Last known position**.
- `remarkable-present`: last confirmed discovery, as described above.

Modern cPages array order follows the inspected SDK/reference. Deleted entries
are excluded; idx is an opaque ordering key and is not guessed or numerically
sorted. A known modern lastOpened UUID must resolve to an active page; a missing
or deleted UUID does not fall back to an index into another page order. Legacy
lastOpenedPage is zero based and must be in bounds. No page count or position is
invented from bibliographic catalog-pages or an empty page list. Epoch-millisecond
lastOpened strings are retained only when valid. Position 100% never sets
Finished; first-page position never sets Reading; no reading session is created.

## Limits and next work

Requests wait at most 20 seconds; Obsidian requestUrl cannot abort a response
already in flight. Metadata/index text is limited to 8 MiB and indexes to 20,000
entries; advertised oversized metadata is rejected before retrieval. Transport
exceptions and provider error bodies are replaced with fixed messages. A rejected
session stops the catalog operation. Individual malformed items are counted as
partial failures; a missing selected root aborts before note writes. Unloading
the plugin stops further requests/writes after the current API operation.

This is manual catalog/position synchronization, not the full native milestone:
no scheduler, persistent metadata cache, per-document error/retry UI, annotation
fetch/parser/SVG rendering, source absence reconciliation, explicit matching of
multiple device copies to one work, or migration preview/backups/rollback yet.
The catalog is reread on refresh; unchanged local properties are not rewritten.
Physical mobile behavior and actual account authentication still need validation.
The connection settings have structural DOM checks; a settings screenshot in
the separate native Settings window has not been captured/visually approved.

Next: connect only the isolated preview and validate sanitized schema observations
without exporting the catalog; then implement separate highlight and .rm transport
allowlists, incremental signatures and locally rendered ink without backgrounds,
OCR or book downloads. Live cutover remains a separately reviewed operation.
