import {
  addIcon,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  normalizePath,
} from "obsidian";
import { applyUserPatch, Book, readBook, UserPatch } from "./books";
import { BookNoteSession } from "./notes/session";
import { UUID } from "./remarkable/cloud";
import { Candidate } from "./metadata/catalog";
import { SeriesEdit } from "./metadata/series-editor";
import { SeriesBrowser } from "./ui/series-browser";
import { seriesIdentity } from "./series";
import { SeriesEditor } from "./ui/series-editor";
import { seriesMemberships } from "./books";
import { CatalogClient } from "./metadata/client";
import { LocalCoverRepository } from "./metadata/local-cover";
import { LocalCoverModal } from "./ui/local-cover";
import { MetadataRepository } from "./metadata/repository";
import { renameManagedBook } from "./book-names";
import { BatchCoversModal } from "./ui/batch-covers";
import { CatalogModal } from "./ui/catalog";
import {
  RemarkableIntegration,
  SourceSettings,
} from "./remarkable/integration";
import { JACKET_ICON, JACKET_ICON_SVG } from "./ui/icon";
import { JacketView, JACKET_VIEW as VIEW } from "./ui/library";
interface Settings {
  libraryFolder: string;
  libraryLayout: "grid" | "dense" | "list";
  librarySort: "title" | "author" | "rating";
  librarySortFlip: boolean;
  libraryGroupSeries: boolean;
  remarkable: SourceSettings;
}
export default class JacketPlugin extends Plugin {
  private dialogs = new Set<CatalogModal>();
  private localCoverDialogs = new Set<LocalCoverModal>();
  chooseLocalCover(book: Book): void {
    const modal: LocalCoverModal = new LocalCoverModal(
      this.app,
      book,
      new LocalCoverRepository(this.app),
      () => this.localCoverDialogs.delete(modal),
    );
    this.localCoverDialogs.add(modal);
    modal.open();
  }
  private seriesDialogs = new Set<SeriesEditor>();
  editSeries(book: Book): void {
    try {
      const names = [
        ...new Set(
          this.books().flatMap((b) =>
            seriesMemberships(b.properties).map((s) => s.name),
          ),
        ),
      ].sort((a, b) => a.localeCompare(b));
      const modal: SeriesEditor = new SeriesEditor(
        this.app,
        book,
        names,
        new SeriesEdit(this.app, book),
        () => this.seriesDialogs.delete(modal),
      );
      this.seriesDialogs.add(modal);
      modal.open();
    } catch {
      new Notice(
        "Jacket: could not open the series editor. Reopen the book and try again.",
      );
    }
  }
  private seriesBrowsers = new Set<SeriesBrowser>();
  browseSeries(book: Book, name: string, identity?: string): void {
    const modal: SeriesBrowser = new SeriesBrowser(
      this.app,
      name,
      identity ?? seriesIdentity(book, name),
      this.catalog,
      () => this.books(),
      (candidate, closed) =>
        this.catalogDialog(undefined, false, closed, candidate, false),
      () => this.seriesBrowsers.delete(modal),
      async (book, candidate, target) => {
        await new SeriesEdit(this.app, book).addFromCatalog(candidate, target);
      },
    );
    this.seriesBrowsers.add(modal);
    modal.open();
  }
  private coverBatch?: BatchCoversModal;
  async organizeFilenames(): Promise<{ renamed: number; failed: number }> {
    const report = { renamed: 0, failed: 0 };
    for (const book of this.books()) {
      const file = this.app.vault.getAbstractFileByPath(book.path);
      if (!(file instanceof TFile)) continue;
      try {
        if (await renameManagedBook(this.app, file, book.properties))
          report.renamed++;
      } catch {
        report.failed++;
      }
    }
    return report;
  }
  fillDetails(): void {
    this.batchCovers();
  }
  batchCovers(): void {
    if (this.coverBatch) {
      this.coverBatch.open();
      return;
    }
    this.coverBatch = new BatchCoversModal(
      this.app,
      this.books(),
      this.catalog,
      this.metadata,
      () => this.books(),
      (book, done, candidate) =>
        this.catalogDialog(book, false, done, candidate),
      () => {},
    );
    this.coverBatch.open();
  }
  onunload(): void {
    this.remarkable?.dispose();
    for (const modal of this.seriesBrowsers) modal.close();
    this.seriesBrowsers.clear();
    this.coverBatch?.close();
    for (const modal of this.seriesDialogs) modal.close();
    this.seriesDialogs.clear();
    for (const modal of this.dialogs) modal.close();
    this.dialogs.clear();
    for (const modal of this.localCoverDialogs) modal.close();
    this.localCoverDialogs.clear();
  }
  catalog = new CatalogClient();
  metadata!: MetadataRepository;
  remarkable!: RemarkableIntegration;
  readonly noteDrafts = new Map<TFile, BookNoteSession>();
  readerSyncHealthy(): boolean {
    return this.settings.remarkable.retryPending !== true;
  }
  hasReaderMatch(path: string): boolean {
    return this.remarkable.hasBookReview(path);
  }
  unlinkReader(book: Book): void {
    this.remarkable.confirmUnlink(book);
  }
  reviewReaderMatch(path: string): void {
    this.remarkable.openBookReview(path);
  }
  readerConnected(): boolean {
    return this.remarkable?.isConnected() ?? false;
  }
  catalogDialog(
    existing?: Book,
    coverOnly = false,
    closed?: () => void,
    candidate?: Candidate,
    hydrated = true,
  ): void {
    const modal: CatalogModal = new CatalogModal(
      this.app,
      this.catalog,
      this.metadata,
      existing,
      coverOnly,
      () => {
        this.dialogs.delete(modal);
        closed?.();
      },
      candidate,
      hydrated,
    );
    this.dialogs.add(modal);
    modal.open();
  }
  settings: Settings = {
    libraryFolder: "Books/Library",
    libraryLayout: "grid",
    librarySort: "title",
    librarySortFlip: false,
    libraryGroupSeries: false,
    remarkable: { rootFolder: "", includeTags: [], syncAnnotations: true },
  };
  async saveViewPreferences(
    layout: "grid" | "dense" | "list",
    sort: string,
    flip: boolean,
    groupSeries = this.settings.libraryGroupSeries,
  ): Promise<void> {
    this.settings.libraryLayout = layout;
    this.settings.librarySort = sort as Settings["librarySort"];
    this.settings.librarySortFlip = flip;
    this.settings.libraryGroupSeries = groupSeries;
    try {
      await this.saveData(this.settings);
    } catch {
      new Notice("Jacket: could not save view preferences.");
    }
  }
  async onload(): Promise<void> {
    this.metadata = new MetadataRepository(
      this.app,
      this.catalog,
      () => this.settings.libraryFolder,
    );
    const saved: unknown = await this.loadData();
    if (
      saved &&
      typeof saved === "object" &&
      "libraryFolder" in saved &&
      typeof saved.libraryFolder === "string"
    )
      this.settings.libraryFolder = saved.libraryFolder;
    if (saved && typeof saved === "object") {
      const preferences = saved as Record<string, unknown>;
      if (typeof preferences.libraryGroupSeries === "boolean")
        this.settings.libraryGroupSeries = preferences.libraryGroupSeries;
      if (["grid", "dense", "list"].includes(String(preferences.libraryLayout)))
        this.settings.libraryLayout =
          preferences.libraryLayout as Settings["libraryLayout"];
      if (
        ["title", "author", "rating"].includes(String(preferences.librarySort))
      )
        this.settings.librarySort =
          preferences.librarySort as Settings["librarySort"];
      if (typeof preferences.librarySortFlip === "boolean")
        this.settings.librarySortFlip = preferences.librarySortFlip;
    }
    if (
      saved &&
      typeof saved === "object" &&
      "remarkable" in saved &&
      saved.remarkable &&
      typeof saved.remarkable === "object"
    ) {
      const source = saved.remarkable as Record<string, unknown>;
      if (typeof source.rootFolder === "string")
        this.settings.remarkable.rootFolder = source.rootFolder;
      if (typeof source.autoSync === "boolean")
        this.settings.remarkable.autoSync = source.autoSync;
      if (
        typeof source.lastSyncAt === "string" &&
        Number.isFinite(Date.parse(source.lastSyncAt))
      )
        this.settings.remarkable.lastSyncAt = source.lastSyncAt;
      if (
        typeof source.lastAttemptAt === "string" &&
        Number.isFinite(Date.parse(source.lastAttemptAt))
      )
        this.settings.remarkable.lastAttemptAt = source.lastAttemptAt;
      if (typeof source.retryPending === "boolean")
        this.settings.remarkable.retryPending = source.retryPending;
      if (typeof source.syncAnnotations === "boolean")
        this.settings.remarkable.syncAnnotations = source.syncAnnotations;
      if (Array.isArray(source.unlinkedDocuments))
        this.settings.remarkable.unlinkedDocuments =
          source.unlinkedDocuments.filter(
            (document): document is { id: string; title: string } =>
              !!document &&
              typeof document.id === "string" &&
              UUID.test(document.id) &&
              typeof document.title === "string",
          );
      if (Array.isArray(source.includeTags))
        this.settings.remarkable.includeTags = source.includeTags.filter(
          (v): v is string => typeof v === "string",
        );
    }
    this.remarkable = new RemarkableIntegration(
      this.app,
      this.settings.remarkable,
      async () => {
        await this.saveData(this.settings);
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW))
          if (leaf.view instanceof JacketView) leaf.view.refresh();
      },
      () => this.settings.libraryFolder,
    );
    this.remarkable.onReviewsChanged = () => {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW))
        if (leaf.view instanceof JacketView) leaf.view.refresh();
    };
    this.app.workspace.onLayoutReady(() => this.remarkable.start());
    this.addCommand({
      id: "refresh-remarkable",
      name: "Refresh reMarkable catalog and positions",
      callback: () => void this.remarkable.refresh(),
    });
    addIcon(JACKET_ICON, JACKET_ICON_SVG);
    this.registerView(VIEW, (leaf) => new JacketView(leaf, this));
    this.addRibbonIcon(JACKET_ICON, "Open Jacket", () => void this.open());
    this.addCommand({
      id: "open-library",
      name: "Open book library",
      callback: () => void this.open(),
    });
    this.addCommand({
      id: "add-book",
      name: "Add book",
      callback: () => this.catalogDialog(),
    });
    this.addCommand({
      id: "update-library",
      name: "Update library",
      callback: () => this.batchCovers(),
    });
    this.addCommand({
      id: "find-covers",
      name: "Find missing covers",
      callback: () => this.batchCovers(),
    });
    this.addCommand({
      id: "organize-book-filenames",
      name: "Update Jacket-managed book filenames",
      callback: () =>
        void this.organizeFilenames().then(
          (r) =>
            new Notice(
              `Jacket filenames: ${r.renamed} renamed, ${r.failed} failed.`,
            ),
        ),
    });
    this.addCommand({
      id: "fill-book-details",
      name: "Fill missing book details",
      callback: () => this.fillDetails(),
    });
    this.addSettingTab(new JacketSettings(this.app, this));
  }
  async open(): Promise<void> {
    const leaf =
      this.app.workspace.getLeavesOfType(VIEW)[0] ??
      this.app.workspace.getLeaf("tab");
    await leaf.setViewState({ type: VIEW, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }
  books(): Book[] {
    const folder = normalizePath(this.settings.libraryFolder).replace(
      /\/$/,
      "",
    );
    return this.app.vault
      .getMarkdownFiles()
      .filter((f) => f.path.startsWith(folder + "/"))
      .flatMap((f) => {
        const p = this.app.metadataCache.getFileCache(f)?.frontmatter;
        const b = p && readBook(f.path, p);
        return b ? [b] : [];
      });
  }
  async update(path: string, patch: UserPatch): Promise<void> {
    const f = this.app.vault.getAbstractFileByPath(path);
    if (!(f instanceof TFile)) throw new Error("Book note no longer exists");
    await this.app.fileManager.processFrontMatter(f, (p) => {
      if (p.type !== "book") throw new Error("This note is no longer a book");
      applyUserPatch(p, patch);
    });
  }
  async openNote(path: string, source: string, newTab = true): Promise<void> {
    const clean = path
      .replace(/^!?(\[\[)/, "")
      .replace(/\]\]$/, "")
      .split("|")[0]
      .split("#")[0];
    const f =
      this.app.vault.getAbstractFileByPath(path) ??
      this.app.vault.getAbstractFileByPath(clean) ??
      this.app.metadataCache.getFirstLinkpathDest(clean, source);
    if (!(f instanceof TFile)) throw new Error("Note not found");
    await this.app.workspace.getLeaf(newTab ? "tab" : false).openFile(f);
  }
  cover(el: HTMLElement, b: Book): void {
    const link = b.cover
      ?.replace(/^!?(\[\[)/, "")
      .replace(/\]\]$/, "")
      .split("|")[0];
    const f = link && this.app.metadataCache.getFirstLinkpathDest(link, b.path);
    if (f && /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(f.path))
      el.createEl("img", {
        attr: {
          src: this.app.vault.getResourcePath(f),
          alt: `Cover of ${b.title}`,
          loading: "lazy",
        },
      });
    else el.createDiv({ cls: "jacket-missing-cover", text: "No cover" });
  }
}
class JacketSettings extends PluginSettingTab {
  constructor(
    app: JacketPlugin["app"],
    private plugin: JacketPlugin,
  ) {
    super(app, plugin);
  }
  display(): void {
    this.containerEl.empty();
    this.containerEl.createEl("h2", { text: "Jacket" });
    new Setting(this.containerEl)
      .setName("Book notes folder")
      .setDesc(
        "Only Markdown notes with type: book inside this folder are indexed.",
      )
      .addText((t) =>
        t.setValue(this.plugin.settings.libraryFolder).onChange(async (v) => {
          const folder = normalizePath(v.trim());
          if (
            !folder ||
            folder === "." ||
            folder.startsWith("/") ||
            folder.split("/").includes("..")
          )
            return;
          this.plugin.settings.libraryFolder = folder;
          await this.plugin.saveData(this.plugin.settings);
        }),
      );
    this.plugin.remarkable.display(this.containerEl.createDiv());
  }
}
