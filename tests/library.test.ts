import * as assert from "node:assert/strict";
import {
  applyUserPatch,
  Book,
  positionLabel,
  Properties,
  queryBooks,
  readBook,
  STATUSES,
} from "../src/books";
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

console.log(`${cases} tests passed`);
