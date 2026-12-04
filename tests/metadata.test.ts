import {
  bookCatalogRating,
  catalogRating,
  catalogRatingLabel,
} from "../src/books";
import * as assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyMetadata,
  flightText,
  genres,
  isAudio,
  isSeriesFormatChange,
  namedJSON,
  object,
  parseLitresDetail,
  parseLitresSearch,
  parseOpenEdition,
  parseOpenSearch,
  parseOpenWork,
  previewMetadata,
} from "../src/metadata/catalog";
import {
  CatalogClient,
  imageExtension,
  permittedCatalogURL,
  permittedCoverURL,
} from "../src/metadata/client";
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(`tests/fixtures/${name}.json`, "utf8"));
const flight = (data: unknown): string =>
  `<script>self.__next_f.push(${JSON.stringify([1, JSON.stringify(data)])})</script>`;
let count = 0;
function test(name: string, fn: () => void) {
  fn();
  count++;
  console.log("PASS " + name);
}
const work = parseOpenSearch(fixture("openlibrary-search"))[0];
const edition = parseOpenEdition(fixture("openlibrary-edition"), work);
const litresSearch = parseLitresSearch(flight(fixture("litres-search")));
const detail = object(fixture("litres-detail"));
const html =
  flight({ initialArt: detail.initialArt }) +
  (detail.structuredBooks as unknown[])
    .map(
      (v) => `<script type="application/ld+json">${JSON.stringify(v)}</script>`,
    )
    .join("");
