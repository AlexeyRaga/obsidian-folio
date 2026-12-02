# Public catalog fixtures

Inspected on 2026-12-01. Files contain selected public bibliographic fields from actual provider responses, not user library data. No account state, tokens, previews or book contents are retained.

- `openlibrary-search.json`: selected fields from https://openlibrary.org/search.json?title=Pride%20and%20Prejudice&author=Jane%20Austen&limit=3&fields=key,title,author_name,first_publish_year
- `openlibrary-edition.json`: bibliographic subset of https://openlibrary.org/books/OL50444320M.json . The supplied publication date was `xxxx`; it must remain missing in normalized metadata. This is a hardcover, 345 pages, language `eng`, linked to work OL66554W.
- `litres-search.json`: selected fields of `searchData` embedded as JSON string chunks in the anonymous public search page https://www.litres.ru/search/?q=Ночной%20дозор . Includes text and audio hits so text-only filtering is meaningful.
- `litres-detail.json`: selected fields of `initialArt` and Book JSON-LD from https://www.litres.ru/book/sergey-lukyanenko/nochnoy-dozor-119466/ . Verified series Дозоры, art_order 1; written date 1998-01-01, edition publication 2010, 410 pages. Test code embeds these verified subsets into RSC/JSON-LD envelopes to exercise the parser; complete provider HTML is not redistributed.

Provider documentation: [Open Library Search](https://openlibrary.org/dev/docs/api/search), [Covers](https://openlibrary.org/dev/docs/api/covers), [Litres public API documentation](https://docs.litres.ru/public/index.html). The Litres adapter reads structured data from public web catalog pages, rather than authenticated partner APIs. That web schema can change; failures must surface clearly instead of inventing metadata.

Public genre subsets (2026-12-03): openlibrary-genre-work.json from https://openlibrary.org/works/OL8400952W.json and openlibrary-genre-tag.json from https://openlibrary.org/tags/OL169T.json. Only public catalog labels/identities are retained; no book files or private library data. The edition enrichment regression uses synthetic edition OL1M linked to this real work/genre shape.
