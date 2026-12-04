import * as assert from "node:assert/strict";
import {
  bookPath,
  bookStem,
  managedFilename,
  managedTitle,
  renameManagedBook,
} from "../src/book-names";
import {
  catalogLinks,
  enrichmentChanges,
  savedEdition,
} from "../src/metadata/enrichment";
import { plainDescription, parseOpenEdition } from "../src/metadata/catalog";
import { Book } from "../src/books";
let count = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  count++;
  console.log("PASS " + name);
}
async function run() {
  await test("Readable names omit missing facts, sanitize paths, bound UTF-8 length and keep independent copies", () => {
    assert.equal(bookStem({ title: "Дюна" }), "Дюна");
    assert.equal(
      bookStem({ title: "Дюна", published: "1965", author: ["Фрэнк Герберт"] }),
      "Дюна (1965) — Фрэнк Герберт",
    );
    assert.equal(
      bookStem({ title: "../bad/name#^", published: "unknown" }),
      "bad name",
    );
    assert.ok(
      new TextEncoder().encode(bookStem({ title: "К".repeat(300) })).length <=
        190,
    );
    const p = { title: "Same", "remarkable-uuid": "12345678-rest" };
    assert.equal(
      bookPath("Books", p, (path) => path === "Books/Same.md"),
      "Books/Same [12345678].md",
    );
  });
  await test("Only unchanged Jacket-managed or original source titles and filenames are eligible", () => {
    const p = {
      title: "Original",
      "remarkable-name": "Original",
      "remarkable-uuid": "uuid",
    };
    assert.ok(managedTitle(p));
    assert.ok(managedFilename("Books/reMarkable uuid.md", p));
    assert.ok(!managedTitle({ ...p, title: "My title" }));
    assert.ok(!managedFilename("Books/My title.md", p));
    assert.ok(
      managedFilename("Books/Generated.md", {
        "folio-managed-filename": "Generated.md",
      }),
    );
  });
  await test("Saved bibliographic edition wins over a different selected cover; no title guessing", () => {
    const properties = {
      "cover-source": "litres",
      "cover-edition": "123",
      "metadata-field-sources": {
        cover: {
          provider: "litres",
          id: "123",
          scope: "edition",
          url: "https://www.litres.ru/book/example/another-123/",
        },
      },
    };
    const book = { title: "Example", properties } as unknown as Book;
    assert.equal(savedEdition(book)?.id, "123");
    assert.equal(
      savedEdition({
        ...book,
        properties: { ...properties, "openlibrary-edition-id": "OL99M" },
      })?.id,
      "OL99M",
    );
    assert.equal(
      savedEdition({
        ...book,
        properties: { ...properties, "cover-edition": "456" },
      }),
      undefined,
    );
    assert.equal(savedEdition({ ...book, properties: {} }), undefined);
  });
  await test("Enrichment may update managed title but keeps manual title, description, year and author", () => {
    const candidate = {
      provider: "litres",
      id: "1",
      scope: "edition",
      title: "Catalog",
      authors: ["Author"],
      url: "https://example.org",
      coverUrls: [],
      fields: {
        title: "Catalog",
        author: ["Author"],
        description: "Teaser",
        published: "2009",
      },
    } as const;
    const p = {
      title: "Source",
      "remarkable-name": "Source",
      description: "My synopsis",
      published: "1980",
      author: ["My author"],
    };
    const changes = enrichmentChanges(p, candidate as any);
    assert.deepEqual(
      changes.filter((c) => c.selected).map((c) => c.key),
      ["title"],
    );
    assert.ok(
      !enrichmentChanges({ ...p, title: "Manual" }, candidate as any).some(
        (c) => c.selected,
      ),
    );
  });
  await test("Provider descriptions become bounded plain text without executing embedded markup", () => {
    assert.equal(
      plainDescription(
        "<p>A &amp; B</p><script>steal()</script><p>Next &#x41;</p>",
      ),
      "A & B\nNext A",
    );
    assert.equal(
      plainDescription({ value: "Work description" }),
      "Work description",
    );
    assert.equal(plainDescription(undefined), undefined);
    assert.equal(plainDescription("$74"), undefined);
    assert.equal(plainDescription("x".repeat(14000))?.length, 12000);
  });
  await test("Managed rename uses Obsidian link-aware rename and preserves bodies/properties/manual names", async () => {
    const p: any = {
      type: "book",
      title: "Dune",
      published: "1965",
      author: ["Frank Herbert"],
      "remarkable-uuid": "uuid",
      custom: "keep",
    };
    const file: any = {
      path: "Books/reMarkable uuid.md",
      body: "Personal [[link]]",
    };
    let linked = file.path,
      calls = 0;
    const app: any = {
      vault: { getAbstractFileByPath: () => null },
      fileManager: {
        renameFile: async (f: any, path: string) => {
          calls++;
          linked = path;
          f.path = path;
        },
        processFrontMatter: async (_: any, fn: any) => fn(p),
      },
    };
    assert.ok(await renameManagedBook(app, file, p));
    assert.equal(file.path, "Books/Dune (1965) — Frank Herbert.md");
    assert.equal(linked, file.path);
    assert.equal(p.custom, "keep");
    assert.equal(file.body, "Personal [[link]]");
    assert.equal(p["folio-managed-filename"], "Dune (1965) — Frank Herbert.md");
    await renameManagedBook(app, file, p);
    assert.equal(calls, 1);
    file.path = "Books/My name.md";
    p.title = "Another";
    await renameManagedBook(app, file, p);
    assert.equal(calls, 1);
  });
  await test("Catalog links use saved public page URLs and reject injected/foreign links", () => {
    assert.deepEqual(
      catalogLinks({
        "metadata-url": "javascript:alert(1)",
        "metadata-field-sources": {
          cover: { url: "https://www.litres.ru/book/example/book-123/" },
          description: { url: "https://openlibrary.org/works/OL1W" },
        },
      }).map((l) => l.label),
      ["Description on Open Library", "Cover on Litres"],
    );
    assert.equal(
      catalogLinks({ "metadata-url": "https://evil.test/books/OL1M" }).length,
      0,
    );
  });
  console.log(`${count} naming/enrichment tests passed`);
}
void run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
