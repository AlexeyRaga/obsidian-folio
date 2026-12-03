import * as assert from "node:assert/strict";
import { TFile } from "obsidian";
import { readBook } from "../src/books";
import { SeriesEdit, validateSeries } from "../src/metadata/series-editor";
import { previewMetadata } from "../src/metadata/catalog";
import { seriesIdentity } from "../src/series";
function fixture() {
  const p: any = {
    type: "book",
    title: "Fixture",
    series: "Cycle",
    "position-in-series": 2,
    status: "Paused",
    rating: 4,
    cover: "[[cover.png]]",
    custom: "keep",
    "remarkable-uuid": "source",
    "metadata-field-sources": {
      series: {
        provider: "litres",
        identities: [{ name: "Cycle", provider: "litres", id: "123" }],
      },
      genre: { provider: "manual" },
    },
  };
  const file = Object.assign(new TFile(), { path: "Synthetic/book.md" });
  let currentFile: any = file;
  const app: any = {
    vault: { getAbstractFileByPath: () => currentFile },
    fileManager: {
      processFrontMatter: async (_: unknown, fn: (p: any) => void) => fn(p),
    },
  };
  const book = readBook(file.path, p)!;
  const edit = new SeriesEdit(app, book);
  return { p, file, edit, setFile: (f: any) => (currentFile = f) };
}
let passed = 0;
async function test(name: string, run: () => void | Promise<void>) {
  await run();
  passed++;
  console.log("PASS " + name);
}
async function main() {
  await test("Series editor validates names, duplicates and optional book numbers", () => {
    assert.deepEqual(
      validateSeries([
        { name: " Cycle ", position: 0.5 },
        { name: "Collection" },
      ]),
      [{ name: "Cycle", position: 0.5 }, { name: "Collection" }],
    );
    for (const entries of [
      [{ name: " " }],
      [{ name: "A" }, { name: "a" }],
      [{ name: "A", position: -1 }],
      [{ name: "A", position: NaN }],
    ])
      assert.throws(() => validateSeries(entries));
  });
  await test("Manual series save preserves unrelated data and keeps valid source identity", async () => {
    const f = fixture();
    await f.edit.save([
      { name: "Cycle", position: 3 },
      { name: "Manual shelf" },
    ]);
    assert.equal(f.p["position-in-series"], undefined);
    assert.equal(f.p.status, "Paused");
    assert.equal(f.p.rating, 4);
    assert.equal(f.p.custom, "keep");
    assert.equal(f.p.cover, "[[cover.png]]");
    assert.equal(f.p["metadata-field-sources"].genre.provider, "manual");
    assert.equal(f.p["metadata-field-sources"].series.provider, "manual");
    assert.equal(
      seriesIdentity(readBook(f.file.path, f.p)!, "Cycle"),
      "litres:123",
    );
  });
  await test("Concurrent series/position/provenance changes reject before mutation", async () => {
    for (const change of [
      (p: any) => (p.series = "Other"),
      (p: any) => (p["position-in-series"] = 3),
      (p: any) => (p["metadata-field-sources"].series = { provider: "manual" }),
    ]) {
      const f = fixture();
      change(f.p);
      const before = JSON.stringify(f.p);
      await assert.rejects(f.edit.save([{ name: "New" }]));
      assert.equal(JSON.stringify(f.p), before);
    }
  });
  await test("File replacement and source rebinding cannot receive a stale series save", async () => {
    const f = fixture();
    f.setFile(Object.assign(new TFile(), { path: f.file.path }));
    await assert.rejects(f.edit.save([]));
    const g = fixture();
    g.p["remarkable-uuid"] = "different";
    await assert.rejects(g.edit.save([]));
    assert.equal(g.p.series, "Cycle");
  });
  await test("Removing all series stays manual and is never automatically refilled", async () => {
    const f = fixture();
    await f.edit.save([]);
    assert.deepEqual(f.p.series, []);
    const changes = previewMetadata(f.p, {
      provider: "litres",
      id: "1",
      url: "https://www.litres.ru/book/example/book-1/",
      title: "Fixture",
      authors: [],
      scope: "edition",
      coverUrls: [],
      fields: { series: [{ name: "Cycle", position: 2 }] },
    });
    assert.equal(changes.find((c) => c.key === "series")!.selected, false);
  });
  await test("Unrelated concurrent metadata survives and renamed series lose obsolete IDs", async () => {
    const f = fixture();
    f.p.publisher = "Manual publisher";
    await f.edit.save([{ name: "Renamed" }]);
    assert.equal(f.p.publisher, "Manual publisher");
    assert.equal(f.p["metadata-field-sources"].series.identities, undefined);
  });
  const catalog = {
    provider: "litres" as const,
    id: "456",
    url: "https://www.litres.ru/book/writer/book-456/",
    title: "Fixture",
    authors: [],
    scope: "edition" as const,
    coverUrls: [],
    fields: {
      series: [{ name: "New cycle", position: 0.5 }],
      "metadata-series-identities": [
        { name: "New cycle", provider: "litres", id: "999" },
      ],
    },
  };
  const target = { name: "New cycle", provider: "litres" as const, id: "999" };
  await test("Catalog series attachment appends membership and provenance without overwriting manual data", async () => {
    const f = fixture();
    f.p["litres-edition-id"] = "456";
    const edit = new SeriesEdit(
      (f.edit as any).app,
      readBook(f.file.path, f.p)!,
    );
    f.p.publisher = "Concurrent manual edit";
    await edit.addFromCatalog(catalog, target);
    assert.deepEqual(f.p.series, [
      { name: "Cycle", position: 2 },
      { name: "New cycle", position: 0.5 },
    ]);
    assert.equal(
      seriesIdentity(readBook(f.file.path, f.p)!, "New cycle"),
      "litres:999",
    );
    assert.equal(
      seriesIdentity(readBook(f.file.path, f.p)!, "Cycle"),
      "litres:123",
    );
    assert.equal(f.p.publisher, "Concurrent manual edit");
    assert.equal(f.p.status, "Paused");
    assert.equal(f.p.cover, "[[cover.png]]");
    const again = new SeriesEdit(
      (f.edit as any).app,
      readBook(f.file.path, f.p)!,
    );
    const before = JSON.stringify(f.p);
    await again.addFromCatalog(catalog, target);
    assert.equal(JSON.stringify(f.p), before);
  });
  await test("Catalog series attachment rejects wrong books, unconfirmed membership and concurrent series changes", async () => {
    const f = fixture();
    f.p["litres-edition-id"] = "456";
    const edit = new SeriesEdit(
      (f.edit as any).app,
      readBook(f.file.path, f.p)!,
    );
    const before = JSON.stringify(f.p);
    await assert.rejects(
      edit.addFromCatalog({ ...catalog, id: "other" }, target),
    );
    await assert.rejects(
      edit.addFromCatalog({ ...catalog, fields: {} }, target),
    );
    assert.equal(JSON.stringify(f.p), before);
    f.p.series = "Changed";
    await assert.rejects(edit.addFromCatalog(catalog, target));
    assert.equal(f.p.series, "Changed");
  });
  await test("Open Library work discovery attaches an existing edition without inventing catalog series IDs or positions", async () => {
    const f = fixture();
    f.p["openlibrary-work-id"] = "OL123W";
    f.p["openlibrary-edition-id"] = "OL456M";
    const edit = new SeriesEdit(
      (f.edit as any).app,
      readBook(f.file.path, f.p)!,
    );
    await edit.addFromCatalog(
      {
        provider: "openlibrary",
        id: "OL123W",
        workId: "OL123W",
        url: "https://openlibrary.org/works/OL123W",
        title: "Fixture",
        authors: [],
        scope: "work",
        coverUrls: [],
        fields: {},
      },
      { provider: "openlibrary", name: "Selected OL cycle" },
    );
    assert.deepEqual(f.p.series, [
      { name: "Cycle", position: 2 },
      { name: "Selected OL cycle" },
    ]);
    assert.equal(f.p["openlibrary-edition-id"], "OL456M");
    assert.equal(f.p["openlibrary-work-id"], "OL123W");
    assert.equal(f.p["metadata-field-sources"].series.identities.length, 1);
    assert.equal(f.p.status, "Paused");
  });
  console.log(`${passed} series editor tests passed`);
}
void main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
