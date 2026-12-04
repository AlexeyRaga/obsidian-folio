import {
  App,
  TFile,
  normalizePath,
  stringifyYaml,
  getFrontMatterInfo,
  parseYaml,
} from "obsidian";
import { Book, Properties } from "../books";
import {
  applyMetadata,
  bindCatalogIdentity,
  Candidate,
  Change,
  same,
} from "./catalog";
import { CatalogClient } from "./client";
import { bookPath, managedTitle, renameManagedBook } from "../book-names";
import { assertBookIdentity } from "./identity";
export class MetadataRepository {
  constructor(
    private app: App,
    private client: CatalogClient,
    private folder: () => string,
  ) {}
  private pending = Promise.resolve();
  private serial<T>(job: () => Promise<T>): Promise<T> {
    const next = this.pending.then(job);
    this.pending = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
  private async ensureFolder(path: string): Promise<void> {
    let cursor = "";
    for (const part of normalizePath(path).split("/")) {
      cursor = cursor ? `${cursor}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(cursor))
        await this.app.vault.createFolder(cursor);
    }
  }
  private async assertNotDuplicate(
    folder: string,
    key: string,
    id: string,
  ): Promise<void> {
    // Add is infrequent. Read authoritative frontmatter rather than maintain a
    // second writable identity index or wait for asynchronous cache publication.
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!file.path.startsWith(folder + "/")) continue;
      const info = getFrontMatterInfo(await this.app.vault.read(file));
      if (!info.exists) continue;
      const p: unknown = parseYaml(info.frontmatter);
      if (
        p &&
        typeof p === "object" &&
        !Array.isArray(p) &&
        "type" in p &&
        p.type === "book" &&
        key in p &&
        (p as Properties)[key] === id
      )
        throw new Error(
          "This catalog identity is already in your library. Open its note to update it.",
        );
    }
  }
  async coverFile(url: string): Promise<string> {
    const { data, ext } = await this.client.cover(url);
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
    )
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const path = `Books/Covers/folio-${hash}.${ext}`;
    await this.ensureFolder("Books/Covers");
    if (!this.app.vault.getAbstractFileByPath(path))
      await this.app.vault.createBinary(path, data);
    return `[[${path}]]`;
  }
  async apply(
    candidate: Candidate,
    changes: Change[],
    snapshot: Properties,
    existing?: Book,
    coverURL?: string,
  ): Promise<{ path: string; filenameUpdateFailed?: true }> {
    // Capture before enqueueing, including nested field values and provenance.
    candidate = structuredClone(candidate);
    snapshot = structuredClone(snapshot);
    const selected = structuredClone(changes);
    const file = existing
      ? this.app.vault.getAbstractFileByPath(existing.path)
      : undefined;
    return this.serial(async () => {
      const folder = normalizePath(this.folder()).replace(/\/$/, "");
      const idField = `${candidate.provider}-${candidate.scope === "edition" ? "edition" : "work"}-id`;
      if (existing) {
        if (
          !(file instanceof TFile) ||
          this.app.vault.getAbstractFileByPath(file.path) !== file
        )
          throw new Error(
            "The book note moved or no longer exists. Reopen it and try again.",
          );
      } else {
        if (
          !folder ||
          folder.startsWith("/") ||
          folder.split("/").some((p) => !p || p === "." || p === "..")
        )
          throw new Error("Invalid book notes folder.");
        await this.assertNotDuplicate(folder, idField, candidate.id);
      }
      const beforeCover = snapshot.cover;
      // Validate the preview before downloading. Check live conflicts inside the frontmatter callback.
      applyMetadata(
        { ...snapshot },
        selected,
        candidate,
        snapshot["metadata-field-sources"],
      );
      if (coverURL) candidate = { ...candidate, coverUrls: [coverURL] };
      if (coverURL)
        selected.push({
          key: "cover",
          before: beforeCover,
          after: await this.coverFile(coverURL),
          selected: true,
        });
      if (existing) {
        if (
          !(file instanceof TFile) ||
          this.app.vault.getAbstractFileByPath(file.path) !== file
        )
          throw new Error(
            "The book note moved or no longer exists. Reopen it and try again.",
          );
        let updated: Properties = {};
        await this.app.fileManager.processFrontMatter(file, (p) => {
          if (this.app.vault.getAbstractFileByPath(file.path) !== file)
            throw new Error(
              "The book note was replaced. Reopen it and try again.",
            );
          assertBookIdentity(p, snapshot);
          if (coverURL)
            for (const key of ["cover-source", "cover-url", "cover-edition"])
              if (!same(p[key], snapshot[key]))
                throw new Error(
                  "Cover metadata changed after preview. Review it again.",
                );
          const updateTitle =
            selected.some((c) => c.key === "title" && c.selected) &&
            (managedTitle(p) || !p.title);
          applyMetadata(
            p,
            selected,
            candidate,
            snapshot["metadata-field-sources"],
          );
          if (updateTitle) p["folio-managed-title"] = p.title;
          updated = structuredClone(p);
        });
        try {
          await renameManagedBook(this.app, file, updated);
        } catch {
          return { path: file.path, filenameUpdateFailed: true };
        }
        return { path: file.path };
      }
      const p: Properties = {
        type: "book",
        status: "To read",
        "status-source": "default",
      };
      applyMetadata(p, selected, candidate, snapshot["metadata-field-sources"]);
      if (!p.title) p.title = candidate.title;
      // Identity belongs to the explicit selection even if no bibliographic field needed replacing.
      bindCatalogIdentity(p, candidate);
      p["folio-managed-title"] = p.title;
      const path = bookPath(
        folder,
        p,
        (path) => !!this.app.vault.getAbstractFileByPath(path),
      );
      p["folio-managed-filename"] = path.split("/").pop();
      await this.ensureFolder(folder);
      await this.app.vault.create(path, `---\n${stringifyYaml(p)}---\n\n`);
      return { path };
    });
  }
}
