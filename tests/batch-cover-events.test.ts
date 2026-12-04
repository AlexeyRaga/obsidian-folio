import * as assert from "node:assert/strict";
import { BatchCoversModal } from "../src/ui/batch-covers";
import { readBook } from "../src/books";
import { applyMetadata } from "../src/metadata/catalog";

function fixture(properties: Record<string, unknown>[] = [{}]) {
  let books = properties.map(
    (p, i) =>
      readBook(`Synthetic/book-${i}.md`, {
        type: "book",
        title: "Synthetic",
        ...p,
      })!,
  );
  const files = new Map(
    books.map((b) => [b.path, { path: b.path, stat: { size: 1 } }]),
  );
  const metadataListeners = new Set<() => void>();
  const vaultListeners = new Map<string, Set<() => void>>();
  const app = {
    vault: {
      getAbstractFileByPath: (path: string) => files.get(path),
      on: (event: string, callback: () => void) => {
        const callbacks = vaultListeners.get(event) ?? new Set();
        callbacks.add(callback);
        vaultListeners.set(event, callbacks);
        return { event, callback };
      },
      offref: ({ event, callback }: { event: string; callback: () => void }) =>
        vaultListeners.get(event)?.delete(callback),
    },
    metadataCache: {
      getFirstLinkpathDest: (link: string) => files.get(link) ?? null,
      on: (_: string, callback: () => void) => {
        metadataListeners.add(callback);
        return callback;
      },
      offref: (callback: () => void) => metadataListeners.delete(callback),
    },
  };
  const writes: any[] = [];
  const client: any = {
    cover: async () => {
      throw new Error("Unexpected image request");
    },
  };
  const repository = {
    apply: async (
      candidate: any,
      changes: any,
      snapshot: any,
      book: any,
      coverURL?: string,
    ) => {
      writes.push({ candidate, changes, snapshot, book, coverURL });
      const current = books.find((b) => b.path === book.path)!;
      applyMetadata(
        current.properties,
        changes,
        candidate,
        snapshot["metadata-field-sources"],
      );
      return { path: book.path };
    },
  };
  const modal: any = new BatchCoversModal(
    app as any,
    books,
    client,
    repository as any,
    () => books,
    () => {},
    () => {},
  );
  const initialFilter = modal.filter;
  modal.filter = "all";
  let visible = -1;
  modal.render = () => {
    visible = modal.filteredRows().length;
  };
  return {
    modal,
    initialFilter,
    files,
    client,
    writes,
    metadataListeners,
    vaultListeners,
    get books() {
      return books;
    },
    set books(value) {
      books = value;
    },
    get visible() {
      return visible;
    },
    notify: () => {
      for (const fn of metadataListeners) fn();
    },
    notifyFile: (event: string) => {
      for (const fn of vaultListeners.get(event) ?? []) fn();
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
  await test("Delayed metadata update removes a saved cover; reopening does not leak event subscriptions", () => {
    const f = fixture();
    f.modal.withoutCovers = true;
    f.modal.onOpen();
    assert.equal(f.visible, 1);
    f.books[0].properties.cover = "[[Books/Covers/synthetic.jpg]]";
    f.files.set("Books/Covers/synthetic.jpg", {
      path: "Books/Covers/synthetic.jpg",
      stat: { size: 32 },
    });
    f.notify();
    assert.equal(f.visible, 0);
    assert.equal(f.modal.rows[0].state, "Applied");
    f.modal.onClose();
    assert.equal(f.metadataListeners.size, 0);
    assert.ok([...f.vaultListeners.values()].every((set) => !set.size));
    f.modal.onOpen();
    f.modal.onOpen();
    assert.equal(f.metadataListeners.size, 1);
    assert.equal(f.visible, 0);
    f.modal.onClose();
  });
  await test("Applied state never hides a missing file; deleting an existing cover makes it visible immediately", () => {
    const f = fixture([{ cover: "[[Books/Covers/missing.jpg]]" }]);
    f.modal.withoutCovers = true;
    f.modal.rows[0].state = "Applied";
    f.modal.onOpen();
    assert.equal(f.visible, 1);
    f.files.set("Books/Covers/missing.jpg", {
      path: "Books/Covers/missing.jpg",
      stat: { size: 32 },
    });
    f.notifyFile("create");
    assert.equal(f.visible, 0);
    f.files.delete("Books/Covers/missing.jpg");
    f.notifyFile("delete");
    assert.equal(f.visible, 1);
    f.modal.onClose();
  });
  await test("Queue and proposals survive source-card renames while the modal is closed", () => {
    const f = fixture([{ "remarkable-uuid": "source-a" }]);
    f.modal.onOpen();
    const row = f.modal.rows[0],
      proposal = { sentinel: true };
    row.proposal = proposal;
    row.selected = true;
    f.modal.onClose();
    f.books = [{ ...f.books[0], path: "Synthetic/Readable book.md" }];
    f.modal.withoutCovers = true;
    f.modal.onOpen();
    assert.equal(f.visible, 1);
    assert.equal(f.modal.rows[0], row);
    assert.equal(row.proposal, proposal);
    assert.equal(row.book.path, "Synthetic/Readable book.md");
    assert.equal(row.selected, true);
    f.modal.onClose();
  });
  await test("Local notes retain queue identity through rename using the same vault file, without catalog-ID merging", () => {
    const f = fixture([
      { "openlibrary-edition-id": "OL1M" },
      { "openlibrary-edition-id": "OL1M" },
    ]);
    f.modal.onOpen();
    const row = f.modal.rows[0];
    row.candidate = { id: "chosen" };
    f.modal.onClose();
    const before = f.books[0].path,
      file = f.files.get(before)!;
    file.path = "Synthetic/My book.md";
    f.files.delete(before);
    f.files.set(file.path, file);
    f.books = [{ ...f.books[0], path: file.path }, f.books[1]];
    f.modal.onOpen();
    assert.equal(f.modal.rows.length, 2);
    assert.equal(f.modal.rows[0], row);
    assert.equal(row.candidate.id, "chosen");
    assert.notEqual(f.modal.rows[0].key, f.modal.rows[1].key);
    f.modal.onClose();
  });
  await test("Reopening refreshes additions/removals and never merges equal titles or duplicate source UUIDs", () => {
    const f = fixture([
      { "remarkable-uuid": "duplicate" },
      { "remarkable-uuid": "duplicate" },
    ]);
    f.modal.onOpen();
    assert.equal(f.modal.rows.length, 2);
    assert.notEqual(f.modal.rows[0].key, f.modal.rows[1].key);
    f.modal.onClose();
    f.books = [
      f.books[1],
      readBook("Synthetic/new.md", { type: "book", title: "Synthetic" })!,
    ];
    f.modal.onOpen();
    assert.deepEqual(
      f.modal.rows.map((r: any) => r.book.path),
      ["Synthetic/book-1.md", "Synthetic/new.md"],
    );
    f.modal.onClose();
  });
  await test("Missing details filter includes covered incomplete books without requiring optional series", () => {
    const f = fixture([
      { author: ["Author"], published: "2001", description: "Synopsis" },
      { author: ["Author"], published: "2001", cover: "[[manual.jpg]]" },
    ]);
    f.modal.filter = "missing-details";
    f.modal.onOpen();
    assert.equal(f.visible, 1);
    assert.equal(f.modal.filteredRows()[0].book.path, "Synthetic/book-1.md");
    f.modal.onClose();
  });
  await test("One update fills details from a saved edition while preserving the existing cover", async () => {
    const f = fixture([
      {
        title: "Source",
        "remarkable-name": "Source",
        cover: "[[manual.jpg]]",
        "litres-edition-id": "1",
        "metadata-url": "https://www.litres.ru/book/example/book-1/",
        status: "Paused",
        rating: 4.5,
        custom: "keep",
      },
    ]);
    f.files.set("manual.jpg", { path: "manual.jpg", stat: { size: 20 } });
    f.client.details = async (c: any) => ({
      ...c,
      title: "Catalog",
      authors: ["Author"],
      fields: { title: "Catalog", author: ["Author"], description: "Synopsis" },
      coverUrls: ["https://cdn.litres.ru/pub/c/cover/1.jpg"],
    });
    f.modal.onOpen();
    await f.modal.search();
    assert.equal(f.writes.length, 1);
    assert.equal(f.writes[0].coverURL, undefined);
    assert.equal(f.books[0].properties.cover, "[[manual.jpg]]");
    assert.equal(f.books[0].properties.description, "Synopsis");
    assert.equal(f.books[0].properties.title, "Catalog");
    assert.equal(f.books[0].properties.status, "Paused");
    assert.equal(f.books[0].properties.rating, 4.5);
    assert.equal(f.books[0].properties.custom, "keep");
    f.modal.onClose();
  });
  await test("Unknown broken/manual cover is included but is never automatically replaced", async () => {
    const f = fixture([{ cover: "[[missing-manual.jpg]]" }]);
    f.modal.withoutCovers = true;
    f.modal.onOpen();
    await f.modal.search();
    assert.equal(f.visible, 1);
    assert.equal(f.writes.length, 0);
    assert.match(f.modal.rows[0].state, /Review/);
    f.modal.onClose();
  });
  await test("Removing a duplicate source note preserves the surviving note's pending proposal", () => {
    const f = fixture([
      { "remarkable-uuid": "duplicate" },
      { "remarkable-uuid": "duplicate" },
    ]);
    const row = f.modal.rows[1],
      proposal = { pending: true };
    row.proposal = proposal;
    f.books = [f.books[1]];
    f.modal.onOpen();
    assert.equal(f.modal.rows.length, 1);
    assert.equal(f.modal.rows[0], row);
    assert.equal(row.proposal, proposal);
    f.modal.onClose();
  });
  await test("Rebinding a note to a different source cannot reuse the previous document's proposal", () => {
    const f = fixture([{ "remarkable-uuid": "before" }]);
    const previous = f.modal.rows[0];
    previous.proposal = { pending: true };
    f.books = [
      {
        ...f.books[0],
        properties: { ...f.books[0].properties, "remarkable-uuid": "after" },
      },
    ];
    f.modal.onOpen();
    assert.notEqual(f.modal.rows[0], previous);
    assert.equal(f.modal.rows[0].proposal, undefined);
    f.modal.onClose();
  });
  await test("A confident new match saves its cover and missing metadata in the same update", async () => {
    const f = fixture([{ author: ["Author"], language: "eng" }]);
    const candidate = {
      provider: "openlibrary",
      id: "OL1M",
      scope: "edition",
      title: "Synthetic",
      authors: ["Author"],
      language: "eng",
      format: "Paperback",
      coverUrls: ["https://covers.openlibrary.org/b/id/1-L.jpg"],
      url: "https://openlibrary.org/books/OL1M",
      fields: {
        title: "Synthetic",
        author: ["Author"],
        language: "eng",
        description: "Synopsis",
      },
    };
    f.client.search = async () => [candidate];
    f.client.details = async () => candidate;
    f.modal.onOpen();
    await f.modal.search();
    assert.equal(f.writes.length, 1);
    assert.equal(f.writes[0].coverURL, candidate.coverUrls[0]);
    assert.equal(f.books[0].properties.description, "Synopsis");
    f.modal.onClose();
  });
  await test("An uncertain search match stays available for Review without writing any fields", async () => {
    const f = fixture([{ language: "eng" }]);
    const candidate = {
      provider: "openlibrary",
      id: "OL1M",
      scope: "edition",
      title: "Synthetic",
      authors: ["Author"],
      language: "eng",
      format: "Paperback",
      coverUrls: ["https://covers.openlibrary.org/b/id/1-L.jpg"],
      url: "https://openlibrary.org/books/OL1M",
      fields: {
        title: "Synthetic",
        author: ["Author"],
        description: "Synopsis",
      },
    };
    f.client.search = async () => [candidate];
    f.client.details = async () => candidate;
    f.modal.onOpen();
    await f.modal.search();
    assert.equal(f.writes.length, 0);
    assert.equal(f.modal.rows[0].proposal.confidence, "Needs review");
    assert.equal(f.modal.rows[0].selected, false);
    f.modal.onClose();
  });
  await test("Saved edition identity changes fail before automatic metadata or cover writes", async () => {
    const f = fixture([
      {
        "litres-edition-id": "1",
        "metadata-url": "https://www.litres.ru/book/example/book-1/",
      },
    ]);
    f.client.details = async (c: any) => ({
      ...c,
      id: "2",
      fields: { author: ["Wrong author"] },
    });
    f.modal.onOpen();
    await f.modal.search();
    assert.equal(f.writes.length, 0);
    assert.equal(f.modal.rows[0].state, "Search failed");
    f.modal.onClose();
  });
  await test("Needs attention defaults to unresolved books and hides complete cards", () => {
    const f = fixture([
      {
        author: ["A"],
        published: "2020",
        description: "Complete",
        cover: "cover.png",
      },
      {
        author: ["A"],
        published: "2020",
        description: "Complete",
        cover: "cover.png",
        series: "Legacy cycle",
        "position-in-series": 1,
      },
    ]);
    f.files.set("cover.png", { path: "cover.png", stat: { size: 10 } });
    assert.equal(f.initialFilter, "needs-attention");
    f.modal.filter = "needs-attention";
    assert.equal(f.modal.filteredRows().length, 1);
    assert.equal(f.modal.filteredRows()[0].book.path, "Synthetic/book-1.md");
    f.modal.filter = "all";
    assert.equal(f.modal.filteredRows().length, 2);
  });
  await test("Protected series replacements survive catalog checks and surface in attention", async () => {
    const f = fixture([
      {
        author: ["A"],
        published: "2020",
        description: "Complete",
        cover: "cover.png",
        series: "Cycle",
        "position-in-series": 4,
        "litres-edition-id": "1",
        "metadata-url": "https://www.litres.ru/book/example/book-1/",
      },
    ]);
    f.files.set("cover.png", { path: "cover.png", stat: { size: 10 } });
    f.client.details = async (c: any) => ({
      ...c,
      fields: {
        series: [
          { name: "Cycle", position: 4 },
          { name: "Publisher collection" },
        ],
      },
    });
    f.modal.onOpen();
    await f.modal.search(10, true);
    assert.equal(f.writes.length, 0);
    assert.equal(f.modal.filter, "needs-attention");
    assert.equal(f.modal.rows[0].metadataReview, true);
    assert.match(f.modal.rows[0].state, /Metadata changes available/);
    assert.equal(f.modal.filteredRows().length, 1);
    f.books[0].properties.series = [
      { name: "Cycle", position: 4 },
      { name: "Publisher collection" },
    ];
    delete f.books[0].properties["position-in-series"];
    assert.equal(f.modal.filteredRows().length, 0);
    f.modal.onClose();
  });
  await test("Update all checks complete hidden books and reveals protected changes", async () => {
    const f = fixture([
      {
        author: ["A"],
        published: "2020",
        description: "Complete",
        cover: "cover.png",
        "litres-edition-id": "1",
        "metadata-url": "https://www.litres.ru/book/example/book-1/",
      },
    ]);
    f.files.set("cover.png", { path: "cover.png", stat: { size: 10 } });
    f.modal.filter = "needs-attention";
    assert.equal(f.modal.filteredRows().length, 0);
    f.client.details = async (c: any) => ({
      ...c,
      fields: { description: "Different catalog synopsis" },
    });
    f.modal.onOpen();
    await f.modal.search(10, true);
    assert.equal(f.writes.length, 0);
    assert.equal(f.modal.filteredRows().length, 1);
    assert.equal(f.books[0].properties.description, "Complete");
    f.modal.onClose();
  });
  console.log(`${passed} library-update queue tests passed`);
}
void run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
