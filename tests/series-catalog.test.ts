import * as assert from "node:assert/strict";
import { readBook } from "../src/books";
import { CatalogClient, permittedCatalogURL } from "../src/metadata/client";
import {
  libraryMatches,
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
        data: [art(2, 2), art(3, 1, true), art(1, 0.5)],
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
