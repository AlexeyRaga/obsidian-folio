import * as assert from "node:assert/strict";
import {
  applyUserPatch,
  Book,
  positionLabel,
  readingPositionLabel,
  Properties,
  queryBooks,
  readBook,
  seriesMemberships,
  STATUSES,
} from "../src/books";
import { groupBySeries, seriesPosition } from "../src/series";
import { clampRating, starString } from "../src/util/ratings";
let cases = 0;
function test(name: string, run: () => void): void {
  run();
  cases++;
  console.log(`PASS ${name}`);
}
const book = (p: Properties, path = "Books/Library/Fixture.md"): Book =>
  readBook(path, { type: "book", ...p })!;
const q = {
  search: "",
  statuses: [] as string[],
  genres: [] as string[],
  lists: [] as string[],
  sort: "title",
  liked: false,
};
test("Non-book notes are excluded", () =>
  assert.equal(readBook("a.md", { type: "film" }), undefined));
test("Reading note properties does not infer status from a position", () => {
  for (const progress of [0, 1, 100])
    assert.equal(book({ "remarkable-progress": progress }).status, undefined);
});
test("Finished, Paused and Abandoned survive device snapshots", () => {
  for (const status of STATUSES)
    assert.equal(book({ status, "remarkable-progress": 100 }).status, status);
});
test("Unknown status is surfaced, never silently converted to To read", () => {
  const b = book({ status: "custom" });
  assert.equal(b.status, undefined);
  assert.equal(b.rawStatus, "custom");
});
test("Changes preserve unknown metadata, covers, links and historical dates", () => {
  const p: Properties = {
    status: "Reading",
    cover: "[[Manual.png]]",
    custom: { a: 1 },
    lists: ["Favorites"],
    links: ["[[Other]]"],
    finished: "2023-01-01",
    history: [{ status: "Finished", date: "2023-01-01" }],
    "remarkable-uuid": "synthetic-uuid",
    "remarkable-progress": 100,
  };
  const original = structuredClone(p);
  applyUserPatch(p, { status: "Finished", rating: 4.5, liked: true });
  assert.deepEqual(p, {
    ...original,
    status: "Finished",
    "status-source": "manual",
    rating: 4.5,
    liked: true,
  });
});
test("Repeated status/rating saves are idempotent", () => {
  const p = {};
  const patch = { status: "Paused" as const, rating: 3.5, liked: true };
  applyUserPatch(p, patch);
  const first = JSON.stringify(p);
  applyUserPatch(p, patch);
  assert.equal(JSON.stringify(p), first);
});
test("Clearing rating removes only rating", () => {
  const p = { rating: 4, title: "Keep" };
  applyUserPatch(p, { rating: null });
  assert.deepEqual(p, { title: "Keep" });
});
test("Invalid ratings and statuses fail before field mutation", () => {
  for (const rating of [NaN, Infinity, -1, 6, 2.3])
    assert.throws(() => applyUserPatch({}, { rating }));
  assert.throws(() => applyUserPatch({}, { status: "bad" as never }));
});
test("Device denominator stays independent from catalog pages", () =>
  assert.equal(
    positionLabel(
      book({
        "remarkable-page": 11,
        "remarkable-page-count": 21,
        "remarkable-progress": 50,
        "catalog-pages": 400,
      }),
    ),
    "Position: page 11 of 21 (50%)",
  ));
test("Malformed position does not claim progress", () => {
  for (const page of [NaN, 0, 1.2, 22])
    assert.equal(
      positionLabel(
        book({ "remarkable-page": page, "remarkable-page-count": 21 }),
      ),
      undefined,
    );
});
test("Search covers Cyrillic titles, authors, genres and series", () => {
  const b = book({
    title: "Книга",
    author: ["Автор"],
    genre: ["Fantasy"],
    series: "Серия",
  });
  for (const search of ["книга", "АВТОР", "fantasy", "серия"])
    assert.equal(queryBooks([b], { ...q, search }).length, 1);
});
test("Lists/status/liked filters compose", () => {
  const books = [
    book({ status: "Finished", liked: true, lists: ["Favorites"] }),
    book({ status: "Reading", liked: true, lists: ["Favorites"] }),
  ];
  assert.equal(
    queryBooks(books, {
      ...q,
      statuses: ["Finished"],
      liked: true,
      lists: ["Favorites"],
    }).length,
    1,
  );
});
test("Same title does not merge note or source identities", () => {
  const books = [
    book({ title: "Same", "remarkable-uuid": "a" }, "a.md"),
    book({ title: "Same", "remarkable-uuid": "b" }, "b.md"),
  ];
  assert.equal(queryBooks(books, q).length, 2);
});
test("Highest rated puts missing ratings last", () =>
  assert.deepEqual(
    queryBooks(
      [
        book({ rating: 1 }, "a.md"),
        book({}, "b.md"),
        book({ rating: 5 }, "c.md"),
      ],
      { ...q, sort: "rating" },
    ).map((b) => b.path),
    ["c.md", "a.md", "b.md"],
  ));
