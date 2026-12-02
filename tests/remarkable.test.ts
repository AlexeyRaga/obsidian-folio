import * as assert from "node:assert/strict";
import type { App } from "obsidian";
import {
  Catalog,
  CloudRequest,
  parseEntries,
  ReadOnlyCloud,
  SourceItem,
} from "../src/remarkable/cloud";
import {
  position,
  selectBooks,
  sourceProperties,
} from "../src/remarkable/model";
import { SourceRepository } from "../src/remarkable/repository";
const id = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hash = (n: number): string => n.toString(16).padStart(64, "0");
const folder = (n: number, parent = ""): SourceItem => ({
  id: id(n),
  hash: hash(n),
  metadata: { type: "CollectionType", parent, visibleName: `Folder ${n}` },
  content: { tags: [{ name: "inherited", timestamp: 1 }] },
});
const book = (n: number, parent = id(1)): SourceItem => ({
  id: id(n),
  hash: hash(n),
  metadata: {
    type: "DocumentType",
    parent,
    visibleName: "Same title",
    lastOpenedPage: 1,
    lastOpened: "1700000000000",
  },
  content: { fileType: "epub", pages: ["p1", "p2"] },
});
let passed = 0;
async function test(name: string, fn: () => unknown): Promise<void> {
  await fn();
  passed++;
  console.log("PASS " + name);
}
const raw = (
  entries: { id: string; hash: string; size?: number }[],
  version = 3,
): string =>
  `${version}\n${version === 4 ? `0:.:${entries.length}:100\n` : ""}${entries.map((e) => `${e.hash}:0:${e.id}:0:${e.size || 10}\n`).join("")}`;
