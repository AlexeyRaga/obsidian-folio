# Reference integration

`remarkable-catalog.js` and `remarkable-catalog.manifest.json` are a read-only handoff copy of the local custom integration as of 2026-12-01, not an installed plugin or dependency for the new product.

Included: folder selection, source fields, modern/legacy page position logic, incremental annotation signatures, v5/v6 text/stroke parsing and SVG output, existing safety/conflict handling.

Do not retain: borrowing Tagged Sync's private client at runtime, DOM label observers, interception of Bookshelf methods, prose/list-based progress, generated fake covers, or a hardcoded owner folder UUID. Recheck actual client/parser licensing and edge cases before reusing behavior.

No `data.json`, tokens, movie credentials, actual book notes, cover images or source annotation contents have been copied. Credentials must be reconnected through the new product's supported setup at the separately authorized cutover.