test("Litres resolves observed Flight record paths without executing scripts", () => {
  const source =
    "0:" +
    JSON.stringify({ initialArt: "$6e:1:props:coverSlot:0:props:art" }) +
    "\n6e:" +
    JSON.stringify([
      null,
      [
        "$",
        "component",
        null,
        { coverSlot: [["$", "cover", null, { art: detail.initialArt }]] },
      ],
    ]) +
    "\n";
  assert.deepEqual(namedJSON(source, "initialArt"), detail.initialArt);
  assert.equal(
    namedJSON('0:{"initialArt":"$0:initialArt"}\n', "initialArt"),
    undefined,
  );
  assert.equal(
    namedJSON('0:{"initialArt":"$1:__proto__"}\n1:{}\n', "initialArt"),
    undefined,
  );
});
const ru = parseLitresDetail(
  html,
  litresSearch.find((c) => c.id === "119466")!,
);
test("Byte-counted Flight text cannot hide the next record or inject fake records", () => {
  const prose =
    'Русский текст\n6e:{"id":"wrong"}\n"initialArt":{"id":"wrong"}\n';
  const prefix =
    ':HL["https://example.test/style.css"]\n0:' +
    JSON.stringify({ initialArt: "$6e" }) +
    "\n6d:T";
  const source =
    prefix +
    new TextEncoder().encode(prose).length.toString(16) +
    "," +
    prose +
    "6e:" +
    JSON.stringify(detail.initialArt) +
    "\n";
  assert.deepEqual(namedJSON(source, "initialArt"), detail.initialArt);
  const textFirst =
    "6d:T" +
    new TextEncoder().encode(prose).length.toString(16) +
    "," +
    prose +
    "0:" +
    JSON.stringify({ initialArt: "$6e" }) +
    "\n6e:" +
    JSON.stringify(detail.initialArt) +
    "\n";
  assert.deepEqual(namedJSON(textFirst, "initialArt"), detail.initialArt);
  assert.equal(namedJSON(prefix + "ffffff," + prose, "initialArt"), undefined);
});
test("Real English work and edition keep separate identities", () => {
  assert.equal(work.id, "OL66554W");
  assert.equal(edition.id, "OL50444320M");
  assert.equal(edition.workId, work.id);
  assert.equal(edition.scope, "edition");
  assert.equal(edition.fields["catalog-pages"], 345);
  assert.equal(edition.fields.published, undefined);
});
test("Public Russian series payload identifies volume 1", () => {
  assert.equal(ru.title, "Ночной Дозор");
  assert.deepEqual(ru.fields.series, [{ name: "Дозоры", position: 1 }]);
  assert.equal(ru.fields["position-in-series"], undefined);
  assert.equal(ru.fields.language, "ru");
  assert.equal(ru.fields.published, "2010");
  assert.equal(ru.fields["written-year"], 1998);
  assert.equal(ru.fields["catalog-pages"], 410);
  assert.deepEqual(ru.fields.author, ["Сергей Лукьяненко"]);
});
test("A numbered story cycle survives an additional unnumbered publisher series", () => {
  // Public initialArt subset from Litres edition 66460246 (2026-12-03).
  const series = [
    { id: 425357, name: "Архив Буресвета", art_order: 4 },
    { id: 235348, name: "Звезды новой фэнтези", art_order: null },
  ];
  const art = { ...object(detail.initialArt), series };
  const parsed = parseLitresDetail(
    flight({ initialArt: art }),
    litresSearch.find((c) => c.id === String(object(detail.initialArt).id))!,
  );
  assert.deepEqual(parsed.fields.series, [
    { name: "Архив Буресвета", position: 4 },
    { name: "Звезды новой фэнтези" },
  ]);
  assert.equal(parsed.fields["position-in-series"], undefined);
  const changes = previewMetadata({}, parsed);
  const memberships = changes.find((c) => c.key === "series");
  assert.ok(memberships?.selected);
  assert.deepEqual(memberships.after, [
    { name: "Архив Буресвета", position: 4 },
    { name: "Звезды новой фэнтези" },
  ]);
  assert.ok(!changes.some((c) => c.key === "position-in-series"));
});
test("Multiple numbered and unnumbered series are retained independently", () => {
  for (const series of [
    [
      { name: "Cycle A", art_order: 1 },
      { name: "Cycle B", art_order: 2 },
    ],
    [
      { name: "Collection A", art_order: null },
      { name: "Collection B", art_order: null },
    ],
  ]) {
    const art = { ...object(detail.initialArt), series };
    const parsed = parseLitresDetail(
      flight({ initialArt: art }),
      litresSearch.find((c) => c.id === String(object(detail.initialArt).id))!,
    );
    assert.deepEqual(
      parsed.fields.series,
      series.map((s) => ({
        name: s.name,
        ...(s.art_order !== null ? { position: s.art_order } : {}),
      })),
    );
    assert.equal(parsed.fields["position-in-series"], undefined);
  }
});
test("Structured series replacement is explicit, atomic and preserves unrelated properties", () => {
  const current = {
    series: "Manual cycle",
    "position-in-series": 7,
    custom: "keep",
  } as Record<string, unknown>;
  const changes = previewMetadata(current, ru);
  const change = changes.find((c) => c.key === "series")!;
  assert.equal(change.selected, false);
  change.selected = true;
  applyMetadata(current, [change], ru, undefined);
  assert.deepEqual(current.series, [{ name: "Дозоры", position: 1 }]);
  assert.equal(current["position-in-series"], undefined);
  assert.equal(current.custom, "keep");
  assert.deepEqual(
    object(object(current["metadata-field-sources"]).series).identities,
    [{ name: "Дозоры", provider: "litres", id: "728" }],
  );
});
test("Concurrent legacy series-position edits reject structured replacement before mutation", () => {
  const current: Record<string, unknown> = {
    series: "Old cycle",
    "position-in-series": 1,
  };
  const change = previewMetadata(current, ru).find((c) => c.key === "series")!;
  change.selected = true;
  current["position-in-series"] = 2;
  assert.throws(
    () => applyMetadata(current, [change], ru, undefined),
    /position changed/,
  );
  assert.deepEqual(current, { series: "Old cycle", "position-in-series": 2 });
});
test("Series format previews distinguish conversion from a changed book number", () => {
  const base = {
    key: "series",
    before: "Cycle",
    legacyPositionBefore: 2,
    after: [{ name: "Cycle", position: 2 }],
    selected: false,
  };
  assert.equal(isSeriesFormatChange(base), true);
  assert.equal(
    isSeriesFormatChange({ ...base, after: [{ name: "Cycle", position: 3 }] }),
    false,
  );
  assert.equal(
    isSeriesFormatChange({ ...base, legacyPositionBefore: undefined }),
    false,
  );
  assert.equal(
    isSeriesFormatChange({
      ...base,
      after: [{ name: "Cycle", position: 2 }, { name: "Other" }],
    }),
    false,
  );
});
test("Audio search hits cannot become text-book candidates", () => {
  assert.ok(litresSearch.length > 0);
  assert.ok(litresSearch.every((c) => c.url.includes("/book/")));
  assert.ok(!litresSearch.some((c) => c.id === "2469805"));
});
test("Written date is not claimed as exact publication date", () => {
  assert.equal(ru.fields["metadata-written-date"], "1998-01-01");
  assert.notEqual(ru.fields.published, ru.fields["metadata-written-date"]);
});
test("Provider genres exclude unfiltered subjects and tags", () => {
  assert.deepEqual(
    genres([
      "Fantasy",
      "Harry Potter",
      "nyt:hardcover_fiction",
      "English",
      "History",
    ]),
    ["Fantasy", "History"],
  );
  assert.deepEqual(ru.fields.genre, ["городское фэнтези", "боевое фэнтези"]);
});
test("Work metadata cannot supply an edition language or cover", () => {
  const c = parseOpenWork(
    { key: "/works/" + work.id, subjects: ["Fiction", "Mr Darcy"] },
    work,
  );
  assert.equal(c.fields.language, undefined);
  assert.deepEqual(c.coverUrls, []);
  assert.deepEqual(c.fields.genre, ["Fiction"]);
  assert.equal(c.fields.published, undefined);
});
test("Edition-work mismatch is rejected", () =>
  assert.throws(() =>
    parseOpenEdition(
      {
        ...object(fixture("openlibrary-edition")),
        works: [{ key: "/works/OL1W" }],
      },
      work,
    ),
  ));
