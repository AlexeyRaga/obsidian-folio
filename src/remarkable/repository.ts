import {
  App,
  normalizePath,
  TFile,
  getFrontMatterInfo,
  parseYaml,
} from "obsidian";
import { Properties, Book, readBook } from "../books";
import { bookPath } from "../book-names";
import { Catalog } from "./cloud";
import { readingStatusPatch } from "./status";
import {
  catalogPresence,
  selectBooks,
  SourceBook,
  sourceProperties,
} from "./model";
export interface SyncSummary {
  created: number;
  updated: number;
  unchanged: number;
  conflicts: number;
  failed: number;
}
export interface SourceReview {
  source: SourceBook;
  existing?: string;
  candidates: Book[];
  canKeepSeparate: boolean;
}

function titleKey(value: unknown): string {
  return typeof value === "string"
    ? value
        .normalize("NFC")
        .trim()
        .replace(/\.(epub|pdf)$/i, "")
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase()
    : "";
}

function reviewFor(
  source: SourceBook,
  owners: Book[],
  sameTitle: Book[],
): SourceReview | undefined {
  // The receiving note records the original path before it takes ownership.
  // A failed second write can then be retried without treating arbitrary UUID
  // conflicts as a repair that the user already started.
  if (owners.length === 2) {
    const target = owners.find((book) =>
      owners.some(
        (other) =>
          other !== book &&
          book.properties["remarkable-link-from"] === other.path,
      ),
    );
    const original = owners.find((book) => book !== target);
    if (target && original)
      return {
        source,
        existing: original.path,
        candidates: [target],
        canKeepSeparate: false,
      };
    return;
  }
  if (owners.length > 1) return;
  const owner = owners[0];
  if (owner?.properties["remarkable-link-reviewed"] === true) return;
  const candidates = sameTitle.filter(
    (book) => !book.properties["remarkable-uuid"],
  );
  if (owner ? !candidates.length : !sameTitle.length) return;
  return { source, existing: owner?.path, candidates, canKeepSeparate: true };
}

