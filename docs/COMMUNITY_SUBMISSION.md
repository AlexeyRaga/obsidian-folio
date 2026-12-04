# Folio 1.0.0 and community submission preparation

Checked 2026-12-04 against the current official Obsidian documentation. Current tested maintenance release: 0.8.27. No community submission or approval is claimed.

## Assessment

The tested library, catalog workflows and native source-sync scope can form a 1.0 release with the documented limits. Physical mobile coverage and complete physical-device/network-failure coverage are not claimed. Existing catalog-binding repair and migration/rollback are outside the current release scope.

Version 1.0.0 is not a prerequisite for applying: Obsidian requires a semantic x.y.z release, a matching manifest/tag and downloadable plugin assets. Promoting the version does not resolve directory policy requirements.

## Directory admission prerequisite: Reel adaptation

Folio is an actual source adaptation of Reel, as documented in README, NOTICE and upstream/BASELINE.json. The MIT notices remain intact. The current community developer policy imposes a separate fork admission condition: publicly verifiable explicit upstream-author approval, or the policy's inactive/unreachable-author route. No Folio-specific approval was found in the repository or an issue search in the upstream repository; the owner confirmed it has not been requested.

Obtain a public approval link from the Reel author before directory submission, or ask the Obsidian team to clarify the policy's application to this distinct book-domain adaptation. Do not hide/relabel the source origin or remove MIT attribution. Do not claim directory eligibility solely because the code is MIT licensed.

Reference: https://docs.obsidian.md/community-directory/developer-policies

## Directory admission prerequisite: unique identity

The official plugin list already contains `folio`: Folio by danigarvire, repository https://github.com/danigarvire/Folio. Our deployed ID cannot be submitted as a distinct plugin under the same ID. Candidate `folio-books` is currently absent from that list, but must be rechecked at submission. Choose the public name/ID and prepare an explicit upgrade path preserving existing data.json settings, secret references and note locations before changing deployed identity. Do not silently install a second plugin or enable two source writers.

## Prepared submission information

- Repository: https://github.com/AlexeyRaga/obsidian-folio
- Current deployed ID/name: folio / Folio. ID folio is occupied; choose a unique submission ID/name (candidate folio-books / Folio Books) and review the transition.
- Description: A book library with explicit reading status, ratings and ordinary Markdown notes.
- License: MIT; Reel and rmapi-js attribution in LICENSE/NOTICE.
- Compatibility: local library 1.7.2+, optional reMarkable connection needs SecretStorage 1.11.4+. No Node/Electron runtime API is required; physical mobile devices remain unverified.
- Network/account disclosure: public Litres/Open Library metadata and covers; optional registered reMarkable Cloud account with credential in Obsidian SecretStorage. No full book downloads, OCR upload, telemetry or plugin self-updater.
- Release assets: main.js, manifest.json, styles.css, LICENSE, NOTICE and folio-<version>.zip. Keep data.json when updating.
- QA: docs/verification/0.8.27/QA.md and docs/PROGRESS.md describe actual checks and limitations.

## Remaining preparation

1. Resolve unique plugin identity/upgrade handling and obtain/record upstream approval or explicit directory guidance.
2. Run the official Obsidian ESLint plugin/scanner and resolve actionable findings before declaring submission-ready. A full scanner pass has not yet been performed.
3. Refresh public screenshots with synthetic/public fixtures and choose final maintainer attribution for the listing.
4. If choosing 1.0.0, update manifest/package/lock/versions together, rerun checks, tag the exact source and publish matching assets. Keep existing stable releases unchanged.
5. Sign into community.obsidian.md with the owner's Obsidian account and link GitHub. New plugin form uses the repository URL and owner. The owner must review the developer-policy/support commitment before accepting and submitting.
6. Address automated review findings and publish a new incremental release as needed. Submission is not approval or in-app availability.

Official instructions:
- https://docs.obsidian.md/Plugins/Releasing/Submit%20your%20plugin
- https://docs.obsidian.md/community-directory/submission-requirements-for-plugins
- https://docs.obsidian.md/community-directory/set-up-and-claim
- https://github.com/obsidianmd/eslint-plugin

No request has been sent to the Reel author, and no form has been submitted on the owner's behalf.
