import * as assert from "node:assert/strict";
import type { App } from "obsidian";
import {
  annotationReference,
  AnnotationFile,
  AnnotationSnapshot,
  digest,
  ReadOnlyCloud,
  SourceItem,
} from "../src/remarkable/cloud";
import {
  parseAnnotations,
  typedText,
  inkSvg,
  quoteLines,
} from "../src/remarkable/annotations";
import {
  AnnotationRepository,
  AnnotationConflict,
  managedAnnotations,
} from "../src/remarkable/annotation-repository";
import {
  TFile,
  getFrontMatterInfo,
  parseYaml,
} from "./annotation-obsidian-stub";
import {
  qaID,
  crdt,
  block,
  envelope,
  stroke,
  sceneBlocks,
  v5,
  v6,
  annotationFile,
} from "./annotation-fixtures";
const encode = (s: string) => new TextEncoder().encode(s);
let count = 0;
async function test(name: string, fn: () => unknown) {
  await fn();
  count++;
  console.log("PASS " + name);
}
const item: SourceItem = {
  id: qaID(2),
  hash: "a".repeat(64),
  metadata: { type: "DocumentType", visibleName: "Synthetic book" },
  content: { fileType: "epub", pages: [qaID(3)] },
};
async function main() {
  await test("Pinned v5 and v6 binary files parse to local strokes, highlights and typed text", async () => {
    const legacy = parseAnnotations([await annotationFile(v5())], [qaID(3)])[0];
    assert.ok(legacy.svg?.includes("polyline"));
    const modern = parseAnnotations([await annotationFile(v6())], [qaID(3)])[0];
    assert.equal(modern.text, "My typed reflection.");
    assert.deepEqual(modern.quotes, ["A synthetic highlighted idea."]);
    assert.ok(modern.svg);
  });
  await test("SVG is transparent and contains no book, scripts, remote assets or OCR", async () => {
    const svg = parseAnnotations([await annotationFile(v6())], [qaID(3)])[0]
      .svg!;
    for (const forbidden of [
      "<image",
      "<rect",
      "<script",
      "href=",
      "foreignObject",
      "<text",
    ])
      assert.ok(!svg.includes(forbidden));
    assert.ok(svg.includes('fill="none"'));
  });
  await test("Empty legacy pages and deleted/unknown page IDs create no annotations", async () => {
    assert.deepEqual(
      parseAnnotations([await annotationFile(v5(false))], [qaID(3)]),
      [],
    );
    assert.deepEqual(
      parseAnnotations([await annotationFile(v6())], [qaID(4)]),
      [],
    );
  });
  await test("Hidden modern layers suppress glyphs and strokes", async () => {
    const blocks = sceneBlocks().filter((b) => b.type !== "rootText");
    const node = blocks.find((b) => b.type === "treeNode")!;
    if (node.type === "treeNode") node.visible.value = false;
    assert.deepEqual(
      parseAnnotations([await annotationFile(v6(blocks))], [qaID(3)]),
      [],
    );
  });
  await test("Tombstones suppress erased strokes and empty scenes stay empty", async () => {
    const blocks = sceneBlocks().filter(
      (b) => b.type !== "rootText" && b.type !== "sceneGlyphItem",
    );
    blocks.push(
      block({
        type: "sceneTombstone",
        parentId: crdt(2),
        item: { ...envelope(3, undefined), deletedLength: 1 },
      }),
    );
    assert.deepEqual(
      parseAnnotations([await annotationFile(v6(blocks))], [qaID(3)]),
      [],
    );
  });
  await test("Legacy layer visibility metadata is respected when supplied", async () => {
    const metadata = await annotationFile(
      encode(JSON.stringify({ layers: [{ name: "Hidden", visible: false }] })),
      "page-metadata",
    );
    assert.deepEqual(
      parseAnnotations([await annotationFile(v5()), metadata], [qaID(3)]),
      [],
    );
  });
  await test("Unresolved erasers and malformed scene hierarchies fail without inventing ink", async () => {
    assert.throws(() => inkSvg([stroke, { ...stroke, tool: 6 }]), /eraser/);
    const blocks = sceneBlocks();
    blocks.push(
      block({
        type: "sceneGroupItem",
        parentId: crdt(2),
        item: envelope(99, crdt(2)),
      }),
    );
    const file = await annotationFile(v6(blocks));
    assert.throws(() => parseAnnotations([file], [qaID(3)]), /hierarchy/);
  });
  await test("CRDT typed runs follow left/right order and deletions never reappear", () => {
    const a = envelope(10, "AB"),
      b = { ...envelope(12, "C"), leftId: crdt(11) };
    assert.equal(typedText([b, a]), "ABC");
    assert.equal(
      typedText([{ ...envelope(10, ""), deletedLength: 2 }, b]),
      "C",
    );
    assert.throws(
      () =>
        typedText([
          { ...envelope(10, "a"), leftId: crdt(11) },
          { ...envelope(11, "b"), leftId: crdt(10) },
        ]),
      /Cyclic/,
    );
  });
  await test("Highlight groups are literal text and duplicate glyph/legacy quotes are collapsed", async () => {
    const file = await annotationFile(
      encode(
        JSON.stringify({
          highlights: [
            [
              {
                text: "A synthetic highlighted idea.",
                color: 3,
                start: 0,
                length: 2,
                rects: [],
              },
            ],
          ],
        }),
      ),
      "highlights",
    );
    const page = parseAnnotations(
      [file, await annotationFile(v6())],
      [qaID(3)],
    )[0];
    assert.equal(page.quotes.length, 1);
    const quoted = quoteLines(
      '![[private]] <img src="https://example.test/a"> **bold**',
    );
    assert.ok(quoted.includes("\\!\\["));
    assert.ok(!quoted.includes("<img"));
  });
  await test("Truncated/oversized counts and unsupported versions reject safely", async () => {
    const malformed = v5();
    new DataView(malformed.buffer).setInt32(43, 2147483647, true);
    assert.throws(() =>
      parseAnnotations(
        [
          {
            id: "x",
            hash: "a".repeat(64),
            pageID: qaID(3),
            kind: "rm",
            size: malformed.length,
            subfiles: 0,
            bytes: malformed,
          },
        ],
        [qaID(3)],
      ),
    );
    const truncated = v6().subarray(0, 47);
    assert.throws(() =>
      parseAnnotations(
        [
          {
            id: "x",
            hash: "a".repeat(64),
            pageID: qaID(3),
            kind: "rm",
            size: truncated.length,
            subfiles: 0,
            bytes: truncated,
          },
        ],
        [qaID(3)],
      ),
    );
  });
  await test("Annotation allowlist rejects other documents, paths, book bytes and arbitrary JSON", () => {
    const entry = {
      id: `${qaID(2)}/${qaID(3)}.rm`,
      hash: "a".repeat(64),
      size: 1,
      subfiles: 0,
    };
    assert.equal(annotationReference(entry, qaID(2))?.kind, "rm");
    for (const id of [
      `${qaID(2)}.pdf`,
      `${qaID(2)}.epub`,
      `${qaID(2)}/${qaID(3)}.png`,
      `${qaID(2)}/../${qaID(3)}.rm`,
      `${qaID(4)}/${qaID(3)}.rm`,
      `${qaID(2)}/random.json`,
    ])
      assert.equal(annotationReference({ ...entry, id }, qaID(2)), undefined);
  });
  await test("Cloud signature avoids annotation downloads on repeat, even with forbidden book references", async () => {
    const file = await annotationFile(v6());
    let downloads = 0;
    const cloud = new ReadOnlyCloud(async (request) => {
      if (request.url.endsWith("/user/new"))
        return { status: 200, text: "synthetic-session" };
      if (request.headers["rm-filename"] === `${qaID(2)}.docSchema`)
        return {
          status: 200,
          text: `3\n${file.hash}:0:${file.id}:0:${file.size}\n${"b".repeat(64)}:0:${qaID(2)}.pdf:0:999\n${"c".repeat(64)}:0:${qaID(2)}.epub:0:999\n`,
        };
      assert.equal(request.headers["rm-filename"], file.id);
      downloads++;
      return { status: 200, text: "", bytes: file.bytes };
    }, "synthetic-token");
    const first = await cloud.annotations(item, [qaID(3)]);
    assert.equal(first.files.length, 1);
    assert.equal(
      (await cloud.annotations(item, [qaID(3)], first.signature)).unchanged,
      true,
    );
    assert.equal(downloads, 1);
    assert.notEqual(
      (await cloud.annotations(item, [], first.signature)).signature,
      first.signature,
    );
    assert.equal(downloads, 1);
  });
  await test("Cloud rejects altered/oversized annotation bytes before any note is touched", async () => {
    const file = await annotationFile(v6());
    const cloud = new ReadOnlyCloud(
      async (request) =>
        request.url.endsWith("/user/new")
          ? { status: 200, text: "session" }
          : request.headers["rm-filename"]?.endsWith("docSchema")
            ? { status: 200, text: `3\n${file.hash}:0:${file.id}:0:999\n` }
            : { status: 200, text: "", bytes: encode("tampered") },
      "synthetic-token",
    );
    await assert.rejects(() => cloud.annotations(item, [qaID(3)]), /integrity/);
  });
  const data = new Map<string, string>();
  const files = new Map<string, TFile>();
  let writes = 0;
  let concurrent: ((path: string) => void) | undefined;
  const app = {
    vault: {
      getMarkdownFiles: () =>
        [...files.values()].filter((f) => f.path.endsWith(".md")),
      getAbstractFileByPath: (path: string) => files.get(path) ?? null,
      read: async (file: TFile) => data.get(file.path)!,
      createFolder: async (path: string) => {
        files.set(path, new TFile(path));
      },
      create: async (path: string, text: string) => {
        if (files.has(path)) throw new Error("occupied");
        const f = new TFile(path);
        files.set(path, f);
        data.set(path, text);
        writes++;
        return f;
      },
      process: async (file: TFile, fn: (text: string) => string) => {
        concurrent?.(file.path);
        concurrent = undefined;
        const next = fn(data.get(file.path)!);
        data.set(file.path, next);
        writes++;
      },
    },
    metadataCache: {
      getFileCache: (file: TFile) => ({
        frontmatter: parseYaml(
          getFrontMatterInfo(data.get(file.path) || "").frontmatter,
        ),
      }),
      getFirstLinkpathDest: (path: string) =>
        files.get(path.endsWith(".md") ? path : path + ".md"),
    },
    fileManager: {
      processFrontMatter: async (
        file: TFile,
        fn: (p: Record<string, unknown>) => void,
      ) => {
        const text = data.get(file.path)!,
          info = getFrontMatterInfo(text),
          p = parseYaml(info.frontmatter);
        fn(p);
        data.set(
          file.path,
          "---\n" +
            Object.entries(p)
              .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
              .join("\n") +
            "\n---\n" +
            text.slice(info.contentStart),
        );
        writes++;
      },
    },
  } as unknown as App;
  const card = new TFile("Books/Library/Synthetic.md");
  files.set(card.path, card);
  data.set(
    card.path,
    `---\ntype: "book"\ntitle: "Synthetic book"\nremarkable-uuid: "${qaID(2)}"\nstatus: "Finished"\nrating: 4.5\ncustom: "keep"\n---\nMy own notes [[link]].\n`,
  );
  const notePath = `Books/Annotations/${qaID(2)}.md`;
  let snapshot: AnnotationSnapshot = {
    signature: await digest("first"),
    unchanged: false,
    files: [await annotationFile(v6())],
  };
  let loads = 0;
  const load = async (_pages: string[], previous?: string) => {
    loads++;
    return previous === snapshot.signature
      ? { signature: previous, unchanged: true, files: [] }
      : snapshot;
  };
  await test("Annotation import creates one source note and links without changing personal book state/body", async () => {
    const before = data
      .get(card.path)!
      .slice(getFrontMatterInfo(data.get(card.path)!).contentStart);
    assert.equal(
      await new AnnotationRepository(app).sync(item, card as never, load),
      "updated",
    );
    assert.ok(data.get(notePath)?.includes("### Page 1"));
    assert.ok(data.get(notePath)?.includes("My typed reflection."));
    assert.ok(data.get(card.path)?.includes("Finished"));
    assert.ok(data.get(card.path)?.includes('custom: "keep"'));
    assert.equal(
      data
        .get(card.path)!
        .slice(getFrontMatterInfo(data.get(card.path)!).contentStart),
      before,
    );
  });
  await test("Identical annotation snapshots make no file writes and skip parsing", async () => {
    const before = writes;
    assert.equal(
      await new AnnotationRepository(app).sync(item, card as never, load),
      "unchanged",
    );
    assert.equal(writes, before);
  });
  await test("Updating annotations preserves literal dollar sequences and the recorded body hash", async () => {
    const literal = "Price $$20, $& and $' are literal.";
    snapshot = {
      signature: await digest("literal replacements"),
      unchanged: false,
      files: [
        await annotationFile(
          encode(
            JSON.stringify({
              highlights: [
                [{ text: literal, start: 0, length: literal.length }],
              ],
            }),
          ),
          "highlights",
        ),
      ],
    };
    const repository = new AnnotationRepository(app);
    assert.equal(await repository.sync(item, card as never, load), "updated");
    const managed = managedAnnotations(data.get(notePath)!);
    assert.ok(managed.body.includes(quoteLines(literal)));
    assert.equal(await digest(managed.body), managed.state.bodyHash);
    assert.equal(await repository.sync(item, card as never, load), "unchanged");
  });
  await test("Personal text outside managed blocks survives updates; SVG assets remain immutable", async () => {
    data.set(notePath, data.get(notePath) + "\nPersonal source comments.\n");
    snapshot = {
      signature: await digest("second"),
      unchanged: false,
      files: [await annotationFile(v5())],
    };
    await new AnnotationRepository(app).sync(item, card as never, load);
    assert.ok(data.get(notePath)?.endsWith("Personal source comments.\n"));
    assert.equal([...data.keys()].filter((p) => p.endsWith(".svg")).length, 2);
  });
  await test("Manual edits inside imported text stop before downloading and are never overwritten", async () => {
    const original = data.get(notePath)!;
    data.set(notePath, original.replace("### Page 1", "### My edited page"));
    const before = writes,
      calls = loads;
    await assert.rejects(
      () => new AnnotationRepository(app).sync(item, card as never, load),
      AnnotationConflict,
    );
    assert.equal(writes, before);
    assert.equal(loads, calls);
    data.set(notePath, original);
  });
  await test("Manual SVG edits are conflicts even when remote signatures are unchanged", async () => {
    const state = managedAnnotations(data.get(notePath)!).state;
    const path = state.assets[0].path,
      original = data.get(path)!;
    data.set(path, original + "<!-- edited -->");
    await assert.rejects(
      () => new AnnotationRepository(app).sync(item, card as never, load),
      AnnotationConflict,
    );
    data.set(path, original);
  });
  await test("Concurrent imported-block edits fail atomically while outside edits survive", async () => {
    snapshot = { ...snapshot, signature: await digest("third") };
    const original = data.get(notePath)!;
    concurrent = (path) => {
      if (path === notePath)
        data.set(
          path,
          data.get(path)!.replace("### Page 1", "### concurrent edit"),
        );
    };
    await assert.rejects(
      () => new AnnotationRepository(app).sync(item, card as never, load),
      AnnotationConflict,
    );
    assert.ok(data.get(notePath)?.includes("concurrent edit"));
    data.set(notePath, original);
    concurrent = (path) => {
      if (path === notePath)
        data.set(path, data.get(path) + "\nConcurrent outside text.");
    };
    await new AnnotationRepository(app).sync(item, card as never, load);
    assert.ok(data.get(notePath)?.endsWith("Concurrent outside text."));
  });
  await test("Removed remote marks clear only the managed content and keep personal comments and assets", async () => {
    snapshot = {
      signature: await digest("empty"),
      unchanged: false,
      files: [],
    };
    const assetCount = [...data.keys()].filter((p) =>
      p.endsWith(".svg"),
    ).length;
    await new AnnotationRepository(app).sync(item, card as never, load);
    assert.ok(data.get(notePath)?.includes("No highlights"));
    assert.ok(data.get(notePath)?.includes("Personal source comments."));
    assert.equal(
      [...data.keys()].filter((p) => p.endsWith(".svg")).length,
      assetCount,
    );
  });

  await test("Missing page metadata cannot erase an existing annotation note", async () => {
    const before = data.get(notePath),
      calls = loads;
    await assert.rejects(
      () =>
        new AnnotationRepository(app).sync(
          { ...item, content: { fileType: "epub" } },
          card as never,
          load,
        ),
      /trustworthy/,
    );
    assert.equal(data.get(notePath), before);
    assert.equal(loads, calls);
  });
  await test("Malformed highlight data leaves the previous source note unchanged", async () => {
    const before = data.get(notePath);
    const bad = await annotationFile(
      encode(JSON.stringify({ highlights: ["bad"] })),
      "highlights",
    );
    await assert.rejects(
      () =>
        new AnnotationRepository(app).sync(item, card as never, async () => ({
          signature: await digest("bad"),
          unchanged: false,
          files: [bad],
        })),
      /highlight/,
    );
    assert.equal(data.get(notePath), before);
  });
  await test("Duplicate source notes and foreign legacy blocks are never adopted automatically", async () => {
    const duplicate = new TFile("Books/Annotations/duplicate.md");
    files.set(duplicate.path, duplicate);
    data.set(duplicate.path, data.get(notePath)!);
    await assert.rejects(
      () => new AnnotationRepository(app).sync(item, card as never, load),
      AnnotationConflict,
    );
    files.delete(duplicate.path);
    data.delete(duplicate.path);
    const original = data.get(notePath)!;
    data.set(
      notePath,
      original.replace(
        "<!-- folio-annotations:start -->",
        "<!-- remarkable-notes:start -->",
      ),
    );
    await assert.rejects(
      () => new AnnotationRepository(app).sync(item, card as never, load),
      AnnotationConflict,
    );
    data.set(notePath, original);
  });
  await test("An empty new source keeps its signature without manufacturing an annotation note", async () => {
    const emptyItem = { ...item, id: qaID(9) };
    const emptyCard = new TFile("Books/Library/Empty.md");
    files.set(emptyCard.path, emptyCard);
    data.set(
      emptyCard.path,
      `---\ntype: "book"\nremarkable-uuid: "${qaID(9)}"\n---\nPersonal empty-book notes.\n`,
    );
    const signature = await digest("empty-new");
    assert.equal(
      await new AnnotationRepository(app).sync(
        emptyItem,
        emptyCard as never,
        async () => ({ signature, unchanged: false, files: [] }),
      ),
      "empty",
    );
    const before = writes;
    assert.equal(
      await new AnnotationRepository(app).sync(
        emptyItem,
        emptyCard as never,
        async (_pages, previous) => ({
          signature: previous!,
          unchanged: true,
          files: [],
        }),
      ),
      "unchanged",
    );
    assert.equal(writes, before);
    assert.ok(!files.has(`Books/Annotations/${qaID(9)}.md`));
  });
  await test("Page reorder changes displayed page numbers without reassigning document/page identities", async () => {
    const file = await annotationFile(v5());
    const page = parseAnnotations([file], [qaID(4), qaID(3)])[0];
    assert.equal(page.page, 2);
    assert.equal(page.id, qaID(3));
  });
  await test("Cancellation after download prevents annotation-note and asset mutations", async () => {
    let active = true;
    const before = writes;
    await assert.rejects(
      () =>
        new AnnotationRepository(app, "Books/Annotations", () => active).sync(
          item,
          card as never,
          async () => {
            active = false;
            return { ...snapshot, signature: "f".repeat(64) };
          },
        ),
      /cancelled/,
    );
    assert.equal(writes, before);
  });
  await test("Oversized annotation index entries fail before retrieving their bytes", async () => {
    let downloads = 0;
    const f = await annotationFile(v5());
    const cloud = new ReadOnlyCloud(async (request) => {
      if (request.url.endsWith("/user/new"))
        return { status: 200, text: "session" };
      if (request.headers["rm-filename"]?.endsWith("docSchema"))
        return {
          status: 200,
          text: `3\n${f.hash}:0:${f.id}:0:${17 * 1024 * 1024}\n`,
        };
      downloads++;
      return { status: 200, text: "should not fetch" };
    }, "synthetic-token");
    await assert.rejects(() => cloud.annotations(item, [qaID(3)]), /limits/);
    assert.equal(downloads, 0);
  });
  await test("Sync state lives in properties; the Markdown body contains no JSON service payload", () => {
    const content = data.get(notePath)!;
    const info = getFrontMatterInfo(content),
      props = parseYaml(info.frontmatter);
    assert.equal(props["folio-annotation-version"], 1);
    assert.equal(typeof props["folio-annotation-signature"], "string");
    assert.ok(Array.isArray(props["folio-annotation-assets"]));
    assert.ok(!content.slice(info.contentStart).includes("folio-state"));
    assert.ok(!content.slice(info.contentStart).includes("bodyHash"));
    assert.ok(content.includes("<!-- folio-annotations:start -->"));
  });
  await test("Eraser-only and empty residual strokes contain no visible ink", async () => {
    assert.equal(inkSvg([{ ...stroke, tool: 6 }]), undefined);
    const residual = v5();
    new DataView(residual.buffer).setInt32(51, 6, true);
    assert.deepEqual(
      parseAnnotations([await annotationFile(residual)], [qaID(3)]),
      [],
    );
    assert.equal(
      inkSvg([
        { ...stroke, tool: 8 },
        { ...stroke, tool: 6, points: [] },
      ]),
      undefined,
    );
    assert.equal(inkSvg([{ ...stroke, tool: 6, points: [] }]), undefined);
    assert.throws(() => inkSvg([stroke, { ...stroke, tool: 6 }]), /eraser/);
    assert.throws(
      () =>
        inkSvg([
          { ...stroke, tool: 6, points: [{ ...stroke.points[0], x: NaN }] },
        ]),
      /coordinates/,
    );
  });
  await test("Long books without annotation files are empty, not invalid identities", async () => {
    const pages = Array.from({ length: 3001 }, (_, i) => qaID(i + 10));
    let requests = 0;
    const cloud = new ReadOnlyCloud(async (request) => {
      requests++;
      return {
        status: 200,
        text: request.url.endsWith("/user/new") ? "session" : "3\n",
      };
    }, "synthetic-token");
    const snapshot = await cloud.annotations(item, pages);
    assert.equal(snapshot.files.length, 0);
    assert.equal(snapshot.unchanged, false);
    assert.equal(
      (await cloud.annotations(item, pages, snapshot.signature)).unchanged,
      true,
    );
    assert.equal(requests, 3);
  });
  await test("Annotation page limits apply to marked pages, independently of the book page count", async () => {
    const pages = Array.from({ length: 2001 }, (_, i) => qaID(i + 10));
    let downloads = 0;
    const cloud = new ReadOnlyCloud(async (request) => {
      if (request.url.endsWith("/user/new"))
        return { status: 200, text: "session" };
      if (request.headers["rm-filename"]?.endsWith(".docSchema"))
        return {
          status: 200,
          text:
            "3\n" +
            pages
              .map((page) => `${"a".repeat(64)}:0:${qaID(2)}/${page}.rm:0:1\n`)
              .join(""),
        };
      downloads++;
      return { status: 200, text: "forbidden" };
    }, "synthetic-token");
    await assert.rejects(() => cloud.annotations(item, pages), /limits/);
    assert.equal(downloads, 0);
  });
  console.log(`${count} annotation tests passed`);
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
