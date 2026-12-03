import * as assert from "node:assert/strict";
import { readBook } from "../src/books";
import { CatalogClient, permittedCatalogURL } from "../src/metadata/client";
import {
  libraryMatches,
  bookInSeries,
  unlinkedSeriesBooks,
  undiscoveredSeriesBooks,
  parseSeriesPage,
  parseSeriesSearch,
} from "../src/metadata/series-catalog";
const flight = (data: unknown) =>
  `self.__next_f.push(${JSON.stringify([1, JSON.stringify(data)])})`;
const series = {
  id: 42,
  name: "Synthetic cycle",
  url: "/series/synthetic-cycle-42/",
  top_persons: [{ full_name: "A. Writer" }],
};
const art = (id: number, order: number, audio = false) => ({
  id,
  title: `Book ${id}`,
  art_type: audio ? 1 : 0,
  url: `/${audio ? "audiobook" : "book"}/writer/title-${id}/`,
  cover_url: `/pub/c/cover/${id}.jpg`,
  persons: [{ role: "author", full_name: "A. Writer" }],
  series: [{ id: 42, art_order: order }],
});
const page = flight({
  data: [
    { endpointName: "getSeriesMetaInfo", value: series },
    {
      endpointName: "getSeriesFacets",
      value: {
        data: [
          art(2, 2),
          art(3, 1, true),
          art(1, 0.5),
          { ...art(4, 4), series: [{ id: 99, name: "Other cycle" }] },
          { ...art(5, 5), series: [] },
        ],
        pagination: { next_page: null },
      },
    },
  ],
});
const options = parseSeriesSearch(
  flight({
    searchData: {
      data: [
        { type: "series", instance: series },
        { type: "series", instance: series },
        { type: "series", instance: { ...series, url: "https://evil.test" } },
        { type: "text_book", instance: series },
      ],
    },
  }),
);
assert.equal(options.length, 1);
assert.deepEqual(options[0].authors, ["A. Writer"]);
console.log(
  "PASS series selection validates provider paths and deduplicates IDs",
);
const parsed = parseSeriesPage(page, "42");
assert.deepEqual(
  parsed.items.map((c) => c.id),
  ["1", "2"],
);
assert.equal(parsed.more, false);
assert.throws(() => parseSeriesPage(page, "43"), /identity/);
assert.throws(
  () =>
    parseSeriesPage(
      flight({ data: [{ endpointName: "getSeriesMetaInfo", value: series }] }),
      "42",
    ),
  /unavailable/,
);
console.log(
  "PASS series books preserve explicit decimal order, exclude audio and reject wrong identity/malformed data",
);
const book = (path: string, props: Record<string, unknown>) =>
  readBook(path, { type: "book", title: "Book 1", ...props })!;
