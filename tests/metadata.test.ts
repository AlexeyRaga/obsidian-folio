import * as assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyMetadata,
  flightText,
  genres,
  isAudio,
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
const ru = parseLitresDetail(
  html,
  litresSearch.find((c) => c.id === "119466")!,
);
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
  assert.equal(ru.fields.series, "Дозоры");
  assert.equal(ru.fields["position-in-series"], 1);
  assert.equal(ru.fields.language, "ru");
  assert.equal(ru.fields.published, "2010");
  assert.equal(ru.fields["written-year"], 1998);
  assert.equal(ru.fields["catalog-pages"], 410);
  assert.deepEqual(ru.fields.author, ["Сергей Лукьяненко"]);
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
async function asyncTests() {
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
