import {
  App,
  normalizePath,
  TFile,
  getFrontMatterInfo,
  parseYaml,
} from "obsidian";
import { Properties } from "../books";
import { bookPath } from "../book-names";
import { Catalog } from "./cloud";
import { readingStatusPatch } from "./status";
import { catalogPresence, selectBooks, sourceProperties } from "./model";
export interface SyncSummary {
  created: number;
  updated: number;
  unchanged: number;
  conflicts: number;
  failed: number;
}
export class SourceRepository {
  private busy = false;
  readonly applied = new Map<string, TFile>();
  constructor(
    private app: App,
    private folder: () => string,
    private active: () => boolean = () => true,
  ) {}
  async apply(
    catalog: Catalog,
    rootID: string,
    tags: string[],
  ): Promise<SyncSummary> {
    if (this.busy) throw new Error("A reMarkable refresh is already running.");
    this.busy = true;
    try {
      this.applied.clear();
      const books = selectBooks(catalog.items, rootID, tags);
      const folder = normalizePath(this.folder()).replace(/\/$/, "");
      if (
        !folder ||
        folder.startsWith("/") ||
        folder.split("/").some((p) => p === ".." || p === ".")
      )
        throw new Error("Invalid book notes folder.");
      const indexed = new Map<string, TFile[]>();
      const snapshots = new Map<TFile, Properties>();
      for (const file of this.app.vault
        .getMarkdownFiles()
        .filter((f) => f.path.startsWith(folder + "/"))) {
        // Cache publication is asynchronous: it must never decide source identity.
        // Finish all reads before writes; an unreadable note could hold any UUID.
        if (!this.active()) throw new Error("reMarkable refresh cancelled.");
        let p: Properties;
        try {
          const info = getFrontMatterInfo(await this.app.vault.read(file));
          const parsed: unknown = info.exists
            ? parseYaml(info.frontmatter)
            : {};
          if (parsed && (typeof parsed !== "object" || Array.isArray(parsed)))
            throw new Error();
          p = (parsed ?? {}) as Properties;
        } catch {
          throw new Error(
            "A library note could not be read or has invalid frontmatter. No source notes were changed. Fix the note and retry.",
          );
        }
        snapshots.set(file, p);
        if (p?.type === "book" && typeof p["remarkable-uuid"] === "string") {
          const id = p["remarkable-uuid"];
          indexed.set(id, [...(indexed.get(id) || []), file]);
        }
      }
      const report: SyncSummary = {
        created: 0,
        updated: 0,
        unchanged: 0,
        conflicts: 0,
        failed: catalog.failed.length,
      };
      for (const book of books) {
        if (!this.active()) throw new Error("reMarkable refresh cancelled.");
        const matches = indexed.get(book.item.id) || [];
        if (matches.length > 1) {
          report.conflicts++;
          continue;
        }
        const values = sourceProperties(book);
        try {
          if (matches.length) {
            const current = snapshots.get(matches[0]);
            const desired = {
              ...values,
              ...readingStatusPatch(current || {}, book.position),
              "remarkable-position-stale": !book.position,
            };
            if (
              current &&
              Object.entries(desired).every(
                ([key, value]) =>
                  JSON.stringify(current[key]) === JSON.stringify(value),
              )
            ) {
              this.applied.set(book.item.id, matches[0]);
              report.unchanged++;
              continue;
            }
            let changed = false;
            await this.app.fileManager.processFrontMatter(
              matches[0],
              (p: Properties) => {
                if (!this.active())
                  throw new Error("reMarkable refresh cancelled.");
                if (p.type !== "book" || p["remarkable-uuid"] !== book.item.id)
                  throw new Error("Source identity changed.");
                const patch = {
                  ...values,
                  ...readingStatusPatch(p, book.position),
                };
                for (const [key, value] of Object.entries(patch))
                  if (JSON.stringify(p[key]) !== JSON.stringify(value)) {
                    p[key] = value;
                    changed = true;
                  }
                // A missing valid position leaves the last known snapshot intact, explicitly stale.
                const stale = !book.position;
                if (p["remarkable-position-stale"] !== stale) {
                  p["remarkable-position-stale"] = stale;
                  changed = true;
                }
              },
            );
            this.applied.set(book.item.id, matches[0]);
            report[changed ? "updated" : "unchanged"]++;
          } else {
            for (const part of folder
              .split("/")
              .map((_, i, parts) => parts.slice(0, i + 1).join("/")))
              if (!this.app.vault.getAbstractFileByPath(part))
                await this.app.vault.createFolder(part);
            const title =
              typeof book.item.metadata.visibleName === "string"
                ? book.item.metadata.visibleName
                : "Untitled book";
            const p: Properties = {
              type: "book",
              status: "To read",
              "status-source": "default",
              title,
              "folio-managed-title": title,
              ...values,
              "remarkable-position-stale": !book.position,
            };
            Object.assign(p, readingStatusPatch(p, book.position));
            const path = bookPath(
              folder,
              p,
              (path) => !!this.app.vault.getAbstractFileByPath(path),
            );
            p["folio-managed-filename"] = path.split("/").pop();
            const frontmatter = Object.entries(p)
              .filter(([, v]) => v !== undefined)
              .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
              .join("\n");
            const created = await this.app.vault.create(
              path,
              `---\n${frontmatter}\n---\n\n## My notes\n\n`,
            );
            this.applied.set(book.item.id, created);
            report.created++;
          }
        } catch {
          report.failed++;
        }
      }
      // Reconcile existing cards outside the selection too: filters are not absence.
      const selectedIDs = new Set(books.map((book) => book.item.id));
      const catalogIndex = new Map(
        catalog.items.map((item) => [item.id, item]),
      );
      for (const [id, matches] of indexed) {
        if (selectedIDs.has(id)) continue;
        if (matches.length !== 1) {
          report.conflicts++;
          continue;
        }
        if (!this.active()) throw new Error("reMarkable refresh cancelled.");
        const present = catalogPresence(
          catalogIndex,
          id,
          catalog.complete && catalog.failed.length === 0,
        );
        const patch: Properties =
          present === undefined
            ? { "remarkable-presence-stale": true }
            : {
                "remarkable-present": present,
                "remarkable-presence-stale": false,
              };
        const current = snapshots.get(matches[0]);
        if (
          current &&
          Object.entries(patch).every(([k, v]) => current[k] === v)
        ) {
          report.unchanged++;
          continue;
        }
        try {
          await this.app.fileManager.processFrontMatter(
            matches[0],
            (p: Properties) => {
              if (!this.active())
                throw new Error("reMarkable refresh cancelled.");
              if (p.type !== "book" || p["remarkable-uuid"] !== id)
                throw new Error("Source identity changed.");
              Object.assign(p, patch);
            },
          );
          report.updated++;
        } catch {
          report.failed++;
        }
      }
      // Missing/filtered/unavailable sources never delete or detach local cards.
      return report;
    } finally {
      this.busy = false;
    }
  }
}