test("Existing title, language and manual cover stay unselected", () => {
  const p = {
    title: "Гордость и предубеждение",
    language: "ru",
    cover: "[[Manual.jpg]]",
  };
  const changes = previewMetadata(p, edition);
  assert.equal(changes.find((c) => c.key === "title")?.selected, false);
  assert.equal(changes.find((c) => c.key === "language")?.selected, false);
  assert.ok(!changes.some((c) => c.key === "cover"));
});
test("Selected fields preserve statuses, ratings, source progress and unknown fields", () => {
  const p = {
    title: "Keep",
    status: "Finished",
    rating: 5,
    "remarkable-progress": 100,
    custom: { keep: true },
    cover: "[[Manual.jpg]]",
  };
  const before = structuredClone(p);
  const changes = previewMetadata(p, ru);
  applyMetadata(p, changes, ru, undefined);
  assert.equal(p.title, "Keep");
  assert.equal(p.status, "Finished");
  assert.equal(p.rating, 5);
  assert.deepEqual(p.custom, before.custom);
  assert.equal(p.cover, before.cover);
  assert.equal(p["remarkable-progress"], 100);
});
test("Concurrent edits abort before any field is written", () => {
  const p = { title: "Before" };
  const changes = previewMetadata(p, ru);
  changes.forEach((c) => (c.selected = true));
  p.title = "Edited while preview open";
  const before = structuredClone(p);
  assert.throws(() => applyMetadata(p, changes, ru, undefined));
  assert.deepEqual(p, before);
});
test("Concurrent provenance changes are not lost", () => {
  const p = { "metadata-field-sources": { title: { id: "new" } } };
  assert.throws(() => applyMetadata(p, previewMetadata(p, ru), ru, undefined));
});
test("Source cannot write status or reMarkable properties through metadata", () => {
  for (const key of ["status", "rating", "remarkable-progress", "__proto__"])
    assert.throws(() =>
      applyMetadata(
        {},
        [{ key, before: undefined, after: "bad", selected: true }],
        ru,
        undefined,
      ),
    );
});
test("Repeat enrichment has no bibliographic changes", () => {
  const p = {};
  applyMetadata(p, previewMetadata(p, ru), ru, undefined);
  assert.equal(previewMetadata(p, ru).length, 0);
});
test("Audio format detection includes print-like CD descriptions", () => {
  for (const f of ["Audio CD", "audio cassette", "MP3", "sound recording"])
    assert.ok(isAudio(f));
  assert.ok(!isAudio("Hardcover"));
});
test("RSC parsing concatenates split JSON without executing scripts", () => {
  const s = JSON.stringify({ searchData: { data: [] } });
  const h = flightText(
    `<script>self.__next_f.push(${JSON.stringify([1, s.slice(0, 12)])})</script><script>self.__next_f.push(${JSON.stringify([1, s.slice(12)])})</script>`,
  );
  assert.deepEqual(namedJSON(h, "searchData"), { data: [] });
  assert.throws(() => parseLitresSearch("<html>Changed page</html>"));
});
test("Flight strings containing bracket-parenthesis terminators remain JSON data", () => {
  const art = {
    ...object(detail.initialArt),
    html_annotation: 'A literal ]) and escaped "quote" in public prose.',
  };
  const parsed = parseLitresDetail(
    flight({ initialArt: art }),
    litresSearch[0],
  );
  assert.equal(parsed.id, litresSearch[0].id);
  assert.equal(parsed.fields.description, art.html_annotation);
});
test("Catalog transport allowlist excludes full books and credentials", () => {
  for (const u of [
    "https://www.litres.ru/book/a/b-1/chitat-onlayn/",
    "https://openlibrary.org/books/OL1M.epub",
    "https://cdn.litres.ru/pub/t/1.pdf",
    "https://remarkable.com/books/test.epub",
    "https://openlibrary.org.evil/search.json",
    "https://user:token@openlibrary.org/search.json",
  ])
    assert.ok(!permittedCatalogURL(u), u);
  assert.ok(
    permittedCatalogURL(
      "https://openlibrary.org/works/OL66554W/editions.json?limit=20",
    ),
  );
});
test("Cover boundary permits only image catalog endpoints", () => {
  assert.ok(permittedCoverURL("https://cdn.litres.ru/pub/c/cover/119466.jpg"));
  assert.ok(
    permittedCoverURL(
      "https://covers.openlibrary.org/b/id/123-L.jpg?default=false",
    ),
  );
  assert.ok(!permittedCoverURL("https://cdn.litres.ru/pub/t/119466.epub"));
  assert.throws(() =>
    imageExtension(new TextEncoder().encode("%PDF full book").buffer),
  );
  assert.throws(() => imageExtension(new ArrayBuffer(4 * 1024 * 1024 + 1)));
});
test("Changing only a cover cannot reassign book work/edition identity", () => {
  const p: Record<string, unknown> = {
    cover: "[[Manual.jpg]]",
    "metadata-provider": "litres",
    "metadata-url": "old",
    "metadata-scope": "edition",
    "litres-edition-id": "100",
    "openlibrary-edition-id": "OL1M",
  };
  applyMetadata(
    p,
    [{ key: "cover", before: p.cover, after: "[[New.jpg]]", selected: true }],
    edition,
    undefined,
  );
  assert.equal(p["metadata-provider"], "litres");
  assert.equal(p["openlibrary-edition-id"], "OL1M");
  assert.equal(p["metadata-url"], "old");
  assert.equal(p["cover-source"], "openlibrary");
  assert.equal(p["cover-edition"], edition.id);
  assert.equal(p.cover, "[[New.jpg]]");
});
test("Active catalog identities stay paired across work and edition updates", () => {
  const p: Record<string, unknown> = {
    "openlibrary-work-id": "OL1W",
    "openlibrary-edition-id": "OL1M",
    "litres-edition-id": "100",
  };
  const apply = (scope: "work" | "edition", id: string, workId?: string) => {
    const candidate = { ...edition, scope, id, workId };
    const change = {
      key: "description",
      before: p.description,
      after: id,
      selected: true,
    };
    applyMetadata(p, [change], candidate, p["metadata-field-sources"]);
  };
  apply("work", "OL1W");
  assert.equal(p["openlibrary-edition-id"], "OL1M");
  apply("work", "OL2W");
  assert.equal(p["openlibrary-work-id"], "OL2W");
  assert.equal(p["openlibrary-edition-id"], undefined);
  apply("edition", "OL2M", "OL2W");
  apply("edition", "OL2M");
  assert.equal(p["openlibrary-work-id"], "OL2W");
  apply("edition", "OL3M");
  assert.equal(p["openlibrary-work-id"], undefined);
  assert.equal(p["openlibrary-edition-id"], "OL3M");
  assert.equal(p["litres-edition-id"], "100");
});
test("Written year retains raw source date in provenance without inventing a day", () => {
  const p: Record<string, unknown> = {};
  applyMetadata(p, previewMetadata(p, ru), ru, undefined);
  const sources = object(p["metadata-field-sources"]);
  assert.equal(object(sources["written-year"]).sourceDate, "1998-01-01");
  assert.equal(object(sources["written-year"]).precision, "year");
  assert.equal(p["metadata-written-date"], undefined);
});
test("A representative work search thumbnail never becomes an edition cover", () => {
  const c = parseOpenSearch({
    docs: [{ key: "/works/OL1W", title: "Example", cover_i: 123 }],
  })[0];
  assert.ok(c.previewCoverURL?.includes("/123-L.jpg"));
  assert.deepEqual(c.coverUrls, []);
  const metadata = parseOpenWork({ key: "/works/OL1W" }, c);
  assert.deepEqual(metadata.coverUrls, []);
});
test("Provider scores preserve scale/count/identity and never replace personal stars", () => {
  const ratings = object(fixture("catalog-ratings"));
  const rated = parseLitresDetail(
    html +
      `<script type="application/ld+json">${JSON.stringify({ "@type": "Book", url: ru.url, aggregateRating: ratings.litres })}</script>`,
    ru,
  );
  const score = catalogRating(rated.fields["catalog-rating"])!;
  assert.equal(score.value, 4.7);
  assert.equal(score.count, 2349);
  const p: Record<string, unknown> = { rating: 3.5, custom: "keep" };
  applyMetadata(p, previewMetadata(p, rated), rated, undefined);
  assert.equal(p.rating, 3.5);
  assert.equal(p.custom, "keep");
  assert.equal(bookCatalogRating(p)?.id, ru.id);
  assert.match(catalogRatingLabel(score)!, /Litres 4.7 \/ 5/);
  assert.equal(
    object(object(p["metadata-field-sources"])["catalog-rating"]).id,
    ru.id,
  );
  const different = {
    ...rated,
    id: "999",
    fields: { title: "Different edition" },
  };
  applyMetadata(
    p,
    [
      {
        key: "title",
        before: p.title,
        after: "Different edition",
        selected: true,
      },
    ],
    different,
    p["metadata-field-sources"],
  );
  assert.equal(p["catalog-rating"], undefined);
  assert.equal(p.rating, 3.5);
  assert.equal(
    bookCatalogRating({ "catalog-rating": score, "litres-edition-id": "999" }),
    undefined,
  );
  for (const change of [
    { value: NaN },
    { value: 6 },
    { scale: 10 },
    { count: 0 },
    { count: -1 },
    { url: "https://evil.test/" },
  ])
    assert.equal(catalogRating({ ...score, ...change }), undefined);
  const missingCount = { ...score };
  delete missingCount.count;
  assert.ok(catalogRating(missingCount));
  assert.equal(parseLitresDetail(html, ru).fields["catalog-rating"], undefined);
  assert.throws(
    () =>
      applyMetadata(
        {},
        [
          {
            key: "catalog-rating",
            before: undefined,
            after: score,
            selected: true,
          },
        ],
        different,
        undefined,
      ),
    /identity/,
  );
});
async function asyncTests() {
  const ratings = object(fixture("catalog-ratings"));
  const requestedRatings: string[] = [];
  const ratingClient = new CatalogClient(async (url) => {
    requestedRatings.push(url);
    const raw = url.endsWith("/ratings.json")
      ? ratings.openlibrary
      : { key: `/works/${work.id}` };
    return {
      status: 200,
      text: JSON.stringify(raw),
      arrayBuffer: new ArrayBuffer(0),
      headers: {},
    };
  });
  const ratedWork = await ratingClient.details(work);
  const ratedEdition = parseOpenEdition(
    fixture("openlibrary-edition"),
    ratedWork,
  );
  const ratingProps: Record<string, unknown> = {};
  applyMetadata(
    ratingProps,
    previewMetadata(ratingProps, ratedEdition),
    ratedEdition,
    undefined,
  );
  assert.equal(bookCatalogRating(ratingProps)?.scope, "work");
  assert.equal(bookCatalogRating(ratingProps)?.count, 432);
  assert.equal(
    object(object(ratingProps["metadata-field-sources"])["catalog-rating"]).id,
    work.id,
  );
  assert.ok(requestedRatings.some((url) => url.endsWith("/ratings.json")));
  const noRatingClient = new CatalogClient(async (url) => ({
    status: url.endsWith("/ratings.json") ? 503 : 200,
    text: JSON.stringify({ key: `/works/${work.id}` }),
    arrayBuffer: new ArrayBuffer(0),
    headers: {},
  }));
  assert.equal(
    (await noRatingClient.details(work)).fields["catalog-rating"],
    undefined,
  );
  count++;
  console.log(
    "PASS Open Library work ratings survive edition selection with work provenance; optional failures preserve metadata",
  );
  const searchCalls: string[] = [];
  const articleClient = new CatalogClient(async (url) => {
    searchCalls.push(url);
    const stripped =
      new URL(url).searchParams.get("q") === "Last Argument of Kings";
    return {
      status: 200,
      text: JSON.stringify({
        docs: stripped
          ? [
              {
                key: "/works/OL8400952W",
                title: "Last Argument of Kings",
                author_name: ["Joe Abercrombie"],
                cover_i: 6901175,
              },
              {
                key: "/works/OL19917208W",
                title: "First Law Trilogy Boxed Set",
              },
            ]
          : [
              {
                key: "/works/OL19917208W",
                title: "First Law Trilogy Boxed Set",
              },
            ],
      }),
      arrayBuffer: new ArrayBuffer(0),
      headers: {},
    };
  });
  const foundArticle = await articleClient.search(
    "openlibrary",
    "The Last Argument of Kings",
  );
  assert.equal(searchCalls.length, 2);
  assert.equal(foundArticle[0].id, "OL8400952W");
  assert.equal(foundArticle.filter((c) => c.id === "OL19917208W").length, 1);
  count++;
  console.log(
    "PASS English article fallback finds Last Argument of Kings and deduplicates by identity",
  );
  searchCalls.length = 0;
  await articleClient.search("openlibrary", "Last Argument of Kings");
  assert.equal(searchCalls.length, 1);
  count++;
  console.log(
    "PASS Queries without an initial article do not trigger extra searches",
  );
  const genreCalls: string[] = [];
  const genreTransport =
    (wrongType = false) =>
    async (url: string) => {
      genreCalls.push(url);
      const data = url.includes("/books/")
        ? {
            key: "/books/OL1M",
            title: "Last Argument of Kings",
            description: "Edition synopsis",
            works: [{ key: "/works/OL8400952W" }],
          }
        : url.includes("/works/")
          ? {
              ...object(fixture("openlibrary-genre-work")),
              genres: ["/tags/OL169T", "https://evil.test/tag"],
            }
          : {
              ...object(fixture("openlibrary-genre-tag")),
              name: wrongType ? "Character" : "Fantasy",
              tag_type: wrongType ? "person" : "genre",
            };
      return {
        status: 200,
        text: JSON.stringify(data),
        arrayBuffer: new ArrayBuffer(0),
        headers: {},
      };
    };
  const genreClient = new CatalogClient(genreTransport());
  const exactGenreEdition = await genreClient.details({
    ...edition,
    id: "OL1M",
    workId: undefined,
    authors: ["Joe Abercrombie"],
    fields: {},
  });
  assert.deepEqual(exactGenreEdition.fields.genre, ["Fantasy"]);
  assert.equal(genreCalls.length, 4);
  assert.ok(genreCalls.every(permittedCatalogURL));
  const genreProperties: Record<string, unknown> = {};
  applyMetadata(
    genreProperties,
    previewMetadata(genreProperties, exactGenreEdition),
    exactGenreEdition,
    undefined,
  );
  assert.equal(
    object(object(genreProperties["metadata-field-sources"]).genre).scope,
    "work",
  );
  assert.equal(
    object(object(genreProperties["metadata-field-sources"]).genre).id,
    "OL8400952W",
  );
  count++;
  console.log(
    "PASS Canonical genre tags reach edition metadata with work-level attribution",
  );
  const wrongTagClient = new CatalogClient(genreTransport(true));
  const fallbackGenreEdition = await wrongTagClient.details({
    ...edition,
    id: "OL1M",
    workId: undefined,
    authors: ["Joe Abercrombie"],
    fields: {},
  });
  assert.deepEqual(fallbackGenreEdition.fields.genre, ["Fantasy", "Fiction"]);
  count++;
  console.log(
    "PASS Non-genre tags and arbitrary subjects are excluded; known subject synonyms remain usable",
  );
  const editionRequests: string[] = [];
  const exactClient = new CatalogClient(async (url) => {
    editionRequests.push(url);
    const value = url.includes("/books/")
      ? {
          key: "/books/OL7353617M",
          title: "Fantastic Mr. Fox",
          authors: [{ key: "/authors/OL34184A" }],
          works: [{ key: "/works/OL45804W" }],
          publish_date: "1988",
        }
      : url.includes("/works/")
        ? {
            key: "/works/OL45804W",
            description: { value: "A public work synopsis." },
          }
        : { key: "/authors/OL34184A", name: "Roald Dahl" };
    return {
      status: 200,
      text: JSON.stringify(value),
      arrayBuffer: new ArrayBuffer(0),
      headers: {},
    };
  });
  const knownEdition = {
    ...edition,
    id: "OL7353617M",
    workId: undefined,
    authors: [],
    fields: {},
  };
  const enriched = await exactClient.details(knownEdition);
  assert.deepEqual(enriched.fields.author, ["Roald Dahl"]);
  assert.equal(enriched.fields.description, "A public work synopsis.");
  assert.ok(editionRequests.every(permittedCatalogURL));
  count++;
  console.log(
    "PASS Exact edition author references and work synopsis are fetched as metadata only",
  );
  const wrongAuthor = new CatalogClient(async (url) => ({
    status: 200,
    text: JSON.stringify(
      url.includes("/books/")
        ? {
            key: "/books/OL7353617M",
            title: "Book",
            description: "Synopsis",
            authors: [{ key: "/authors/OL34184A" }],
          }
        : { key: "/authors/OL999A", name: "Wrong" },
    ),
    arrayBuffer: new ArrayBuffer(0),
    headers: {},
  }));
  await assert.rejects(
    () => wrongAuthor.details(knownEdition),
    /Author identity changed/,
  );
  count++;
  console.log(
    "PASS A mismatched author response cannot fill bibliographic metadata",
  );

  let requested = "";
  const client = new CatalogClient(async (url) => {
    requested = url;
    return {
      status: 200,
      text: JSON.stringify(fixture("openlibrary-search")),
      arrayBuffer: new ArrayBuffer(0),
      headers: {},
    };
  });
  await client.search("openlibrary", "978-0-14-143951-8");
  assert.ok(requested.includes("isbn=9780141439518"));
  count++;
  console.log("PASS ISBN search uses ISBN field");
  let calls = 0;
  const blocked = new CatalogClient(async () => {
    calls++;
    throw new Error("should never be called");
  });
  await assert.rejects(() =>
    blocked.cover("https://cdn.litres.ru/pub/t/1.pdf"),
  );
  assert.equal(calls, 0);
  count++;
  console.log(
    "PASS Forbidden download instrumentation blocks transport before request",
  );
  const failed = new CatalogClient(async () => {
    throw new Error("token=secret");
  });
  await assert.rejects(
    () => failed.search("openlibrary", "example"),
    (e) => e instanceof Error && !e.message.includes("secret"),
  );
  count++;
  console.log("PASS Provider errors do not expose transport secrets");
  let imageCalls = 0;
  const imageClient = new CatalogClient(async () => {
    imageCalls++;
    const bytes = new Uint8Array(32);
    bytes.set([255, 216, 255]);
    return { status: 200, text: "", arrayBuffer: bytes.buffer, headers: {} };
  });
  const first = await imageClient.cover(
    "https://cdn.litres.ru/pub/c/cover/119466.jpg",
  );
  new Uint8Array(first.data)[0] = 0;
  const approved = await imageClient.cover(
    "https://cdn.litres.ru/pub/c/cover/119466.jpg",
  );
  assert.equal(imageCalls, 1);
  assert.equal(new Uint8Array(approved.data)[0], 255);
  count++;
  console.log(
    "PASS Cover apply reuses the validated preview bytes with bounded cache",
  );
  const timedOut = new CatalogClient(() => new Promise(() => {}), 5);
  await assert.rejects(
    () => timedOut.search("litres", "test"),
    /connection failed/,
  );
  count++;
  console.log(
    "PASS A stalled provider request fails within the timeout without note mutation",
  );
  console.log(`${count} metadata tests passed`);
}
void asyncTests().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