// Relevant retained upstream rating semantics: half-star scale and static string.
test("Reel rating semantics retained", () => {
  assert.equal(clampRating(4.3), 4.5);
  assert.equal(starString(3.5), "★★★½");
  assert.equal(starString(undefined), "");
  assert.equal(clampRating(9), 5);
});

test("Reel-style filter sets use OR within a group and AND between groups", () => {
  const books = [
    book({ status: "Reading", genre: ["Fantasy"] }),
    book({ status: "Finished", genre: ["Science fiction"] }),
    book({ status: "Paused", genre: ["Fantasy"] }),
    book({ status: "Reading", genre: ["Essays"] }),
  ];
  assert.equal(
    queryBooks(books, {
      ...q,
      statuses: ["Reading", "Finished"],
      genres: ["Fantasy", "Science fiction"],
    }).length,
    2,
  );
});

test("Series use numeric volume order, unknown volumes last and stable sort ties", () => {
  const rows = [
    book(
      {
        title: "Ten",
        series: "Cycle",
        author: ["A"],
        "position-in-series": "10",
      },
      "ten.md",
    ),
    book(
      {
        title: "Unknown",
        series: "Cycle",
        author: ["A"],
        "position-in-series": "Book 1",
      },
      "unknown.md",
    ),
    book(
      { title: "Two", series: "Cycle", author: ["A"], "position-in-series": 2 },
      "two.md",
    ),
    book(
      {
        title: "Prequel",
        series: "Cycle",
        author: ["A"],
        "position-in-series": 0,
      },
      "zero.md",
    ),
    book(
      {
        title: "Interlude",
        series: "Cycle",
        author: ["A"],
        "position-in-series": "2.5",
      },
      "half.md",
    ),
    book(
      {
        title: "Two copy",
        series: "Cycle",
        author: ["A"],
        "position-in-series": 2,
      },
      "copy.md",
    ),
  ];
  const before = JSON.stringify(rows);
  assert.deepEqual(
    groupBySeries(rows)[0].books.map((b) => b.path),
    ["zero.md", "two.md", "copy.md", "half.md", "ten.md", "unknown.md"],
  );
  assert.equal(JSON.stringify(rows), before);
});
test("Equal series titles from different or unknown authors remain separate", () => {
  const rows = [
    book({ series: "Cycle", author: ["A"] }, "a.md"),
    book({ series: "Cycle", author: ["B"] }, "b.md"),
    book({ series: "Cycle" }, "c.md"),
    book({ series: "Cycle" }, "d.md"),
    book({ series: " cycle ", author: [" a "] }, "e.md"),
  ];
  const groups = groupBySeries(rows);
  assert.equal(groups.length, 4);
  assert.deepEqual(
    groups
      .find((g) => g.books.some((b) => b.path === "a.md"))!
      .books.map((b) => b.path),
    ["a.md", "e.md"],
  );
  assert.equal(groups.flatMap((g) => g.books).length, rows.length);
});
test("Coauthor order does not split a series; missing series sort last", () => {
  const rows = [
    book({ author: ["A", "B"], series: "Z" }, "a.md"),
    book({ author: ["B", "A"], series: "Z" }, "b.md"),
    book({ series: " " }, "c.md"),
    book({}, "d.md"),
    book({ series: "A", author: ["C"] }, "e.md"),
  ];
  const groups = groupBySeries(rows);
  assert.deepEqual(
    groups.map((g) => g.title),
    ["A", "Z", "No series"],
  );
  assert.equal(groups[1].books.length, 2);
  assert.deepEqual(
    groups[2].books.map((b) => b.path),
    ["c.md", "d.md"],
  );
});
test("Malformed volume values are not interpreted as zero or partial numbers", () => {
  for (const value of [
    "",
    " ",
    "1-2",
    "1a",
    "Infinity",
    -1,
    Infinity,
    NaN,
    null,
    true,
    [],
    {},
  ])
    assert.equal(
      seriesPosition(book({ "position-in-series": value })),
      undefined,
    );
});
test("Grouping consumes filtered results without restoring hidden books", () => {
  const rows = [
    book(
      {
        title: "First",
        author: ["A"],
        series: "Cycle",
        status: "To read",
        "position-in-series": 1,
      },
      "a.md",
    ),
    book(
      {
        title: "Second",
        author: ["A"],
        series: "Cycle",
        status: "Finished",
        "position-in-series": 2,
      },
      "b.md",
    ),
  ];
  const groups = groupBySeries(
    queryBooks(rows, { ...q, search: "Cycle", statuses: ["To read"] }),
  );
  assert.equal(groups.length, 1);
  assert.deepEqual(
    groups[0].books.map((b) => b.path),
    ["a.md"],
  );
  assert.deepEqual(groupBySeries([]), []);
});