async function main() {
  await test("Schema 3 and 4 indexes parse without retrieving document files", () => {
    for (const version of [3, 4])
      assert.equal(
        parseEntries(raw([{ id: id(1), hash: hash(1) }], version))[0].id,
        id(1),
      );
    assert.throws(() => parseEntries("5\n"));
    assert.throws(() => parseEntries("4\n0:.:2:1\n"));
    assert.throws(() =>
      parseEntries(
        raw([
          { id: id(1), hash: hash(1) },
          { id: id(1), hash: hash(2) },
        ]),
      ),
    );
  });
  await test("Legacy positions are zero based and bounded, never inferred from pageCount", () => {
    assert.equal(
      position({ pages: ["a", "b"] }, { lastOpenedPage: 0 })?.percent,
      0,
    );
    assert.equal(
      position({ pages: ["a", "b"] }, { lastOpenedPage: 1 })?.percent,
      100,
    );
    for (const value of [-1, 2, 0.5, "1"])
      assert.equal(
        position({ pages: ["a", "b"] }, { lastOpenedPage: value }),
        undefined,
      );
    assert.equal(position({ pageCount: 20 }, { lastOpenedPage: 2 }), undefined);
  });
  await test("Modern UUID order excludes tombstones and rejects deleted/unknown current pages", () => {
    const content = {
      cPages: {
        pages: [
          { id: "b", idx: { value: "opaque" } },
          { id: "deleted", deleted: { value: 1 } },
          { id: "a" },
        ],
        lastOpened: { value: "a" },
      },
    };
    assert.equal(position(content, {})?.page, 2);
    assert.equal(position(content, {})?.count, 2);
    content.cPages.lastOpened.value = "deleted";
    assert.equal(position(content, { lastOpenedPage: 0 }), undefined);
  });
  await test("First/single page and malformed dates do not invent reading history", () => {
    assert.deepEqual(
      position(
        { pages: ["a"] },
        { lastOpenedPage: 0, lastOpened: "not-a-date" },
      ),
      { page: 1, count: 1, percent: 0, pageID: "a" },
    );
    assert.equal(
      position({ pages: ["a", "a"] }, { lastOpenedPage: 0 }),
      undefined,
    );
  });
  await test("Recursive folder membership and inherited tag OR exclude trash and unrelated books", () => {
    const items = [
      folder(1),
      folder(2, id(1)),
      book(3, id(2)),
      book(4),
      folder(5),
      book(6, id(5)),
      folder(7, "trash"),
      book(8, id(7)),
    ];
    assert.deepEqual(
      selectBooks(items, id(1)).map((b) => b.item.id),
      [id(3), id(4)],
    );
    assert.equal(selectBooks(items, id(1), ["missing", "inherited"]).length, 2);
    assert.equal(selectBooks(items, id(1), ["missing"]).length, 0);
    assert.throws(() => selectBooks(items, id(7)));
  });
  await test("Deleted folders, cycles and notebooks cannot enter the book library", () => {
    const deleted = folder(2, id(1));
    deleted.metadata.deleted = true;
    const notebook = book(5);
    notebook.content.fileType = "notebook";
    assert.equal(
      selectBooks([folder(1), deleted, book(3, id(2)), notebook], id(1)).length,
      0,
    );
    const loop = folder(6, id(6));
    assert.throws(() => selectBooks([loop], id(6)));
  });
  await test("100% source snapshots contain no manual status or bibliographic writes", () => {
    const props = sourceProperties(selectBooks([folder(1), book(2)], id(1))[0]);
    assert.equal(props["remarkable-progress"], 100);
    assert.equal(props.status, undefined);
    assert.equal(props.title, undefined);
    assert.equal(props.rating, undefined);
  });
  await test("Cloud transport never requests PDF, EPUB, thumbnails, archives or arbitrary sidecars", async () => {
    const requests: CloudRequest[] = [];
    const data: Record<string, string> = {
      [hash(1)]: raw([{ id: id(2), hash: hash(2) }]),
      [hash(2)]: raw([
        { id: `${id(2)}.metadata`, hash: hash(3) },
        { id: `${id(2)}.content`, hash: hash(4) },
        ...["pdf", "epub", "zip", "thumbnail"].map((ext, i) => ({
          id: `${id(2)}.${ext}`,
          hash: hash(i + 5),
        })),
      ]),
      [hash(3)]: JSON.stringify(book(2).metadata),
      [hash(4)]: JSON.stringify(book(2).content),
    };
    const client = new ReadOnlyCloud(async (request) => {
      requests.push(request);
      if (request.url.endsWith("/user/new"))
        return { status: 200, text: "session-test" };
      if (request.url.endsWith("/root"))
        return {
          status: 200,
          text: JSON.stringify({ hash: hash(1), schemaVersion: 4 }),
        };
      const value = data[request.url.split("/").pop()!];
      assert.ok(value, "Forbidden full-book request reached transport");
      return { status: 200, text: value };
    }, "synthetic-device-token");
    assert.equal((await client.catalog()).items.length, 1);
    assert.equal(requests.length, 6);
    assert.deepEqual(
      requests
        .filter((r) => r.headers["rm-filename"])
        .map((r) => r.headers["rm-filename"]),
      [
        "root.docSchema",
        `${id(2)}.docSchema`,
        `${id(2)}.metadata`,
        `${id(2)}.content`,
      ],
    );
  });
  await test("Registration uses official code exchange and no recurring browser authentication", async () => {
    let calls = 0;
    const token = await ReadOnlyCloud.register(
      async (request) => {
        calls++;
        assert.ok(request.url.endsWith("/token/json/2/device/new"));
        assert.equal(JSON.parse(request.body!).deviceID, id(1));
        return { status: 200, text: "synthetic-token" };
      },
      "abcdefgh",
      id(1),
    );
    assert.equal(token, "synthetic-token");
    assert.equal(calls, 1);
    await assert.rejects(() =>
      ReadOnlyCloud.register(
        async () => {
          throw new Error();
        },
        "bad",
        id(1),
      ),
    );
  });
  await test("Authentication and transport exceptions never expose secrets or provider bodies", async () => {
    for (const status of [401, 403, 500]) {
      const cloud = new ReadOnlyCloud(
        async () => ({ status, text: "SECRET_PRIVATE_TOKEN" }),
        "synthetic-token",
      );
      await assert.rejects(
        () => cloud.catalog(),
        (error) => !String(error).includes("SECRET_PRIVATE_TOKEN"),
      );
    }
    const cloud = new ReadOnlyCloud(async () => {
      throw new Error("PRIVATE_TOKEN");
    }, "synthetic-token");
    await assert.rejects(
      () => cloud.catalog(),
      (error) => !String(error).includes("PRIVATE_TOKEN"),
    );
  });
  await test("Malformed document index is isolated as a partial failure", async () => {
    const cloud = new ReadOnlyCloud(
      async (request) => ({
        status: 200,
        text: request.url.endsWith("/user/new")
          ? "session"
          : request.url.endsWith("/root")
            ? JSON.stringify({ hash: hash(1), schemaVersion: 3 })
            : request.headers["rm-filename"] === "root.docSchema"
              ? raw([{ id: id(2), hash: hash(2) }])
              : "malformed",
      }),
      "synthetic-token",
    );
    assert.deepEqual(await cloud.catalog(), {
      items: [],
      failed: [id(2)],
      complete: false,
    });
  });
  await test("A rejected session stops at the first item instead of failing the entire catalog repeatedly", async () => {
    let calls = 0;
    const cloud = new ReadOnlyCloud(async (request) => {
      calls++;
      if (request.url.endsWith("/user/new"))
        return { status: 200, text: "session" };
      if (request.url.endsWith("/root"))
        return {
          status: 200,
          text: JSON.stringify({ hash: hash(1), schemaVersion: 3 }),
        };
      if (request.headers["rm-filename"] === "root.docSchema")
        return {
          status: 200,
          text: raw([
            { id: id(2), hash: hash(2) },
            { id: id(3), hash: hash(3) },
          ]),
        };
      return { status: 401, text: "PRIVATE_SESSION" };
    }, "synthetic-token");
    await assert.rejects(() => cloud.catalog(), /authentication expired/);
    assert.equal(calls, 4);
  });
  await test("Oversized metadata is rejected before its payload is requested", async () => {
    const requested: string[] = [];
    const cloud = new ReadOnlyCloud(async (request) => {
      requested.push(request.headers["rm-filename"] || "auth-root");
      if (request.url.endsWith("/user/new"))
        return { status: 200, text: "session" };
      if (request.url.endsWith("/root"))
        return {
          status: 200,
          text: JSON.stringify({ hash: hash(1), schemaVersion: 3 }),
        };
      return {
        status: 200,
        text:
          request.headers["rm-filename"] === "root.docSchema"
            ? raw([{ id: id(2), hash: hash(2) }])
            : raw([
                {
                  id: `${id(2)}.metadata`,
                  hash: hash(3),
                  size: 9 * 1024 * 1024,
                },
                { id: `${id(2)}.content`, hash: hash(4) },
              ]),
      };
    }, "synthetic-token");
    assert.equal((await cloud.catalog()).failed.length, 1);
    assert.ok(!requested.includes(`${id(2)}.metadata`));
  });
  const files = new Map<
    string,
    { path: string; props: Record<string, unknown>; body: string }
  >();
  let writes = 0;
  const app = {
    vault: {
      getMarkdownFiles: () => [...files.values()],
      getAbstractFileByPath: (p: string) =>
        files.get(p) || (p === "Books" || p === "Books/Library" ? {} : null),
      createFolder: async () => {},
      create: async (path: string, body: string) => {
        const props = Object.fromEntries(
          body
            .split("---")[1]
            .trim()
            .split("\n")
            .map((line) => {
              const at = line.indexOf(":");
              return [line.slice(0, at), JSON.parse(line.slice(at + 1))];
            }),
        );
        files.set(path, { path, props, body });
        writes++;
      },
    },
    metadataCache: {
      getFileCache: (f: { path: string }) => ({
        frontmatter: files.get(f.path)!.props,
      }),
    },
    fileManager: {
      processFrontMatter: async (
        f: { path: string },
        fn: (p: Record<string, unknown>) => void,
      ) => {
        fn(files.get(f.path)!.props);
        writes++;
      },
    },
  } as unknown as App;
  const catalog: Catalog = {
    items: [folder(1), book(2), book(3)],
    failed: [],
    complete: true,
  };
  await test("Same titles remain separate UUID cards and repeat sync has no writes", async () => {
    const repo = new SourceRepository(app, () => "Books/Library");
    assert.equal((await repo.apply(catalog, id(1), [])).created, 2);
    const before = writes;
    assert.equal((await repo.apply(catalog, id(1), [])).unchanged, 2);
    assert.equal(writes, before);
  });
  await test("Source updates preserve Finished/Paused/Abandoned, personal body and unknown properties", async () => {
    const f = [...files.values()][0];
    for (const status of ["Finished", "Paused", "Abandoned"]) {
      Object.assign(f.props, {
        status,
        rating: 4.5,
        cover: "[[manual.jpg]]",
        custom: "keep",
      });
      f.body = "Personal notes [[link]]";
      const changed = structuredClone(catalog);
      changed.items[1].hash = hash(99);
      await new SourceRepository(app, () => "Books/Library").apply(
        changed,
        id(1),
        [],
      );
      assert.equal(f.props.status, status);
      assert.equal(f.props.rating, 4.5);
      assert.equal(f.props.cover, "[[manual.jpg]]");
      assert.equal(f.props.custom, "keep");
      assert.equal(f.body, "Personal notes [[link]]");
    }
  });
  await test("Duplicate UUID conflicts and source disappearance never delete local notes", async () => {
    const f = [...files.values()][0];
    files.set("Books/Library/duplicate.md", {
      ...f,
      path: "Books/Library/duplicate.md",
      props: { ...f.props },
    });
    const report = await new SourceRepository(app, () => "Books/Library").apply(
      catalog,
      id(1),
      [],
    );
    assert.equal(report.conflicts, 1);
    await new SourceRepository(app, () => "Books/Library").apply(
      { ...catalog, items: [folder(1)] },
      id(1),
      [],
    );
    assert.equal(files.size, 3);
  });
  await test("Invalid source positions retain the last known snapshot with an explicit stale marker", async () => {
    files.delete("Books/Library/duplicate.md");
    const snapshot = structuredClone(catalog);
    snapshot.items[1].content = { fileType: "epub", pages: ["a"] };
    snapshot.items[1].metadata.lastOpenedPage = 999;
    const f = [...files.values()][0];
    const previous = f.props["remarkable-page"];
    await new SourceRepository(app, () => "Books/Library").apply(
      snapshot,
      id(1),
      [],
    );
    assert.equal(f.props["remarkable-page"], previous);
    assert.equal(f.props["remarkable-position-stale"], true);
  });
  await test("Cancelled refresh and an unavailable root do not mutate notes", async () => {
    const before = writes;
    await assert.rejects(
      () =>
        new SourceRepository(
          app,
          () => "Books/Library",
          () => false,
        ).apply(catalog, id(1), []),
      /cancelled/,
    );
    await assert.rejects(
      () =>
        new SourceRepository(app, () => "Books/Library").apply(
          { ...catalog, items: [] },
          id(1),
          [],
        ),
      /unavailable/,
    );
    assert.equal(writes, before);
  });
  console.log(`${passed} reMarkable tests passed`);
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
