# Native reMarkable source preview — 0.5.4

## Implemented boundary

Jacket has its own narrow read-only Cloud client. It does not load Tagged Sync,
read other plugin settings, use cookies or automate browser authentication.
The only Cloud endpoints in the executable client are the official device/user
token exchanges, `/sync/v4/root` and `/sync/v3/files/<hash>` for validated index,
`.metadata` and `.content` references, plus strictly scoped separate `.rm`,
`.highlights/<page>.json` and `<page>-metadata.json` annotation sidecars. There
is no public arbitrary-file/hash retrieval method. PDF/EPUB/ZIP/thumbnail
payloads are ignored. Covers continue to come from book catalogs.

Protocol reference inspected: [rmapi-js](https://github.com/erikbrinkman/rmapi-js/tree/7967ecb5177d4bacba0527bed0b384aedb889308),
version 14.4.3, commit `7967ecb5177d4bacba0527bed0b384aedb889308`.
`src/index.ts` supplies endpoint/auth semantics; `src/raw.ts` supplies schema
3/4 index formats and metadata types. MIT, copyright 2024 Erik Brinkman;
notice retained in NOTICE. The pinned raw.ts was byte-compared against the
inspected archive. The full SDK was evaluated but is not bundled: its writable
and book-file APIs and runtime/polyfill dependencies are unnecessary here.
Parser-only rm5/rm6/codes source and original tests are retained under
upstream/rmapi-js; bounded ES2018-compatible adaptations live in
src/remarkable/parser. No third-party runtime dependency was added.
This protocol is reverse engineered, not a promise of a stable official API.

Tests use synthetic payloads shaped from those actual schemas. No owner account
payloads or credentials have been fetched, exported or committed. Authenticated folder discovery was verified during the 0.5.1 correction: 256
metadata entries scanned, 47 available folders, with no book payload requests.
After the 0.5.3 fixes, real source sync completed with 163 unique book cards,
163 positions, three linked annotation notes, 160 empty annotation snapshots,
zero failures and zero conflicts. This validates the observed library, not all
possible firmware/scene formats.

## Connection in the isolated test vault

Open Settings → Jacket → reMarkable Cloud. Get an eight-character code from the
[official one-time registration page](https://my.remarkable.com/device/browser/connect).
Enter it under **Registration code** and choose **Connect**. Jacket stores the
resulting device token automatically and uses it for later refreshes.

The device token is stored only through Obsidian's supported SecretStorage,
under `jacket-remarkable-device-token`; settings contain just folder UUID and
tag names. Jacket does not copy or inspect other stored secrets. If the API is
unavailable, connection fails with an update instruction rather than falling
back to a plaintext settings file. The host controls encryption/storage and
platform behavior; Jacket makes no independent encryption or cross-device sync
claim. See [Obsidian's guide](https://github.com/obsidianmd/obsidian-developer-docs/blob/main/en/Plugins/Guides/Store%20secrets.md).
Connect separately on each device. No token is requested in chat or frontmatter.

Load folders, select the source folder by name/path in the Source folder dropdown
(UUIDs are internal values, not user-facing labels), optionally enter exact comma-separated
tags, then Refresh now. The command **Refresh reMarkable catalog and positions**
also runs a manual refresh. The source folder is never hardcoded. Nested folder
membership and inherited tags use OR filtering; deleted entries, trash chains,
cycles, missing parents, notebooks and unrelated folders are excluded.

## Local state and ownership

The document UUID controls source updates. A new document with an unlinked
library book of the same normalized title waits under **Settings → Jacket →
reMarkable Cloud → Review reader matches**. After a manual or scheduled
refresh, affected cards have a thin accent frame and a link icon in the upper
left of the cover. **Review reader match** in book details opens the choices
for that book. When there is one candidate, **Link reader** confirms it
directly. For several editions, select the library card before confirming.
**Add separate card** keeps an independent copy of the reader document.

The book's **More actions → Unlink reader** removes its reader UUID and
snapshot properties while preserving the book's reading status and notes.
Jacket pauses sync for that document UUID to prevent the next refresh from
recreating the link or a duplicate. **Settings → Jacket → reMarkable Cloud →
Unlinked reader documents → Allow sync** makes it eligible on the next refresh.
Previously imported annotation files remain in the vault.

The same panel shows existing reader cards that have a same-title unlinked
candidate. It previews both note paths. **Link reader** attaches position,
presence and any imported annotation link to the selected library book. The
original reader note keeps its path, body and properties and links to the
library book. Its type changes to `jacket-linked-source` so its card leaves the
gallery. Use **Keep separate** for different books or independent copies. If the
second write fails, refresh and complete the same link from the panel. Annotation
imports for newly linked books run on the next refresh.

Unexpected UUID conflicts are skipped. Source updates preserve personal and
catalog metadata and skip identical snapshots. Removing a document from the
reader leaves the local note and its UUID in place. `remarkable-present` stores
the last confirmed catalog state. Incomplete catalog evidence preserves it.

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
lastOpened strings are retained only when valid. The owner later approved first-snapshot status initialization (see below); no
reading dates or sessions are created from snapshots.

## Limits and next work

Requests wait at most 20 seconds; Obsidian requestUrl cannot abort a response
already in flight. Metadata/index text is limited to 8 MiB and indexes to 20,000
entries; advertised oversized metadata is rejected before retrieval. Transport
exceptions and provider error bodies are replaced with fixed messages. A rejected
session stops the catalog operation. Individual malformed items are counted as
partial failures; a missing selected root aborts before note writes. Unloading
the plugin stops further requests/writes after the current API operation.

Automatic sync is enabled by default: one refresh on vault open, then every six
hours while Obsidian remains open. A selected source folder and saved token are
required. The settings window can be closed. Automatic/manual runs share a
non-overlap guard; failed global runs retry no more often than every 15 minutes.
A completed refresh persists lastSyncAt; a stopped plugin clears the timer and
cancels in-flight requests before further writes. Requests already in the host
network stack may finish receiving bytes. A manual Refresh now and Cancel refresh
remain available; the UI reports catalog/annotation stages and counters.

The catalog is reread on refresh. Unchanged local properties are preserved
without a write. Each device copy has its own UUID and link. Physical mobile behavior
still needs physical-device validation. Authentication, folder discovery and
the first source positions have now been exercised against the real account.
Settings have DOM checks,
not a visually approved native Settings-window capture.

## Annotations and reading progress — 0.5.0

The optional Sync annotations setting imports textual highlight fragments,
modern glyph highlights, typed root-text runs and visible handwritten strokes.
One source note per document UUID is linked from remarkable-annotations on the
book. Personal book note bodies are never changed. Jacket renders the source note
in Annotations and exposes Open annotations. Page order is shared with position
extraction; document UUID and page UUID remain explicit. Source provenance is a
collapsed callout, with the document link and exact page ID. No unverified
page-specific web URL is invented.

Reading position now also has Reel's actual thin cover progress bar and a
percentage caption in the gallery, and a source page/count/percentage bar in
detail. This is device position. The owner subsequently approved initial status seeding:
0% → To read, intermediate → Reading, 100% → Finished, only for new/default
status at the first valid snapshot. Later only a 0-to-positive movement starts
a To read book; even a later 0-to-100 starts Reading rather than Finished.
Finished/Paused/Abandoned and unknown states are preserved. Unknown/stale positions
are not reading sessions.

`remarkable-progress-initialized: true` prevents repeating initial classification.
`status-source` records `default`, `remarkable-initial`, `remarkable-progress` or
`manual`. An explicit UI status choice records manual provenance. Existing cards
with intentionally unset status after initialization stay unset. No Started/Finished
date or historical event is manufactured by this policy.

### State and safe writes

Sync state lives in separate properties of the annotation source note:

- folio-annotation-version: schema number.
- folio-annotation-signature: SHA-256 of parser version, ordered active page IDs
  and sorted permitted sidecar IDs/hashes.
- folio-annotation-body-hash: SHA-256 of the last imported block body.
- folio-annotation-assets: list of local content-addressed SVG paths. The final
  SHA-256 component of each filename is checked against its current bytes.

No serialized state JSON is stored in the body or in one property. The only body
control markers are `<!-- folio-annotations:start -->` and
`<!-- folio-annotations:end -->`. Text around them remains untouched. Checksums
and markers protect user edits rather than treating them as machine-owned data.

Ordinary book properties use processFrontMatter. The source note's imported
body and checksum/signature properties must commit atomically: one vault.process
transaction uses Obsidian getFrontMatterInfo/parseYaml/stringifyYaml to update
both, preserving unknown property values and all text outside the managed block.
YAML formatting in this source note may normalize; its user field values remain.
The callback checks the previous block and previous state again, so a concurrent
managed edit is a conflict. Body changes and their checksum cannot be split by
an interrupted two-step write. There is no second authoritative settings copy.

Unchanged signatures skip sidecar downloads and parsing, after checking local
block/assets for manual edits. A new empty source stores only an empty signature
property on the book and creates no empty annotation note. If all remote marks
are removed later, only the existing managed content changes; notes and old SVGs
are not deleted. Content-addressed SVGs are immutable: edits are conflicts and
old versions remain available. A crash/conflict can leave an unreferenced SVG;
this preview deliberately performs no automatic attachment cleanup.

Existing legacy annotation notes are not silently adopted or rewritten. Missing
markers/state, duplicate source identities, local managed-block changes and local
SVG changes are conflicts. Annotation failures are isolated per book; settings
show the affected card paths and fixed English reasons. No raw source text,
provider responses or secrets are logged or saved into plugin settings.

### Rendering and bounds

SVGs contain only local numeric vector shapes, with transparent background and
no image, book background, text/OCR, script or remote asset. Jacket displays them
on a plain light canvas so dark ink remains visible under the dark theme; that
canvas is CSS, not part of the SVG/book. Stroke widths/colors are a bounded
approximation, not pixel-identical device brush simulation. Literal quoting
escapes imported Markdown/HTML/embed syntax.

Annotation retrieval allows up to 100,000 document page IDs, with a separate
limit of 2,000 pages that actually have permitted sidecars. Long unmarked books
are not rejected by the marked-page limit. There are at most 6,000 allowed
sidecars, 16 MiB per
file and 64 MiB per document, with limits checked before retrieval where possible
and again on actual bytes. Every retrieved sidecar is verified against its hash.
Parsers have bounded item/point counts, nesting and text; a rendered SVG and an
annotation body are each limited to 8 MiB. Requests cannot stream-abort bytes
already received by Obsidian requestUrl.

Modern hidden layers and single-item tombstones are handled; deleted document
pages are excluded. A residual file with only eraser strokes has no visible ink
and is treated as empty, after bounds/coordinate validation. Erasers mixed with
visible ink still fail conservatively, as do multi-item scene erasures,
ambiguous duplicate/visibility states, cycles and unknown/malformed scene blocks
fail conservatively and preserve previous annotations. The parser may recognize
more formats than this strict renderer accepts. Legacy layer visibility is
respected when provided in its page metadata; unknown firmware semantics still
need authenticated device examples. Annotation imports never overwrite position
or manual status, and a failed annotation does not undo a successful position
refresh for that book.

### Actual verification and next step

Offline source tests use invented content and independently retained upstream
binary/parser tests, not authenticated owner payloads. The isolated Obsidian
harness exercises the native importer and supported storage/render APIs, with
synthetic sidecars and no account token reads. Evidence lives in
`docs/verification/0.5.0`; exact checks and gaps are recorded in PROGRESS.md.

Next: validate token exchange, real catalog/position metadata and separate
annotation sidecars in the isolated preview. Extend conservative parser cases
against observed schemas without exporting private text/catalogs. Live install,
legacy adoption/migration, disabling old plugins and cutover remain separate.