test("Structured series retain independent positions and ignore obsolete legacy position", () => {
  const p = {
    series: [
      { name: "Cycle A", position: 2 },
      { name: "Cycle B", position: 5 },
      { name: "Publisher shelf" },
    ],
    "position-in-series": 99,
  };
  assert.deepEqual(seriesMemberships(p), [
    { name: "Cycle A", position: 2 },
    { name: "Cycle B", position: 5 },
    { name: "Publisher shelf" },
  ]);
  assert.equal(
    seriesMemberships({ series: "Old cycle", "position-in-series": 3 })[0]
      .position,
    3,
  );
  assert.deepEqual(seriesMemberships({ series: [] }), []);
});
test("A note appears once per series and sorts by that membership's position", () => {
  const a = book(
    {
      author: ["A"],
      series: [
        { name: "Cycle A", position: 2 },
        { name: "Cycle B", position: 1 },
      ],
    },
    "a.md",
  );
  const b = book(
    {
      author: ["A"],
      series: [
        { name: "Cycle A", position: 1 },
        { name: "Cycle B", position: 2 },
      ],
    },
    "b.md",
  );
  const groups = groupBySeries([a, b]);
  assert.deepEqual(
    groups[0].books.map((b) => b.path),
    ["b.md", "a.md"],
  );
  assert.deepEqual(
    groups[1].books.map((b) => b.path),
    ["a.md", "b.md"],
  );
  assert.equal(queryBooks([a, b], { ...q, search: "Cycle B" }).length, 2);
  assert.equal(a.series, "Cycle A");
});
test("Series readers reject malformed entries without guessing positions or mutating properties", () => {
  const p = {
    series: [
      null,
      {},
      { name: "Valid", position: "Book 1" },
      { name: "Valid", position: 2 },
      { name: "Other", position: "0.5" },
    ],
  };
  const before = JSON.stringify(p);
  assert.deepEqual(seriesMemberships(p), [
    { name: "Valid" },
    { name: "Other", position: 0.5 },
  ]);
  assert.equal(JSON.stringify(p), before);
});
test("Provider series ID unifies authors while keeping per-membership positions", () => {
  const make = (
    author: string[],
    name: string,
    position: number,
    id: string,
    path: string,
  ) =>
    book(
      {
        author,
        series: [{ name, position }],
        "metadata-field-sources": {
          series: {
            provider: "litres",
            identities: [{ name, provider: "litres", id }],
          },
        },
      },
      path,
    );
  const a = make(["A"], "Collection", 2, "123", "a.md"),
    b = make(["B", "A"], "Collection", 1, "123", "b.md"),
    c = make(["C"], "Renamed collection", 3, "123", "c.md");
  const groups = groupBySeries([a, b, c]);
  assert.equal(groups.length, 1);
  assert.deepEqual(
    groups[0].books.map((b) => b.path),
    ["b.md", "a.md", "c.md"],
  );
  assert.equal(groups[0].positions.get("c.md"), 3);
  assert.ok(groups[0].authors.includes("C"));
  assert.equal(
    groupBySeries([a, make(["A"], "Collection", 1, "456", "d.md")]).length,
    2,
  );
});
test("Missing or ambiguous provider identity never merges unrelated authors", () => {
  const a = book(
    {
      author: ["A"],
      series: [{ name: "Collection" }],
      "metadata-field-sources": {
        series: {
          provider: "litres",
          identities: [
            { name: "Collection", provider: "litres", id: "1" },
            { name: "Collection", provider: "litres", id: "2" },
          ],
        },
      },
    },
    "a.md",
  );
  const b = book({ author: ["B"], series: [{ name: "Collection" }] }, "b.md");
  assert.equal(groupBySeries([a, b]).length, 2);
});
test("Manual series joins a unique source shelf without changing stored properties", () => {
  const source = book(
    {
      author: ["A"],
      series: [{ name: "Cycle", position: 1 }],
      "metadata-field-sources": {
        series: {
          provider: "litres",
          identities: [{ name: "Cycle", provider: "litres", id: "123" }],
        },
      },
    },
    "a.md",
  );
  const manual = book(
    {
      author: ["A"],
      series: [{ name: "Cycle", position: 2 }],
      "metadata-field-sources": { series: { provider: "manual" } },
    },
    "b.md",
  );
  const before = JSON.stringify(manual.properties);
  const groups = groupBySeries([manual, source]);
  assert.equal(groups.length, 1);
  assert.deepEqual(
    groups[0].books.map((b) => b.path),
    ["a.md", "b.md"],
  );
  assert.equal(JSON.stringify(manual.properties), before);
});
test("Ambiguous source shelves stay separate even when a filter hides one source", () => {
  const source = (id: string, path: string) =>
    book(
      {
        author: ["A"],
        series: [{ name: "Cycle" }],
        "metadata-field-sources": {
          series: {
            provider: "litres",
            identities: [{ name: "Cycle", provider: "litres", id }],
          },
        },
      },
      path,
    );
  const a = source("1", "a.md"),
    b = source("2", "b.md"),
    manual = book({ author: ["A"], series: [{ name: "Cycle" }] }, "m.md");
  assert.equal(groupBySeries([a, b, manual]).length, 3);
  assert.equal(groupBySeries([a, manual], [a, b, manual]).length, 2);
  const other = book(
    { author: ["Other"], series: [{ name: "Cycle" }] },
    "other.md",
  );
  assert.equal(groupBySeries([a, other]).length, 2);
});
test("Reader filters include unlinked library books and preserve last known presence", () => {
  const rows = [
    book(
      {
        title: "Present",
        status: "Reading",
        "remarkable-uuid": "one",
        "remarkable-present": true,
      },
      "p.md",
    ),
    book(
      {
        title: "Removed",
        "remarkable-uuid": "two",
        "remarkable-present": false,
      },
      "r.md",
    ),
    book({ title: "Catalog only" }, "c.md"),
    book(
      {
        title: "Last known present",
        "remarkable-uuid": "three",
        "remarkable-present": true,
        "remarkable-presence-stale": true,
      },
      "s.md",
    ),
    book({ title: "Unverified link", "remarkable-uuid": "four" }, "u.md"),
  ];
  assert.equal(queryBooks(rows, q).length, 5);
  assert.deepEqual(
    queryBooks(rows, { ...q, reader: "present" }).map((b) => b.title),
    ["Last known present", "Present"],
  );
  assert.deepEqual(
    queryBooks(rows, { ...q, reader: "absent" }).map((b) => b.title),
    ["Catalog only", "Removed"],
  );
  assert.equal(
    queryBooks(rows, {
      ...q,
      reader: "present",
      statuses: ["Reading"],
      search: "Present",
    }).length,
    1,
  );
  assert.equal(
    queryBooks(rows, { ...q, reader: "absent", statuses: ["Reading"] }).length,
    0,
  );
});
test("UI positions are visible only for Reading and Paused without discarding source snapshots", () => {
  for (const status of [...STATUSES, "Unknown", undefined]) {
    const b = book({
      status,
      "remarkable-page": 2,
      "remarkable-page-count": 5,
      "remarkable-progress": 25,
    });
    const before = JSON.stringify(b.properties);
    assert.equal(
      !!readingPositionLabel(b),
      status === "Reading" || status === "Paused",
    );
    assert.ok(positionLabel(b));
    assert.equal(JSON.stringify(b.properties), before);
  }
});
console.log(`${cases} tests passed`);
