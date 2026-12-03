import * as assert from "node:assert/strict";
import { readBook } from "../src/books";
import { Candidate } from "../src/metadata/catalog";
import {
  compareCover,
  findCover,
  hasCover,
  CoverLookup,
} from "../src/metadata/batch";
const book = (p: Record<string, unknown> = {}) =>
  readBook("Books/Library/Synthetic.md", {
    type: "book",
    title: "Night Watch",
    author: ["Sergey Lukyanenko"],
    language: "eng",
    ...p,
  })!;
const edition: Candidate = {
  provider: "openlibrary",
  id: "OL123M",
  url: "https://openlibrary.org/books/OL123M",
  scope: "edition",
  title: "Night Watch",
  authors: ["Sergey Lukyanenko"],
  language: "eng",
  format: "Paperback",
  coverUrls: ["https://covers.openlibrary.org/b/id/123-L.jpg"],
  fields: {
    title: "Night Watch",
    author: ["Sergey Lukyanenko"],
    language: "eng",
  },
};
let count = 0;
async function test(name: string, fn: () => unknown) {
  await fn();
  count++;
  console.log("PASS " + name);
}
async function main() {
  await test("Only a matching text edition can be a strong match", () => {
    assert.equal(compareCover(book(), edition).strong, true);
    assert.equal(
      compareCover(book(), { ...edition, scope: "work" }).eligible,
      false,
    );
    assert.equal(
      compareCover(book(), { ...edition, format: "Audio CD" }).eligible,
      false,
    );
  });
  await test("Unknown author/language and approximate title require explicit review", () => {
    assert.equal(compareCover(book({ author: [] }), edition).strong, false);
    assert.equal(
      compareCover(book({ language: undefined }), edition).strong,
      false,
    );
    assert.equal(
      compareCover(book({ title: "Night Watch Novel" }), edition).strong,
      false,
    );
  });
  await test("Different languages and series volumes cannot silently become proposals", () => {
    assert.equal(
      compareCover(book({ language: "rus" }), edition).eligible,
      false,
    );
    assert.equal(
      compareCover(book({ "position-in-series": 2 }), {
        ...edition,
        fields: { "position-in-series": 1 },
      }).eligible,
      false,
    );
    assert.equal(
      compareCover(book({ "position-in-series": 2 }), edition).strong,
      false,
    );
  });
  await test("All existing cover properties are protected, including unusual user values", () => {
    for (const cover of ["[[manual.jpg]]", ["manual"], { custom: true }])
      assert.equal(hasCover(book({ cover })), true);
    assert.equal(hasCover(book()), false);
  });
  await test("Work thumbnails never become edition covers and paginated/multiple editions need review", async () => {
    const work = {
      ...edition,
      id: "OL123W",
      scope: "work" as const,
      coverUrls: [],
      previewCoverURL: "https://covers.openlibrary.org/b/id/999-L.jpg",
    };
    const client: CoverLookup = {
      search: async () => [work],
      details: async (c) => c,
      editions: async () => ({ items: [edition], next: 20 }),
    };
    const proposal = await findCover(book(), client);
    assert.equal(proposal?.url, edition.coverUrls[0]);
    assert.equal(proposal?.confidence, "Needs review");
    client.editions = async () => ({ items: [] });
    assert.equal(await findCover(book(), client), undefined);
  });
  await test("Missing covers search by title/author; existing covers never query providers", async () => {
    let calls = 0;
    const client: CoverLookup = {
      search: async (provider, query) => {
        calls++;
        assert.equal(provider, "openlibrary");
        assert.ok(query.includes("Sergey"));
        return [edition];
      },
      details: async (c) => c,
      editions: async () => ({ items: [] }),
    };
    assert.equal((await findCover(book(), client))?.confidence, "Strong match");
    await findCover(book({ cover: "[[manual.jpg]]" }), client);
    assert.equal(calls, 1);
  });
  await test("Russian titles use Litres and validate details before proposing a cover", async () => {
    const candidate = {
      ...edition,
      provider: "litres" as const,
      title: "Ночной Дозор",
      language: "rus",
      authors: ["Сергей Лукьяненко"],
    };
    let details = 0;
    const client: CoverLookup = {
      search: async (provider) => {
        assert.equal(provider, "litres");
        return [candidate];
      },
      details: async (c) => {
        details++;
        return c;
      },
      editions: async () => ({ items: [] }),
    };
    const proposal = await findCover(
      book({
        title: "Ночной Дозор",
        author: ["Сергей Лукьяненко"],
        language: "rus",
      }),
      client,
    );
    assert.equal(proposal?.candidate.provider, "litres");
    assert.equal(details, 1);
  });
  await test("Stop and provider failures do not mutate the book snapshot", async () => {
    const b = book(),
      before = JSON.stringify(b);
    let called = false;
    const client: CoverLookup = {
      search: async () => {
        called = true;
        throw new Error("Synthetic provider failure");
      },
      details: async (c) => c,
      editions: async () => ({ items: [] }),
    };
    await assert.rejects(() =>
      findCover(b, client, async () => {
        throw new Error("Stopped");
      }),
    );
    assert.equal(called, false);
    await assert.rejects(() => findCover(b, client));
    assert.equal(JSON.stringify(b), before);
  });
  await test("Different authors are rejected and differing known edition facts require review", () => {
    assert.equal(
      compareCover(book(), { ...edition, authors: ["Another author"] })
        .eligible,
      false,
    );
    assert.equal(
      compareCover(book({ publisher: "Known publisher" }), edition).strong,
      false,
    );
    assert.equal(compareCover(book({ isbn: "123" }), edition).strong, false);
  });
  await test("Multiple matching catalog editions never produce an automatic strong suggestion", async () => {
    const a = {
      ...edition,
      provider: "litres" as const,
      title: "Ночной Дозор",
      authors: ["Сергей Лукьяненко"],
      language: "rus",
    };
    const b = { ...a, id: "other-edition" };
    const client: CoverLookup = {
      search: async () => [a, b],
      details: async (c) => c,
      editions: async () => ({ items: [] }),
    };
    assert.equal(
      (
        await findCover(
          book({
            title: "Ночной Дозор",
            author: ["Сергей Лукьяненко"],
            language: "rus",
          }),
          client,
        )
      )?.confidence,
      "Needs review",
    );
  });
  console.log(`${count} batch-cover tests passed`);
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

assert.equal(
  compareCover(book({ series: [{ name: "Cycle", position: 2 }] }), {
    ...edition,
    fields: { series: [{ name: "Cycle", position: 1 }] },
  }).eligible,
  false,
);
console.log("PASS Structured series reject a neighboring volume cover");