const books = [
  book("a.md", { "litres-edition-id": "1" }),
  book("b.md", { "litres-edition-id": "1" }),
  book("c.md", { "litres-edition-id": "99" }),
];
assert.equal(libraryMatches(parsed.items[0], books).length, 2);
assert.equal(
  libraryMatches({ ...parsed.items[0], id: "missing" }, books).length,
  0,
);
assert.equal(
  libraryMatches({ ...parsed.items[0], provider: "openlibrary" }, books).length,
  0,
);
assert.equal(
  libraryMatches(
    {
      ...parsed.items[0],
      provider: "openlibrary",
      scope: "work",
      id: "OL1W",
      workId: "OL1W",
    },
    [book("d.md", { "openlibrary-work-id": "OL1W" })],
  ).length,
  1,
);
console.log(
  "PASS library recognition uses provider identity, surfaces copies and never matches by title",
);
assert.deepEqual(
  undiscoveredSeriesBooks(parsed.items, books).map((c) => c.id),
  ["2"],
);
assert.equal(
  undiscoveredSeriesBooks(parsed.items, [
    ...books,
    book("e.md", { "litres-edition-id": "2" }),
  ]).length,
  0,
);
assert.equal(undiscoveredSeriesBooks([], books).length, 0);
assert.equal(
  undiscoveredSeriesBooks(parsed.items, [book("same-title.md", {})]).length,
  2,
);
console.log(
  "PASS discovery hides every owned catalog identity and handles all-owned/empty catalogs without title guessing",
);
const target = {
  name: "Synthetic cycle",
  provider: "litres" as const,
  id: "42",
};
assert.deepEqual(
  undiscoveredSeriesBooks(parsed.items, books, target).map((c) => c.id),
  ["1", "2"],
);
const linked = book("linked.md", {
  "litres-edition-id": "1",
  series: [{ name: "Synthetic cycle", position: 1 }],
});
assert.equal(bookInSeries(linked, target), true);
assert.equal(
  unlinkedSeriesBooks(parsed.items[0], [linked, ...books], target).length,
  2,
);
assert.equal(
  undiscoveredSeriesBooks([parsed.items[0]], [linked], target).length,
  0,
);
const renamed = book("renamed.md", {
  "litres-edition-id": "1",
  series: [{ name: "Renamed cycle" }],
  "metadata-field-sources": {
    series: {
      provider: "manual",
      identities: [{ name: "Renamed cycle", provider: "litres", id: "42" }],
    },
  },
});
assert.equal(bookInSeries(renamed, target), true);
assert.equal(
  bookInSeries(renamed, { ...target, id: "99", name: "Renamed cycle" }),
  false,
);
console.log(
  "PASS owned books missing a membership remain actionable, linked copies are hidden, and series IDs take precedence",
);
const olCandidate = {
  ...parsed.items[0],
  provider: "openlibrary" as const,
  id: "OL123W",
  workId: "OL123W",
  scope: "work" as const,
  fields: {},
};
const olBook = book("ol.md", {
  "openlibrary-work-id": "OL123W",
  "openlibrary-edition-id": "OL456M",
});
const olTarget = {
  name: "Selected OL cycle",
  provider: "openlibrary" as const,
};
assert.equal(
  undiscoveredSeriesBooks([olCandidate], [olBook], olTarget).length,
  1,
);
assert.equal(unlinkedSeriesBooks(olCandidate, [olBook], olTarget).length, 1);
assert.equal(
  undiscoveredSeriesBooks(
    [olCandidate],
    [
      book("ol.md", {
        ...olBook.properties,
        series: [{ name: "Selected OL cycle" }],
      }),
    ],
    olTarget,
  ).length,
  0,
);
console.log(
  "PASS Open Library work search finds owned editions missing the selected series and hides linked editions",
);
const urls: string[] = [];
const client = new CatalogClient(async (url) => {
  urls.push(url);
  assert.ok(permittedCatalogURL(url));
  assert.ok(!/\.(epub|pdf)(?:\?|$)/i.test(url));
  return {
    status: 200,
    text: url.includes("openlibrary")
      ? JSON.stringify({ docs: [], numFound: 21 })
      : url.includes("/search/")
        ? flight({ searchData: { data: [] } })
        : page,
    arrayBuffer: new ArrayBuffer(0),
    headers: {},
  };
});
async function main() {
  await client.seriesBooks("42");
  await client.searchSeries("Synthetic cycle");
  assert.equal((await client.openSeries('Cycle "quoted"')).more, true);
  assert.equal((await client.openSeries("Cycle", 2)).more, false);
  assert.equal(new URL(urls[3]).searchParams.get("page"), "2");
  await assert.rejects(() => client.seriesBooks("../book.pdf"), /identity/);
  await assert.rejects(() => client.openSeries("Cycle", -1));
  assert.equal(urls.length, 4);
  assert.equal(
    permittedCatalogURL("https://www.litres.ru/series/42/book.pdf"),
    false,
  );
  console.log(
    "PASS bounded catalog-only transport, input guards and Open Library pagination",
  );
}
void main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
