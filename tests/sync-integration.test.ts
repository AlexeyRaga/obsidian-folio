import { Notice } from "./integration-obsidian-stub";
import * as assert from "node:assert/strict";
import {
  App,
  TFile,
  getFrontMatterInfo,
  parseYaml,
  stringifyYaml,
} from "obsidian";
import { Properties } from "../src/books";
import { CloudTransport } from "../src/remarkable/cloud";
import {
  RemarkableIntegration,
  SourceSettings,
} from "../src/remarkable/integration";
import { SyncSchedule } from "../src/remarkable/schedule";
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hash = (n: number) => n.toString(16).padStart(64, "0");
const index = (entries: [string, number][]) =>
  "3\n" + entries.map(([name, n]) => `${hash(n)}:0:${name}:0:10\n`).join("");
function fixture() {
  const notes = new Map<string, { file: TFile; p: Properties; body: string }>();
  const folders = new Set(["Books", "Books/Library", "Books/Annotations"]);
  const oldCheckpoint = new Date(Date.now() - 60000).toISOString();
  const settings: SourceSettings = {
    rootFolder: id(1),
    includeTags: [],
    syncAnnotations: false,
    lastSyncAt: oldCheckpoint,
  };
  const faults = {
    catalog: false,
    card: false,
    annotations: false,
    root: false,
    cacheUnavailable: false,
    readFailure: false,
  };
  const saved: SourceSettings[] = [];
  const app = {
    secretStorage: {
      getSecret: (key: string) =>
        key === "jacket-remarkable-device-token" ? "synthetic-token" : null,
      setSecret: () => {},
    },
    vault: {
      getMarkdownFiles: () => [...notes.values()].map((n) => n.file),
      getAbstractFileByPath: (path: string) =>
        notes.get(path)?.file ?? (folders.has(path) ? {} : null),
      createFolder: async (path: string) => {
        folders.add(path);
      },
      create: async (path: string, text: string) => {
        if (faults.card) throw new Error("Synthetic write failure");
        assert.ok(!notes.has(path));
        const file = Object.assign(new TFile(), { path });
        const info = getFrontMatterInfo(text);
        notes.set(path, {
          file,
          p: parseYaml(info.frontmatter),
          body: text.slice(info.contentStart),
        });
        return file;
      },
      read: async (file: TFile) => {
        if (faults.readFailure) throw new Error("Synthetic read failure");
        const n = notes.get(file.path)!;
        return `---\n${stringifyYaml(n.p)}---\n${n.body}`;
      },
    },
    metadataCache: {
      getFileCache: (file: TFile) =>
        faults.cacheUnavailable
          ? undefined
          : { frontmatter: notes.get(file.path)!.p },
    },
    fileManager: {
      processFrontMatter: async (
        file: TFile,
        update: (p: Properties) => void,
      ) => {
        const n = notes.get(file.path)!;
        const p = structuredClone(n.p);
        update(p);
        n.p = p;
      },
    },
  } as unknown as App;
  const transport: CloudTransport = async (request) => {
    assert.ok(
      !/\.(epub|pdf)(?:$|[/?])/i.test(
        request.headers["rm-filename"] ?? request.url,
      ),
    );
    const response = (text: string, status = 200) => ({ status, text });
    if (request.url.endsWith("/user/new")) return response("synthetic-session");
    if (request.url.endsWith("/root"))
      return faults.root
        ? response("", 503)
        : response(JSON.stringify({ hash: hash(99), schemaVersion: 3 }));
    switch (request.headers["rm-filename"]) {
      case "root.docSchema":
        return response(
          index([
            [id(1), 1],
            [id(2), 2],
          ]),
        );
      case `${id(1)}.docSchema`:
        return response(index([[`${id(1)}.metadata`, 3]]));
      case `${id(2)}.docSchema`:
        return response(
          index([
            [`${id(2)}.metadata`, 4],
            [`${id(2)}.content`, 5],
          ]),
        );
      case `${id(1)}.metadata`:
        return response(
          JSON.stringify({
            type: "CollectionType",
            parent: "",
            visibleName: "Books",
          }),
        );
      case `${id(2)}.metadata`:
        return faults.catalog
          ? response("", 503)
          : response(
              JSON.stringify({
                type: "DocumentType",
                parent: id(1),
                visibleName: "Synthetic book",
                lastOpenedPage: 0,
              }),
            );
      case `${id(2)}.content`:
        return response(
          JSON.stringify({
            fileType: "epub",
            pages: faults.annotations ? ["invalid"] : [id(10), id(11)],
          }),
        );
      default:
        throw new Error("Unexpected Cloud request");
    }
  };
  const integration = new RemarkableIntegration(
    app,
    settings,
    async () => {
      saved.push(structuredClone(settings));
    },
    () => "Books/Library",
    undefined,
    transport,
  );
  return { settings, faults, saved, notes, oldCheckpoint, integration };
}
let passed = 0;
async function test(name: string, run: () => Promise<void>) {
  await run();
  passed++;
  console.log("PASS " + name);
}
async function main() {
  await test("Partial catalog failure persists a retry without advancing the successful checkpoint", async () => {
    const f = fixture();
    try {
      f.faults.catalog = true;
      assert.equal(await f.integration.refresh(), false);
      assert.equal(f.settings.lastSyncAt, f.oldCheckpoint);
      assert.equal(f.settings.retryPending, true);
      assert.ok(f.settings.lastAttemptAt);
      assert.equal(f.saved.at(-1)?.retryPending, true);
      assert.equal(f.notes.size, 0);
    } finally {
      f.integration.dispose();
    }
  });
  await test("Card write failure remains retryable and a later successful run clears it", async () => {
    const f = fixture();
    try {
      f.faults.card = true;
      assert.equal(await f.integration.refresh(), false);
      assert.equal(f.settings.retryPending, true);
      assert.equal(f.settings.lastSyncAt, f.oldCheckpoint);
      f.faults.card = false;
      assert.equal(await f.integration.refresh(), true);
      assert.equal(f.settings.retryPending, false);
      assert.notEqual(f.settings.lastSyncAt, f.oldCheckpoint);
      assert.equal(f.saved.at(-1)?.retryPending, false);
      assert.equal(f.notes.size, 1);
    } finally {
      f.integration.dispose();
    }
  });
  await test("Annotation failure preserves the successful card and requests a retry", async () => {
    const f = fixture();
    try {
      f.settings.syncAnnotations = true;
      f.faults.annotations = true;
      assert.equal(await f.integration.refresh(), false);
      assert.equal(f.settings.lastSyncAt, f.oldCheckpoint);
      assert.equal(f.settings.retryPending, true);
      assert.equal(f.notes.size, 1);
      const note = [...f.notes.values()][0];
      assert.equal(note.p["remarkable-uuid"], id(2));
      assert.match(note.body, /My notes/);
    } finally {
      f.integration.dispose();
    }
  });
  await test("A transport failure records an attempt while keeping the prior success", async () => {
    const f = fixture();
    try {
      f.faults.root = true;
      assert.equal(await f.integration.refresh(), false);
      assert.equal(f.settings.lastSyncAt, f.oldCheckpoint);
      assert.equal(f.saved.at(-1)?.retryPending, true);
      assert.ok(f.saved.at(-1)?.lastAttemptAt);
    } finally {
      f.integration.dispose();
    }
  });
  await test("A partial manual refresh retries after fifteen minutes despite a recent success", async () => {
    const f = fixture();
    let now = Date.now(),
      calls = 0;
    const schedule = new SyncSchedule(
      () => ({ ...f.settings, enabled: true, ready: true, busy: false }),
      async () => {
        calls++;
        return f.integration.refresh(true);
      },
      () => now,
    );
    try {
      f.faults.catalog = true;
      await f.integration.refresh();
      const attempted = Date.parse(f.settings.lastAttemptAt!);
      now = attempted + 15 * 60000 - 1;
      await schedule.check();
      assert.equal(calls, 0);
      f.faults.catalog = false;
      now++;
      await schedule.check();
      assert.equal(calls, 1);
      assert.equal(f.settings.retryPending, false);
      now++;
      await schedule.check();
      assert.equal(calls, 1);
    } finally {
      schedule.stop();
      f.integration.dispose();
    }
  });
  await test("Manual source identity conflicts require review without a transient retry loop", async () => {
    const f = fixture();
    try {
      await f.integration.refresh();
      const original = [...f.notes.values()][0],
        path = "Books/Library/Copy.md";
      f.notes.set(path, {
        ...original,
        file: Object.assign(new TFile(), { path }),
        p: structuredClone(original.p),
      });
      assert.equal(await f.integration.refresh(), true);
      assert.equal(f.settings.retryPending, false);
      assert.equal(f.notes.size, 2);
    } finally {
      f.integration.dispose();
    }
  });
  await test("Successful background sync is silent; manual refresh and background failures notify", async () => {
    const f = fixture();
    try {
      Notice.messages.length = 0;
      assert.equal(await f.integration.refresh(true), true);
      assert.equal(Notice.messages.length, 0);
      assert.equal(await f.integration.refresh(true), true);
      assert.equal(Notice.messages.length, 0);
      await f.integration.refresh();
      assert.equal(Notice.messages.length, 1);
      Notice.messages.length = 0;
      f.faults.root = true;
      await f.integration.refresh(true);
      assert.equal(Notice.messages.length, 1);
      Notice.messages.length = 0;
      f.faults.root = false;
      f.faults.catalog = true;
      await f.integration.refresh(true);
      assert.equal(Notice.messages.length, 1);
    } finally {
      f.integration.dispose();
    }
  });
  await test("Repeated source sync cannot duplicate cards while Obsidian metadata cache is unpublished", async () => {
    const f = fixture();
    try {
      f.faults.cacheUnavailable = true;
      assert.equal(await f.integration.refresh(), true);
      assert.equal(f.notes.size, 1);
      const original = [...f.notes.values()][0];
      original.body = "Manual text [[link]]\n";
      original.p.rating = 4.5;
      original.p.status = "Paused";
      assert.equal(await f.integration.refresh(), true);
      assert.equal(
        f.notes.size,
        1,
        "Source UUID must be resolved from authoritative note properties",
      );
      assert.equal(original.body, "Manual text [[link]]\n");
      assert.equal(original.p.rating, 4.5);
      assert.equal(original.p.status, "Paused");
    } finally {
      f.integration.dispose();
    }
  });
  await test("Unreadable local identity aborts source apply before creating or rewriting any card", async () => {
    const f = fixture();
    try {
      await f.integration.refresh();
      const before = JSON.stringify(
        [...f.notes.values()].map((n) => ({
          path: n.file.path,
          p: n.p,
          body: n.body,
        })),
      );
      f.faults.readFailure = true;
      assert.equal(await f.integration.refresh(), false);
      assert.equal(f.settings.retryPending, true);
      assert.equal(
        JSON.stringify(
          [...f.notes.values()].map((n) => ({
            path: n.file.path,
            p: n.p,
            body: n.body,
          })),
        ),
        before,
      );
      f.faults.readFailure = false;
      assert.equal(await f.integration.refresh(), true);
      assert.equal(f.notes.size, 1);
    } finally {
      f.integration.dispose();
    }
  });
  await test("Unpublished duplicate source identities are conflicts, not a third card", async () => {
    const f = fixture();
    try {
      await f.integration.refresh();
      const original = [...f.notes.values()][0];
      const path = "Books/Library/Conflicting copy.md";
      f.notes.set(path, {
        file: Object.assign(new TFile(), { path }),
        p: structuredClone(original.p),
        body: "Manual duplicate",
      });
      const before = JSON.stringify(
        [...f.notes.values()].map((n) => ({ p: n.p, body: n.body })),
      );
      f.faults.cacheUnavailable = true;
      Notice.messages.length = 0;
      assert.equal(await f.integration.refresh(true), true);
      assert.equal(f.notes.size, 2);
      assert.equal(
        JSON.stringify(
          [...f.notes.values()].map((n) => ({ p: n.p, body: n.body })),
        ),
        before,
      );
      assert.match(Notice.messages.at(-1)!, /1 conflicts/);
    } finally {
      f.integration.dispose();
    }
  });
  console.log(`${passed} sync integration tests passed`);
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
