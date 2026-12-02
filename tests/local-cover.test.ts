import * as assert from "node:assert/strict";
import { TFile } from "obsidian";
import { readBook } from "../src/books";
import { LocalCoverRepository } from "../src/metadata/local-cover";
const image = () =>
  new Uint8Array([255, 216, 255, ...Array(29).fill(0)]).buffer;
function fixture() {
  const properties: any = {
    type: "book",
    title: "My title",
    status: "Paused",
    rating: 4.5,
    custom: "keep",
    "remarkable-uuid": "source",
    "remarkable-progress": 42,
    "openlibrary-edition-id": "OL1M",
    cover: "[[old.jpg]]",
    "cover-source": "openlibrary",
    "cover-url": "https://old.example/cover.jpg",
    "cover-edition": "OL2M",
    "metadata-field-sources": {
      cover: { provider: "openlibrary", id: "OL2M" },
      author: { provider: "manual" },
    },
  };
  const note = Object.assign(new TFile(), {
    path: "Books/Library/My manual name.md",
  });
  const local = Object.assign(new TFile(), { path: "Pictures/cover.jpg" });
  const files = new Map<string, any>([
    [note.path, note],
    [local.path, local],
    ["Books", {}],
    ["Books/Covers", {}],
  ]);
  const data = new Map<string, ArrayBuffer>([[local.path, image()]]);
  const body = "Personal note [[link]]";
  let binaryWrites = 0,
    propertyWrites = 0;
  const app: any = {
    vault: {
      getAbstractFileByPath: (path: string) => files.get(path),
      readBinary: async (file: TFile) => data.get(file.path)!,
      createFolder: async (path: string) => files.set(path, {}),
      createBinary: async (path: string, bytes: ArrayBuffer) => {
        assert.ok(!files.has(path));
        const file = Object.assign(new TFile(), { path });
        files.set(path, file);
        data.set(path, bytes.slice(0));
        binaryWrites++;
        return file;
      },
    },
    fileManager: {
      processFrontMatter: async (file: TFile, fn: (p: any) => void) => {
        assert.equal(file, note);
        const copy = structuredClone(properties);
        fn(copy);
        Object.assign(properties, copy);
        for (const key of Object.keys(properties))
          if (!(key in copy)) delete properties[key];
        propertyWrites++;
      },
    },
  };
  const book = readBook(note.path, properties)!;
  return {
    properties,
    note,
    local,
    files,
    data,
    book,
    body,
    repo: new LocalCoverRepository(app),
    get binaryWrites() {
      return binaryWrites;
    },
    get propertyWrites() {
      return propertyWrites;
    },
  };
}
let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log("PASS " + name);
}
async function run() {
  await test("A vault image is linked without copying and clears only obsolete cover provenance", async () => {
    const f = fixture(),
      before = structuredClone(f.properties);
    await f.repo.apply(f.book, before, { file: f.local, bytes: image() });
    assert.equal(f.properties.cover, "[[Pictures/cover.jpg]]");
    assert.equal(f.properties["cover-source"], "local");
    assert.ok(!("cover-url" in f.properties));
    assert.ok(!("cover-edition" in f.properties));
    assert.deepEqual(f.properties["metadata-field-sources"].cover, {
      provider: "local",
      path: "Pictures/cover.jpg",
    });
    assert.deepEqual(
      f.properties["metadata-field-sources"].author,
      before["metadata-field-sources"].author,
    );
    for (const key of [
      "title",
      "status",
      "rating",
      "custom",
      "remarkable-uuid",
      "remarkable-progress",
      "openlibrary-edition-id",
    ])
      assert.deepEqual(f.properties[key], before[key]);
    assert.equal(f.body, "Personal note [[link]]");
    assert.equal(f.note.path, f.book.path);
    assert.equal(f.binaryWrites, 0);
  });
  await test("Uploaded covers use immutable local content paths and reuse identical bytes", async () => {
    const f = fixture();
    await f.repo.apply(f.book, structuredClone(f.properties), {
      bytes: image(),
    });
    const path = f.properties.cover;
    assert.match(
      path,
      /^\[\[Books\/Covers\/folio-local-[a-f0-9]{64}\.jpg\]\]$/,
    );
    assert.equal(f.binaryWrites, 1);
    await f.repo.apply(f.book, structuredClone(f.properties), {
      bytes: image(),
    });
    assert.equal(f.properties.cover, path);
    assert.equal(f.binaryWrites, 1);
  });
  await test("PDF, SVG and oversized payloads fail before any vault write", async () => {
    for (const bytes of [
      new TextEncoder().encode("%PDF-1.7 full document payload").buffer,
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
        .buffer,
      new ArrayBuffer(4 * 1024 * 1024 + 1),
    ]) {
      const f = fixture();
      await assert.rejects(() =>
        f.repo.apply(f.book, structuredClone(f.properties), { bytes }),
      );
      assert.equal(f.binaryWrites, 0);
      assert.equal(f.propertyWrites, 0);
    }
  });
  await test("Concurrent cover edits are rejected rather than overwritten", async () => {
    const f = fixture(),
      before = structuredClone(f.properties);
    f.properties.cover = "[[concurrent.jpg]]";
    await assert.rejects(
      () => f.repo.apply(f.book, before, { file: f.local, bytes: image() }),
      /cover changed/,
    );
    assert.equal(f.properties.cover, "[[concurrent.jpg]]");
    assert.equal(f.propertyWrites, 0);
  });
  await test("Unrelated concurrent metadata provenance survives local cover application", async () => {
    const f = fixture(),
      before = structuredClone(f.properties);
    f.properties["metadata-field-sources"].author = {
      provider: "manual",
      custom: "new",
    };
    await f.repo.apply(f.book, before, { file: f.local, bytes: image() });
    assert.deepEqual(f.properties["metadata-field-sources"].author, {
      provider: "manual",
      custom: "new",
    });
  });
  await test("An image modified after preview is rejected", async () => {
    const f = fixture(),
      changed = new Uint8Array(image());
    changed[31] = 1;
    f.data.set(f.local.path, changed.buffer);
    await assert.rejects(
      () =>
        f.repo.apply(f.book, structuredClone(f.properties), {
          file: f.local,
          bytes: image(),
        }),
      /image changed/,
    );
    assert.equal(f.propertyWrites, 0);
  });
  await test("Source rebinding and existing attachment modifications cannot be overwritten", async () => {
    const f = fixture(),
      before = structuredClone(f.properties);
    f.properties["remarkable-uuid"] = "other";
    await assert.rejects(
      () => f.repo.apply(f.book, before, { file: f.local, bytes: image() }),
      /identity changed/,
    );
    assert.equal(f.propertyWrites, 0);
    const g = fixture();
    await g.repo.apply(g.book, structuredClone(g.properties), {
      bytes: image(),
    });
    const path = g.properties.cover.slice(2, -2);
    g.data.set(path, new Uint8Array([1, 2, 3]).buffer);
    await assert.rejects(
      () =>
        g.repo.apply(g.book, structuredClone(g.properties), { bytes: image() }),
      /cover file changed/,
    );
    assert.deepEqual([...new Uint8Array(g.data.get(path)!)], [1, 2, 3]);
    assert.equal(g.binaryWrites, 1);
  });
  await test("Catalog rebinding invalidates local cover previews even when the source UUID stays the same", async () => {
    const f = fixture(),
      before = structuredClone(f.properties);
    f.properties["openlibrary-edition-id"] = "OL3M";
    await assert.rejects(
      f.repo.apply(f.book, before, { file: f.local, bytes: image() }),
      /identity changed/,
    );
    assert.equal(f.propertyWrites, 0);
  });
  console.log(`${passed} local-cover tests passed`);
}
void run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
