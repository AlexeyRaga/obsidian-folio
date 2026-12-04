import * as assert from "node:assert/strict";
import { App, TFile, stringifyYaml } from "obsidian";
import { Properties, readBook } from "../src/books";
import { Candidate, previewMetadata } from "../src/metadata/catalog";
import { CatalogClient } from "../src/metadata/client";
import { BOOK_IDENTITY_FIELDS } from "../src/metadata/identity";
import { MetadataRepository } from "../src/metadata/repository";

const candidate = (id = "OL1M"): Candidate => ({
  provider: "openlibrary",
  scope: "edition",
  id,
  url: `https://openlibrary.org/books/${id}`,
  title: "Book",
  authors: ["Author"],
  coverUrls: ["https://covers.openlibrary.org/b/id/1-L.jpg"],
  fields: { title: "Book", author: ["Author"] },
});
interface Note {
  file: TFile;
  p: Properties;
  body: string;
}
function fixture() {
  const notes = new Map<string, Note>();
  const folders = new Set(["Books", "Books/Library", "Books/Covers"]);
  const binaries = new Map<string, TFile>();
  let writes = 0,
    coverRequests = 0;
  let onCover = () => {};
  let beforeWrite = () => {};
  const file = (path: string) => Object.assign(new TFile(), { path });
  const add = (path: string, p: Properties): Note => {
    const note = {
      file: file(path),
      p: structuredClone(p),
      body: "Personal [[link]]\n",
    };
    notes.set(path, note);
    return note;
  };
  const app = {
    vault: {
      getAbstractFileByPath: (path: string) =>
        notes.get(path)?.file ??
        binaries.get(path) ??
        (folders.has(path) ? {} : null),
      getMarkdownFiles: () => [...notes.values()].map((n) => n.file),
      read: async (f: TFile) => {
        const n = notes.get(f.path)!;
        return `---\n${stringifyYaml(n.p)}---\n${n.body}`;
      },
      createFolder: async (path: string) => {
        folders.add(path);
      },
      createBinary: async (path: string) => {
        const f = file(path);
        binaries.set(path, f);
        return f;
      },
      create: async (path: string, content: string) => {
        assert.ok(!notes.has(path));
        // The Obsidian stub emits JSON values per YAML property.
        const p = Object.fromEntries(
          content
            .split("---")[1]
            .trim()
            .split("\n")
            .map((line) => {
              const at = line.indexOf(":");
              return [line.slice(0, at), JSON.parse(line.slice(at + 1))];
            }),
        );
        return add(path, p).file;
      },
    },
    // Deliberately never publish newly created metadata.
    metadataCache: { getFileCache: () => undefined },
    fileManager: {
      processFrontMatter: async (f: TFile, update: (p: Properties) => void) => {
        beforeWrite();
        const n = notes.get(f.path)!;
        assert.equal(n.file, f);
        const p = structuredClone(n.p);
        update(p);
        n.p = p;
        writes++;
      },
    },
  } as unknown as App;
  const client = new CatalogClient(async () => {
    coverRequests++;
    onCover();
    const data = new Uint8Array([255, 216, 255, ...Array(29).fill(0)]).buffer;
    return { status: 200, text: "", arrayBuffer: data, headers: {} };
  });
  return {
    app,
    notes,
    add,
    repo: new MetadataRepository(app, client, () => "Books/Library"),
    get writes() {
      return writes;
    },
    get coverRequests() {
      return coverRequests;
    },
    set onCover(fn: () => void) {
      onCover = fn;
    },
    set beforeWrite(fn: () => void) {
      beforeWrite = fn;
    },
  };
}
let passed = 0;
async function test(name: string, run: () => Promise<void>) {
  await run();
  passed++;
  console.log("PASS " + name);
}
async function main() {
  await test("Every source/work/edition identity is checked in the frontmatter transaction", async () => {
    for (const key of BOOK_IDENTITY_FIELDS) {
      for (const initial of [undefined, "previous"]) {
        const f = fixture(),
          c = candidate();
        const note = f.add("Books/Library/Manual.md", {
          type: "book",
          title: "Manual",
          ...(initial ? { [key]: initial } : {}),
        });
        const snapshot = structuredClone(note.p);
        f.beforeWrite = () => {
          note.p[key] = "replacement";
        };
        await assert.rejects(
          f.repo.apply(
            c,
            previewMetadata(snapshot, c),
            snapshot,
            readBook(note.file.path, snapshot),
          ),
          /identity changed/,
        );
        assert.equal(f.writes, 0);
        assert.equal(note.p.author, undefined);
      }
    }
  });
  await test("Removing a saved identity also invalidates a preview", async () => {
    const f = fixture(),
      c = candidate();
    const note = f.add("Books/Library/Manual.md", {
      type: "book",
      "openlibrary-edition-id": "OL2M",
    });
    const snapshot = structuredClone(note.p);
    f.beforeWrite = () => {
      delete note.p["openlibrary-edition-id"];
    };
    await assert.rejects(
      f.repo.apply(
        c,
        previewMetadata(snapshot, c),
        snapshot,
        readBook(note.file.path, snapshot),
      ),
      /identity changed/,
    );
    assert.equal(f.writes, 0);
  });
  await test("Source rebinding during cover retrieval cannot update the note", async () => {
    const f = fixture(),
      c = candidate();
    const note = f.add("Books/Library/Manual.md", {
      type: "book",
      "remarkable-uuid": "source",
    });
    const snapshot = structuredClone(note.p);
    f.onCover = () => {
      note.p["remarkable-uuid"] = "other";
    };
    await assert.rejects(
      f.repo.apply(
        c,
        [],
        snapshot,
        readBook(note.file.path, snapshot),
        c.coverUrls[0],
      ),
      /identity changed/,
    );
    assert.equal(f.writes, 0);
    assert.equal(note.p.cover, undefined);
  });
  await test("Replacing a file at the same path during retrieval cannot receive the old preview", async () => {
    const f = fixture(),
      c = candidate();
    const note = f.add("Books/Library/Manual.md", { type: "book" });
    const snapshot = structuredClone(note.p);
    f.onCover = () => {
      f.add(note.file.path, snapshot);
    };
    await assert.rejects(
      f.repo.apply(
        c,
        [],
        snapshot,
        readBook(note.file.path, snapshot),
        c.coverUrls[0],
      ),
      /no longer exists/,
    );
    assert.equal(f.writes, 0);
  });
  await test("Unrelated manual state and note body survive a valid metadata apply", async () => {
    const f = fixture(),
      c = candidate();
    const note = f.add("Books/Library/Manual.md", {
      type: "book",
      title: "Manual",
      "remarkable-uuid": "source",
      "openlibrary-edition-id": "OL2M",
    });
    const snapshot = structuredClone(note.p);
    f.beforeWrite = () => {
      note.p.status = "Paused";
      note.p.custom = "keep";
    };
    await f.repo.apply(
      c,
      previewMetadata(snapshot, c),
      snapshot,
      readBook(note.file.path, snapshot),
    );
    assert.deepEqual(note.p.author, ["Author"]);
    assert.equal(note.p.status, "Paused");
    assert.equal(note.p.custom, "keep");
    assert.equal(note.p.title, "Manual");
    assert.equal(note.body, "Personal [[link]]\n");
    assert.equal(note.p["openlibrary-edition-id"], c.id);
  });
  await test("Queued requests capture nested preview values before callers can mutate them", async () => {
    const f = fixture(),
      c = candidate();
    const changes = previewMetadata({}, c);
    const pending = f.repo.apply(c, changes, {});
    (c.fields.author as string[]).push("Unreviewed");
    changes[0].after = "Unreviewed title";
    await pending;
    const p = [...f.notes.values()][0].p;
    assert.equal(p.title, "Book");
    assert.deepEqual(p.author, ["Author"]);
  });
  await test("Managed filename failure reports the saved metadata and actual path", async () => {
    const f = fixture();
    const path = "Books/Library/Old.md";
    const c = candidate();
    const note = f.add(path, {
      type: "book",
      title: "Old",
      "folio-managed-title": "Old",
      "folio-managed-filename": "Old.md",
    });
    let renameAttempts = 0;
    f.app.fileManager.renameFile = async () => {
      renameAttempts++;
      throw new Error("Synthetic rename failure");
    };
    const snapshot = structuredClone(note.p);
    const changes = previewMetadata(snapshot, c).map((change) => ({
      ...change,
      selected: true,
    }));
    assert.deepEqual(
      await f.repo.apply(c, changes, snapshot, readBook(path, snapshot)),
      { path, filenameUpdateFailed: true },
    );
    assert.equal(renameAttempts, 1);
    assert.equal(f.writes, 1);
    assert.equal(note.p.title, "Book");
    assert.equal(note.p["folio-managed-filename"], "Old.md");
  });
  await test("Queued Add requests cannot duplicate an edition before metadata cache publication", async () => {
    const f = fixture(),
      c = candidate();
    const results = await Promise.allSettled([
      f.repo.apply(c, previewMetadata({}, c), {}),
      f.repo.apply(c, previewMetadata({}, c), {}),
    ]);
    assert.equal(results[0].status, "fulfilled");
    assert.equal(results[1].status, "rejected");
    if (results[1].status === "rejected")
      assert.match(String(results[1].reason), /already in your library/);
    assert.equal(f.notes.size, 1);
  });
  await test("Duplicate rejection precedes cover download and uses authoritative identity", async () => {
    const f = fixture(),
      c = candidate();
    const note = f.add("Books/Library/Existing.md", {
      type: "book",
      "openlibrary-edition-id": c.id,
    });
    await assert.rejects(
      f.repo.apply(c, [], {}, undefined, c.coverUrls[0]),
      /already in your library/,
    );
    assert.equal(f.coverRequests, 0);
    // A manual identity edit takes effect without waiting for a cache refresh.
    note.p["openlibrary-edition-id"] = "OL2M";
    await f.repo.apply(c, [], {});
    assert.equal(f.notes.size, 2);
  });
  await test("Separate editions of one work remain independently addable", async () => {
    const f = fixture();
    for (const id of ["OL1M", "OL2M"]) {
      const c = { ...candidate(id), workId: "OL1W" };
      await f.repo.apply(c, previewMetadata({}, c), {});
    }
    assert.equal(f.notes.size, 2);
  });
  console.log(`${passed} metadata repository tests passed`);
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
