import * as assert from "node:assert/strict";
import {
  App,
  TFile,
  getFrontMatterInfo,
  parseYaml,
  stringifyYaml,
} from "obsidian";
import { BookNoteSession } from "../src/notes/session";
function fixture() {
  const file = Object.assign(new TFile(), {
    path: "Books/Library/Synthetic.md",
  });
  const originalBody =
    "\n## My notes\n\nOriginal [[link]]\n\n## Other section\nKeep this.\n";
  let content = `---\n${stringifyYaml({ type: "book", title: "Synthetic", status: "Reading", rating: 3, liked: false, "remarkable-uuid": "synthetic", custom: "keep" })}---\n${originalBody}`;
  let currentFile: TFile | undefined = file;
  let writes = 0;
  let beforeProcess: (() => void) | undefined;
  let fail = false;
  const app = {
    vault: {
      getAbstractFileByPath: (path: string) =>
        currentFile?.path === path ? currentFile : null,
      read: async () => content,
      process: async (f: TFile, update: (text: string) => string) => {
        beforeProcess?.();
        if (fail) throw Error("Synthetic write failure");
        assert.equal(f, currentFile);
        const next = update(content);
        if (next !== content) {
          content = next;
          writes++;
        }
        return next;
      },
    },
  } as unknown as App;
  const changeProperties = (patch: Record<string, unknown>) => {
    const info = getFrontMatterInfo(content);
    content = `---\n${stringifyYaml({ ...parseYaml(info.frontmatter), ...patch })}---\n${content.slice(info.contentStart)}`;
  };
  return {
    app,
    file,
    originalBody,
    changeProperties,
    get content() {
      return content;
    },
    set content(value: string) {
      content = value;
    },
    get writes() {
      return writes;
    },
    set beforeProcess(fn: (() => void) | undefined) {
      beforeProcess = fn;
    },
    set fail(value: boolean) {
      fail = value;
    },
    replace() {
      currentFile = Object.assign(new TFile(), { path: file.path });
    },
    remove() {
      currentFile = undefined;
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
  await test("Body autosave preserves every latest property and the exact frontmatter prefix", async () => {
    const f = fixture(),
      s = await BookNoteSession.open(f.app, f.file, 60000);
    s.update(s.text.replace("Original", "Edited"));
    f.changeProperties({
      status: "Paused",
      rating: 4.5,
      liked: true,
      series: [{ name: "Cycle", position: 2 }],
      cover: "[[Manual.png]]",
      "remarkable-progress": 40,
      custom: "new",
      "metadata-updated": "latest",
      "litres-edition-id": "123",
      "openlibrary-work-id": "OL1W",
    });
    const prefix = f.content.slice(
      0,
      getFrontMatterInfo(f.content).contentStart,
    );
    await s.flush();
    assert.equal(s.error, undefined);
    assert.ok(f.content.startsWith(prefix));
    assert.ok(f.content.endsWith(f.originalBody.replace("Original", "Edited")));
    assert.equal(s.dirty, false);
  });
  await test("Changes made during the atomic transaction retain latest properties", async () => {
    const f = fixture(),
      s = await BookNoteSession.open(f.app, f.file, 60000);
    s.update("New text\n");
    f.beforeProcess = () =>
      f.changeProperties({
        status: "Finished",
        rating: 5,
        liked: true,
        "remarkable-page": 8,
      });
    await s.flush();
    const p = parseYaml(getFrontMatterInfo(f.content).frontmatter);
    assert.equal(p.status, "Finished");
    assert.equal(p.rating, 5);
    assert.equal(p.liked, true);
    assert.equal(p["remarkable-page"], 8);
    assert.equal(s.error, undefined);
  });
  await test("Concurrent body edits conflict without overwriting either version or losing the draft", async () => {
    const f = fixture(),
      s = await BookNoteSession.open(f.app, f.file, 60000);
    s.update("My draft\n");
    f.content = f.content.replace("Original", "External change");
    const external = f.content;
    await s.flush();
    assert.match(s.error!, /changed elsewhere/);
    assert.equal(s.bodyConflict, true);
    assert.equal(f.content, external);
    assert.equal(s.text, "My draft\n");
    assert.equal(s.dirty, true);
    assert.equal(f.writes, 0);
  });
  await test("Typing during an in-flight write is retained and saved by the next flush", async () => {
    const f = fixture(),
      s = await BookNoteSession.open(f.app, f.file, 60000);
    s.update("First\n");
    let once = true;
    f.beforeProcess = () => {
      if (once) {
        once = false;
        s.update("Second\n");
      }
    };
    await s.flush();
    await s.flush();
    assert.ok(f.content.endsWith("Second\n"));
    assert.equal(s.text, "Second\n");
    assert.equal(s.dirty, false);
    assert.equal(s.error, undefined);
  });
  await test("Debounced editing saves automatically without a Save action", async () => {
    const f = fixture(),
      s = await BookNoteSession.open(f.app, f.file, 5);
    s.update("Automatic\n");
    await new Promise((r) => setTimeout(r, 30));
    await s.flush();
    assert.ok(f.content.endsWith("Automatic\n"));
    assert.equal(f.writes, 1);
    await s.flush();
    assert.equal(f.writes, 1);
  });
  await test("Write errors retain the draft and a retry recovers", async () => {
    const f = fixture(),
      s = await BookNoteSession.open(f.app, f.file, 60000);
    s.update("Retry me\n");
    f.fail = true;
    await s.flush();
    assert.ok(s.error);
    assert.equal(s.text, "Retry me\n");
    assert.equal(f.writes, 0);
    f.fail = false;
    await s.retry();
    assert.equal(s.error, undefined);
    assert.ok(f.content.endsWith("Retry me\n"));
  });
  await test("Source rebinding, replacement and deletion cannot receive an old draft", async () => {
    for (const action of ["rebind", "replace", "remove"]) {
      const f = fixture(),
        s = await BookNoteSession.open(f.app, f.file, 60000);
      s.update("Kept draft\n");
      if (action === "rebind")
        f.changeProperties({ "remarkable-uuid": "other" });
      else if (action === "replace") f.replace();
      else f.remove();
      const before = f.content;
      await s.flush();
      assert.ok(s.error, action);
      assert.equal(f.content, before);
      assert.equal(s.text, "Kept draft\n");
    }
  });
  await test("Renaming the same note keeps its draft attached to the file identity", async () => {
    const f = fixture(),
      s = await BookNoteSession.open(f.app, f.file, 60000);
    s.update("After rename\n");
    f.file.path = "Books/Library/Renamed.md";
    await s.flush();
    assert.equal(s.error, undefined);
    assert.ok(f.content.endsWith("After rename\n"));
  });
  console.log(`${passed} book notes tests passed`);
}
void main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