export class SourceRepository {
  private busy = false;
  readonly reviews: SourceReview[] = [];
  readonly applied = new Map<string, TFile>();
  constructor(
    private app: App,
    private folder: () => string,
    private active: () => boolean = () => true,
  ) {}
  private async library() {
    const folder = normalizePath(this.folder()).replace(/\/$/, "");
    if (
      !folder ||
      folder.startsWith("/") ||
      folder.split("/").some((p) => p === ".." || p === ".")
    )
      throw new Error("Invalid book notes folder.");
    const files = new Map<string, TFile>();
    const indexed = new Map<string, Book[]>();
    const titles = new Map<string, Book[]>();
    // Complete authoritative reads before writes. Obsidian publishes its
    // metadata cache asynchronously.
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!file.path.startsWith(folder + "/")) continue;
      this.assertActive();
      let properties: Properties;
      try {
        const info = getFrontMatterInfo(await this.app.vault.read(file));
        const parsed: unknown = info.exists ? parseYaml(info.frontmatter) : {};
        if (parsed && (typeof parsed !== "object" || Array.isArray(parsed)))
          throw new Error();
        properties = (parsed ?? {}) as Properties;
      } catch {
        throw new Error(
          "A library note could not be read or has invalid frontmatter. No source notes were changed. Fix the note and retry.",
        );
      }
      const book = readBook(file.path, properties);
      if (!book) continue;
      files.set(file.path, file);
      const id = properties["remarkable-uuid"];
      if (typeof id === "string" && id)
        indexed.set(id, [...(indexed.get(id) || []), book]);
      const key = titleKey(book.title);
      if (key) titles.set(key, [...(titles.get(key) || []), book]);
    }
    return { folder, files, indexed, titles };
  }

  private assertActive(): void {
    if (!this.active()) throw new Error("reMarkable refresh cancelled.");
  }

  private async create(folder: string, book: SourceBook, separate = false) {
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
      ...sourceProperties(book),
      "remarkable-position-stale": !book.position,
    };
    if (separate) p["remarkable-link-reviewed"] = true;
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
    this.assertActive();
    return this.app.vault.create(
      path,
      `---\n${frontmatter}\n---\n\n## My notes\n\n`,
    );
  }

  async resolve(review: SourceReview, targetPath?: string): Promise<void> {
    if (this.busy) throw new Error("A reMarkable refresh is already running.");
    this.busy = true;
    try {
      const { folder, files, indexed, titles } = await this.library();
      this.assertActive();
      const book = review.source;
      const id = book.item.id;
      const owners = indexed.get(id) || [];
      const current = reviewFor(
        book,
        owners,
        titles.get(titleKey(book.item.metadata.visibleName)) || [],
      );
      const changed =
        "Book links changed. Refresh reMarkable and review again.";
      if (!current || current.existing !== review.existing)
        throw new Error(changed);
      const original = current.existing
        ? files.get(current.existing)
        : undefined;
      if (targetPath === undefined) {
        if (!current.canKeepSeparate) throw new Error(changed);
        if (!original) {
          await this.create(folder, book, true);
          return;
        }
        await this.app.fileManager.processFrontMatter(original, (p) => {
          this.assertActive();
          if (p.type !== "book" || p["remarkable-uuid"] !== id)
            throw new Error(changed);
          p["remarkable-link-reviewed"] = true;
        });
        return;
      }
      const preview = review.candidates.find(
        (candidate) => candidate.path === targetPath,
      );
      const candidate = current.candidates.find(
        (choice) => choice.path === targetPath,
      );
      const target = files.get(targetPath);
      if (!preview || !candidate || !target) throw new Error(changed);
      const identityKeys = [
        "title",
        "author",
        "isbn",
        "published",
        "language",
        "series",
        "position-in-series",
        "litres-work-id",
        "litres-edition-id",
        "openlibrary-work-id",
        "openlibrary-edition-id",
      ];
      const sameIdentity = (p: Properties) =>
        identityKeys.every(
          (key) =>
            JSON.stringify(p[key]) === JSON.stringify(preview.properties[key]),
        );
      if (!sameIdentity(candidate.properties)) throw new Error(changed);
      const previous = owners.find(
        (owner) => owner.path === current.existing,
      )?.properties;
      if (owners.length !== 2) {
        await this.app.fileManager.processFrontMatter(target, (p) => {
          this.assertActive();
          if (p.type !== "book" || p["remarkable-uuid"] || !sameIdentity(p))
            throw new Error(changed);
          const transferred: Properties = {};
          for (const key of [
            "remarkable-page",
            "remarkable-page-count",
            "remarkable-page-id",
            "remarkable-progress",
            "remarkable-last-opened",
            "remarkable-annotations",
            "remarkable-annotation-empty-signature",
          ]) {
            if (previous?.[key] !== undefined && p[key] === undefined)
              transferred[key] = previous[key];
          }
          Object.assign(
            p,
            transferred,
            sourceProperties(book),
            readingStatusPatch(p, book.position),
            {
              "remarkable-position-stale": !book.position,
              "remarkable-link-reviewed": true,
            },
          );
          if (original) p["remarkable-link-from"] = original.path;
        });
      }
      if (original) {
        // Keep the original note and its properties as a record in-place so
        // inbound links and any independent edits survive.
        await this.app.fileManager.processFrontMatter(original, (p) => {
          this.assertActive();
          if (p.type !== "book" || p["remarkable-uuid"] !== id)
            throw new Error(changed);
          p.type = "jacket-linked-source";
          p["jacket-linked-book"] = `[[${target.path.replace(/\.md$/, "")}]]`;
        });
      }
    } finally {
      this.busy = false;
    }
  }

  async unlink(
    path: string,
    id: string,
    suspend: () => Promise<void>,
  ): Promise<void> {
    if (this.busy) throw new Error("A reMarkable refresh is already running.");
    this.busy = true;
    try {
      const { files, indexed } = await this.library();
      const owners = indexed.get(id) || [];
      const file = files.get(path);
      if (!file || owners.length !== 1 || owners[0].path !== path)
        throw new Error(
          "The reader link changed or is shared by several cards. Review the source links first.",
        );
      this.assertActive();
      await suspend();
      try {
        await this.app.fileManager.processFrontMatter(file, (p: Properties) => {
          this.assertActive();
          if (
            file.path !== path ||
            p.type !== "book" ||
            p["remarkable-uuid"] !== id
          )
            throw new Error("Source identity changed.");
          for (const key of Object.keys(p))
            if (key.startsWith("remarkable-")) delete p[key];
          if (
            p["status-source"] === "remarkable-initial" ||
            p["status-source"] === "remarkable-progress"
          )
            delete p["status-source"];
        });
      } catch {
        throw new Error(
          "Sync is paused for this document. The link could not be removed. Reopen the book and retry unlinking.",
        );
      }
    } finally {
      this.busy = false;
    }
  }

  async apply(
    catalog: Catalog,
    rootID: string,
    tags: string[],
    unlinked: ReadonlySet<string> = new Set(),
  ): Promise<SyncSummary> {
    if (this.busy) throw new Error("A reMarkable refresh is already running.");
    this.busy = true;
    try {
      this.applied.clear();
      this.reviews.length = 0;
      const books = selectBooks(catalog.items, rootID, tags).filter(
        (book) => !unlinked.has(book.item.id),
      );
      const { folder, files, indexed, titles } = await this.library();
      const report: SyncSummary = {
        created: 0,
        updated: 0,
        unchanged: 0,
        conflicts: 0,
        failed: catalog.failed.length,
      };
      for (const book of books) {
        if (!this.active()) throw new Error("reMarkable refresh cancelled.");
        const owners = indexed.get(book.item.id) || [];
        const review = reviewFor(
          book,
          owners,
          titles.get(titleKey(book.item.metadata.visibleName)) || [],
        );
        if (review?.candidates.length) {
          this.reviews.push(review);
          if (!owners.length) continue;
        }
        const matches = owners.map((owner) => files.get(owner.path)!);
        if (matches.length > 1) {
          report.conflicts++;
          continue;
        }
        const values = sourceProperties(book);
        try {
          if (matches.length) {
            const current = owners[0].properties;
            const desired = {
              ...values,
              ...readingStatusPatch(current, book.position),
              "remarkable-position-stale": !book.position,
            };
            if (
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
            const created = await this.create(folder, book);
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
      for (const [id, owners] of indexed) {
        const matches = owners.map((owner) => files.get(owner.path)!);
        if (selectedIDs.has(id) || unlinked.has(id)) continue;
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
        const current = owners[0].properties;
        if (Object.entries(patch).every(([k, v]) => current[k] === v)) {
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
