import { App, TFile, normalizePath, stringifyYaml } from "obsidian";
import { Book, Properties } from "../books";
import { applyMetadata, Candidate, Change, same } from "./catalog";
import { CatalogClient } from "./client";
import { bookPath, managedTitle, renameManagedBook } from "../book-names";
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
  ): Promise<string> {
    return this.serial(async () => {
      // Capture exactly what was reviewed; don't let live UI edits alter an in-flight transaction.
      const selected: Change[] = changes.map((c) => ({ ...c }));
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
        const file = this.app.vault.getAbstractFileByPath(existing.path);
        if (!(file instanceof TFile))
          throw new Error(
            "The book note moved or no longer exists. Reopen it and try again.",
          );
        let updated: Properties = {};
        await this.app.fileManager.processFrontMatter(file, (p) => {
          if (p.type !== "book")
            throw new Error("This note is no longer a book.");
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
        await renameManagedBook(this.app, file, updated);
        return file.path;
      }
      const idField = `${candidate.provider}-${candidate.scope === "edition" ? "edition" : "work"}-id`;
      const folder = normalizePath(this.folder());
      const duplicate = this.app.vault
        .getMarkdownFiles()
        .find(
          (f) =>
            f.path.startsWith(folder + "/") &&
            this.app.metadataCache.getFileCache(f)?.frontmatter?.[idField] ===
              candidate.id,
        );
      if (duplicate)
        throw new Error(
          "This catalog identity is already in your library. Open its note to update it.",
        );
      const p: Properties = {
        type: "book",
        status: "To read",
        "status-source": "default",
      };
      applyMetadata(p, selected, candidate, snapshot["metadata-field-sources"]);
      if (!p.title) p.title = candidate.title;
      // Identity belongs to the explicit selection even if no bibliographic field needed replacing.
      p[idField] = candidate.id;
      if (candidate.workId)
        p[`${candidate.provider}-work-id`] = candidate.workId;
      p["folio-managed-title"] = p.title;
      const path = bookPath(
        folder,
        p,
        (path) => !!this.app.vault.getAbstractFileByPath(path),
      );
      p["folio-managed-filename"] = path.split("/").pop();
      await this.ensureFolder(folder);
      await this.app.vault.create(path, `---\n${stringifyYaml(p)}---\n\n`);
      return path;
    });
  }
}
