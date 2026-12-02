import {
  addIcon,
  getFrontMatterInfo,
  Component,
  MarkdownRenderer,
  ItemView,
  Menu,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  WorkspaceLeaf,
  normalizePath,
  setIcon,
} from "obsidian";
import {
  applyUserPatch,
  Book,
  positionLabel,
  queryBooks,
  Query,
  readBook,
  STATUSES,
  text,
  UserPatch,
} from "./books";
import { renderStars } from "./ui/stars";
import { CatalogClient } from "./metadata/client";
import { LocalCoverRepository } from "./metadata/local-cover";
import { LocalCoverModal } from "./ui/local-cover";
import { MetadataRepository } from "./metadata/repository";
import { catalogLinks } from "./metadata/enrichment";
import { renameManagedBook } from "./book-names";
import { BatchCoversModal } from "./ui/batch-covers";
import { CatalogModal } from "./ui/catalog";
import { suggestions } from "./util/suggest";
import { measure, stampWidth } from "./util/panewidth";
import { BookFilters } from "./ui/filters";
import {
  RemarkableIntegration,
  SourceSettings,
} from "./remarkable/integration";
import { FOLIO_ICON, FOLIO_ICON_SVG } from "./ui/icon";
const VIEW = "folio-library";
interface Settings {
  libraryFolder: string;
  libraryLayout: "grid" | "dense" | "list";
  librarySort: "title" | "author" | "rating";
  librarySortFlip: boolean;
  remarkable: SourceSettings;
}
export default class FolioPlugin extends Plugin {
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
      (book, done) => this.catalogDialog(book, false, done),
      () => {},
    );
    this.coverBatch.open();
  }
  onunload(): void {
    this.remarkable?.dispose();
    this.coverBatch?.close();
    for (const modal of this.dialogs) modal.close();
    this.dialogs.clear();
    for (const modal of this.localCoverDialogs) modal.close();
    this.localCoverDialogs.clear();
  }
  catalog = new CatalogClient();
  metadata!: MetadataRepository;
  remarkable!: RemarkableIntegration;
  catalogDialog(existing?: Book, coverOnly = false, closed?: () => void): void {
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
    );
    this.dialogs.add(modal);
    modal.open();
  }
  settings: Settings = {
    libraryFolder: "Books/Library",
    libraryLayout: "grid",
    librarySort: "title",
    librarySortFlip: false,
    remarkable: { rootFolder: "", includeTags: [], syncAnnotations: true },
  };
  async saveViewPreferences(
    layout: "grid" | "dense" | "list",
    sort: string,
    flip: boolean,
  ): Promise<void> {
    this.settings.libraryLayout = layout;
    this.settings.librarySort = sort as Settings["librarySort"];
    this.settings.librarySortFlip = flip;
    try {
      await this.saveData(this.settings);
    } catch {
      new Notice("Folio: could not save view preferences.");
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
      if (typeof source.syncAnnotations === "boolean")
        this.settings.remarkable.syncAnnotations = source.syncAnnotations;
      if (Array.isArray(source.includeTags))
        this.settings.remarkable.includeTags = source.includeTags.filter(
          (v): v is string => typeof v === "string",
        );
    }
    this.remarkable = new RemarkableIntegration(
      this.app,
      this.settings.remarkable,
      () => this.saveData(this.settings),
      () => this.settings.libraryFolder,
    );
    this.app.workspace.onLayoutReady(() => this.remarkable.start());
    this.addCommand({
      id: "refresh-remarkable",
      name: "Refresh reMarkable catalog and positions",
      callback: () => void this.remarkable.refresh(),
    });
    addIcon(FOLIO_ICON, FOLIO_ICON_SVG);
    this.registerView(VIEW, (leaf) => new FolioView(leaf, this));
    this.addRibbonIcon(FOLIO_ICON, "Open Folio", () => void this.open());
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
      name: "Update Folio-managed book filenames",
      callback: () =>
        void this.organizeFilenames().then(
          (r) =>
            new Notice(
              `Folio filenames: ${r.renamed} renamed, ${r.failed} failed.`,
            ),
        ),
    });
    this.addCommand({
      id: "fill-book-details",
      name: "Fill missing book details",
      callback: () => this.fillDetails(),
    });
    this.addSettingTab(new FolioSettings(this.app, this));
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
  async openNote(path: string, source: string): Promise<void> {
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
    await this.app.workspace.getLeaf("tab").openFile(f);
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
    else el.createDiv({ cls: "folio-missing-cover", text: "No cover" });
  }
}
class FolioSettings extends PluginSettingTab {
  constructor(
    app: FolioPlugin["app"],
    private plugin: FolioPlugin,
  ) {
    super(app, plugin);
  }
  display(): void {
    this.containerEl.empty();
    this.containerEl.createEl("h2", { text: "Folio" });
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
class FolioView extends ItemView {
  private selected?: string;
  private query: Query = {
    search: "",
    statuses: [],
    genres: [],
    lists: [],
    sort: "title",
    liked: false,
  };
  private result?: HTMLElement;
  private filterSheet?: BookFilters;
  private scroll = 0;
  private layout: "grid" | "dense" | "list" = "grid";
  private sortFlip = false;
  private scroller?: HTMLElement;
  private chrome?: HTMLElement;
  private side?: HTMLElement;
  private librarySearch?: HTMLInputElement;
  private detailTab: "notes" | "annotations" = "notes";
  private markdown?: Component;
  private disposeMarkdown(): void {
    this.markdown?.unload();
    this.markdown = undefined;
  }
  private cellCleanups: (() => void)[] = [];
  private disposeCells(): void {
    for (const cleanup of this.cellCleanups) cleanup();
    this.cellCleanups = [];
  }
  async onClose(): Promise<void> {
    this.filterSheet?.close();
    this.disposeMarkdown();
    this.disposeCells();
  }
  constructor(
    leaf: WorkspaceLeaf,
    private plugin: FolioPlugin,
  ) {
    super(leaf);
    this.layout = plugin.settings.libraryLayout;
    this.query.sort = plugin.settings.librarySort;
    this.sortFlip = plugin.settings.librarySortFlip;
  }
  getViewType(): string {
    return VIEW;
  }
  getDisplayText(): string {
    return "Folio";
  }
  getIcon(): string {
    return FOLIO_ICON;
  }
  async onOpen(): Promise<void> {
    this.contentEl.addClass("folio-view");
    this.registerDomEvent(this.contentEl, "keydown", (e) => {
      if (e.key === "Escape" && this.selected) {
        e.preventDefault();
        e.stopPropagation();
        this.selected = undefined;
        this.render();
      }
    });
    this.registerEvent(
      this.app.metadataCache.on("changed", () => this.refresh()),
    );
    this.registerEvent(this.app.vault.on("delete", () => this.refresh()));
    this.registerEvent(
      this.app.vault.on("rename", (file, old) => {
        if (this.selected === old) this.selected = file.path;
        this.refresh();
      }),
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => this.refresh()),
    );
    const resize = new ResizeObserver(() => {
      stampWidth(this.contentEl, measure(this.contentEl));
    });
    resize.observe(this.contentEl);
    this.register(() => resize.disconnect());
    this.render();
  }
  private refresh(): void {
    if (this.selected) {
      const top = this.scroller?.scrollTop || 0;
      const active = this.contentEl.contains(document.activeElement)
        ? document.activeElement?.getAttribute("aria-label")
        : undefined;
      this.render();
      if (this.scroller) this.scroller.scrollTop = top;
      if (active)
        for (const button of this.contentEl.querySelectorAll<HTMLElement>(
          "[aria-label]",
        ))
          if (button.getAttribute("aria-label") === active) {
            button.focus({ preventScroll: true });
            break;
          }
    } else {
      this.paintResults();
      this.paintSide();
      this.paintChrome();
    }
  }
  private fail(): void {
    new Notice(
      "Folio: could not save or open the book note. Check that it still exists and is writable.",
    );
    this.refresh();
  }
  private save(b: Book, patch: UserPatch): void {
    void this.plugin.update(b.path, patch).catch(() => this.fail());
  }
  private button(
    el: HTMLElement,
    label: string,
    click: () => void,
    primary = false,
  ): HTMLButtonElement {
    const b = el.createEl("button", {
      cls: `folio-btn${primary ? " mod-cta" : ""}`,
      text: label,
      attr: { type: "button" },
    });
    b.onclick = click;
    return b;
  }
  private select(
    el: HTMLElement,
    label: string,
    values: [string, string][],
    value: string,
    change: (v: string) => void,
  ): HTMLSelectElement {
    const select = el.createEl("select", { attr: { "aria-label": label } });
    for (const [v, t] of values)
      select.createEl("option", { value: v, text: t });
    select.value = value;
    select.onchange = () => change(select.value);
    return select;
  }
  /** Reel view.ts build(): sidebar + main, with header, filters and independently scrolling body. */
  private render(): void {
    const root = this.contentEl;
    this.disposeMarkdown();
    this.disposeCells();
    root.empty();
    this.result = undefined;
    this.chrome = undefined;
    this.librarySearch = undefined;
    const shell = root.createDiv({ cls: "folio-shell" });
    this.side = shell.createEl("aside", {
      cls: "folio-side",
      attr: { "aria-label": "Book library navigation" },
    });
    const main = shell.createDiv({ cls: "folio-main" });
    this.paintSide();
    const book = this.plugin.books().find((b) => b.path === this.selected);
    if (this.selected && !book) this.selected = undefined;
    if (book) {
      this.scroller = main.createDiv({
        cls: "folio-view-body folio-detail-scroll",
      });
      this.detail(this.scroller, book);
      return;
    }
    const header = main.createDiv({ cls: "folio-view-header is-open" });
    const mobile = header.createDiv({ cls: "folio-mobile-nav" });
    this.iconButton(
      mobile,
      this.query.statuses.length === 1 ? this.query.statuses[0] : "Library",
      FOLIO_ICON,
      () => {
        const menu = new Menu().setUseNativeMenu(false);
        for (const status of ["", ...STATUSES])
          menu.addItem((i) =>
            i
              .setTitle(status || "Library")
              .setChecked(
                this.query.statuses.length === (status ? 1 : 0) &&
                  (!status || this.query.statuses[0] === status),
              )
              .onClick(() => {
                this.query.statuses = status ? [status] : [];
                this.render();
              }),
          );
        menu.showAtPosition({
          x: mobile.getBoundingClientRect().left,
          y: mobile.getBoundingClientRect().bottom,
        });
      },
    );
    this.iconButton(
      mobile,
      "Add book",
      "plus",
      () => this.plugin.catalogDialog(),
      true,
    );
    const wrap = header.createDiv({
      cls: "folio-search-wrap search-input-container",
    });
    setIcon(wrap.createSpan({ cls: "folio-search-icon" }), "search");
    const input = wrap.createEl("input", {
      cls: "folio-input folio-search-input",
      type: "search",
      placeholder: "Search books, authors, genres, series…",
      attr: {
        "aria-label": "Search library",
        autocapitalize: "off",
        autocorrect: "off",
      },
    });
    this.librarySearch = input;
    input.value = this.query.search;
    input.oninput = () => {
      this.query.search = input.value;
      this.paintResults();
      if (this.scroller) this.scroller.scrollTop = 0;
      this.paintChrome();
    };
    this.iconButton(wrap, "Clear search", "x", () => {
      input.value = "";
      this.query.search = "";
      input.focus();
      this.paintResults();
      this.paintChrome();
    }).addClass("folio-search-clear");
    this.chrome = main.createDiv({ cls: "folio-view-filters" });
    this.paintChrome();
    this.scroller = main.createDiv({ cls: "folio-view-body" });
    this.result = this.scroller.createDiv({ cls: "folio-gridwrap" });
    this.paintResults();
    const scroller = this.scroller;
    scroller.scrollTop = this.scroll;
    requestAnimationFrame(() => {
      if (this.scroller === scroller && !this.selected)
        scroller.scrollTop = this.scroll;
    });
  }
  private iconButton(
    parent: HTMLElement,
    label: string,
    icon: string,
    action: () => void,
    primary = false,
  ): HTMLButtonElement {
    const b = parent.createEl("button", {
      cls: `folio-btn${primary ? " mod-cta" : ""}`,
      attr: { type: "button", "aria-label": label, title: label },
    });
    setIcon(b.createSpan({ cls: "folio-button-icon" }), icon);
    b.createSpan({ text: label });
    b.onclick = action;
    return b;
  }
  private paintSide(): void {
    const side = this.side;
    if (!side) return;
    side.empty();
    const books = this.plugin.books();
    const tabs = side.createDiv({ cls: "folio-tabs" });
    const icons = [
      "layout-grid",
      "book-open",
      "bookmark",
      "check-check",
      "pause",
      "archive",
    ];
    [
      "",
      ...STATUSES.filter((s) => s !== "To read").slice(0, 1),
      "To read",
      "Finished",
      "Paused",
      "Abandoned",
    ].forEach((status, i) => {
      const b = tabs.createEl("button", {
        cls: "folio-tab",
        attr: {
          type: "button",
          "aria-label": status || "Library",
          "aria-pressed": String(
            this.query.statuses.length === (status ? 1 : 0) &&
              (!status || this.query.statuses[0] === status),
          ),
        },
      });
      setIcon(b.createSpan({ cls: "folio-tab-icon" }), icons[i]);
      b.createSpan({ cls: "folio-tab-label", text: status || "Library" });
      b.toggleClass(
        "is-active",
        this.query.statuses.length === (status ? 1 : 0) &&
          (!status || this.query.statuses[0] === status),
      );
      b.onclick = () => {
        this.selected = undefined;
        this.query.statuses = status ? [status] : [];
        this.scroll = 0;
        this.render();
      };
    });
    const tags = side.createDiv({ cls: "folio-side-tags" });
    for (const [label, key] of [
      ["Genres", "genres"],
      ["Lists", "lists"],
    ] as const) {
      const counts = new Map<string, number>();
      for (const b of books)
        for (const value of key === "genres" ? b.genre : b.lists)
          counts.set(value, (counts.get(value) || 0) + 1);
      if (!counts.size) continue;
      tags.createDiv({ cls: "folio-side-heading", text: label });
      for (const [name, n] of [...counts]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 12)) {
        const row = tags.createEl("button", {
          cls: "folio-side-tag",
          attr: {
            type: "button",
            "aria-label": `${label}: ${name}`,
            "aria-pressed": String(this.query[key].includes(name)),
          },
        });
        row.createSpan({
          cls: "folio-side-tag-name",
          text:
            key === "genres"
              ? `#${name.toLocaleLowerCase().replace(/\s+/g, "-")}`
              : name,
        });
        row.createSpan({ cls: "folio-side-tag-count", text: String(n) });
        row.toggleClass("is-active", this.query[key].includes(name));
        row.onclick = () => {
          this.query[key] = this.query[key].includes(name)
            ? this.query[key].filter((v) => v !== name)
            : [...this.query[key], name];
          this.selected = undefined;
          this.render();
        };
      }
    }
    const add = side.createEl("button", {
      cls: "folio-side-add",
      attr: { type: "button", "aria-label": "Add book" },
    });
    setIcon(add.createSpan({ cls: "folio-side-add-icon" }), "plus");
    add.createSpan({ text: "Add book" });
    add.onclick = () => this.plugin.catalogDialog();
  }
  private paintChrome(): void {
    const el = this.chrome;
    if (!el) return;
    el.empty();
    const books = this.plugin.books();
    if (
      !this.query.search &&
      !this.query.statuses.length &&
      !this.query.genres.length &&
      !this.query.lists.length &&
      !this.query.liked &&
      books.length >= 4
    ) {
      const tryRow = el.createDiv({ cls: "folio-suggest" });
      tryRow.createSpan({ cls: "folio-suggest-label", text: "Try" });
      for (const pick of suggestions({
        recent: [],
        people: books.flatMap((b) => b.author),
        genres: books.flatMap((b) => b.genre),
        years: [],
      })) {
        const chip = tryRow.createEl("button", {
          cls: `folio-chip folio-suggest-chip is-${pick.kind}`,
          text: pick.label,
          attr: { type: "button" },
        });
        chip.onclick = () => {
          this.query.search = pick.query;
          if (this.librarySearch) this.librarySearch.value = pick.query;
          this.paintResults();
          this.paintChrome();
        };
      }
    }
    const bar = el.createDiv({ cls: "folio-chips folio-filterbar" });
    const active = [
      ...this.query.statuses,
      ...this.query.genres,
      ...this.query.lists,
      this.query.liked ? "Liked" : "",
    ].filter(Boolean);
    const filters = this.iconButton(
      bar,
      "Filters",
      "sliders-horizontal",
      () => {
        this.filterSheet?.close();
        this.filterSheet = new BookFilters(
          this.app,
          this.query,
          books,
          () => {
            this.paintResults();
            this.paintSide();
            this.paintChrome();
          },
          () => {
            this.filterSheet = undefined;
          },
        );
        this.filterSheet.open();
      },
    );
    filters.className = "folio-chip folio-filter-btn";
    if (active.length)
      filters.createSpan({
        cls: "folio-filter-count",
        text: String(active.length),
      });
    const seg = bar.createDiv({
      cls: "folio-seg folio-layout-seg",
      attr: { role: "group", "aria-label": "View" },
    });
    for (const [id, label, icon] of [
      ["grid", "Covers", "layout-grid"],
      ["dense", "Dense", "grip"],
      ["list", "List", "list"],
    ] as const) {
      const b = seg.createEl("button", {
        cls: "folio-seg-btn",
        attr: {
          type: "button",
          "aria-label": label,
          "aria-pressed": String(this.layout === id),
          title: label,
        },
      });
      b.toggleClass("is-active", this.layout === id);
      setIcon(b, icon);
      b.onclick = () => {
        this.layout = id;
        void this.plugin.saveViewPreferences(
          this.layout,
          this.query.sort,
          this.sortFlip,
        );
        this.paintResults();
        this.paintChrome();
      };
    }
    const sortLabels: Record<string, string> = {
      title: "Title",
      author: "Author",
      rating: "Highest rated",
    };
    const sort = this.iconButton(
      bar,
      sortLabels[this.query.sort] || "Title",
      "arrow-up-down",
      () => {
        const menu = new Menu().setUseNativeMenu(false);
        for (const [value, label] of Object.entries(sortLabels))
          menu.addItem((i) =>
            i
              .setTitle(label)
              .setChecked(this.query.sort === value)
              .onClick(() => {
                this.query.sort = value;
                void this.plugin.saveViewPreferences(
                  this.layout,
                  this.query.sort,
                  this.sortFlip,
                );
                this.paintResults();
                this.paintChrome();
              }),
          );
        menu.addSeparator();
        menu.addItem((i) =>
          i
            .setTitle("Reverse order")
            .setChecked(this.sortFlip)
            .onClick(() => {
              this.sortFlip = !this.sortFlip;
              void this.plugin.saveViewPreferences(
                this.layout,
                this.query.sort,
                this.sortFlip,
              );
              this.paintResults();
              this.paintChrome();
            }),
        );
        const r = sort.getBoundingClientRect();
        menu.showAtPosition({ x: r.left, y: r.bottom });
      },
    );
    sort.className = "folio-chip folio-sort-btn";
    const descending =
      this.query.sort === "rating" ? !this.sortFlip : this.sortFlip;
    sort.setAttr(
      "aria-label",
      `Sort books: ${sortLabels[this.query.sort]}, ${descending ? "descending" : "ascending"}`,
    );
    setIcon(
      sort.createSpan({ cls: "folio-sort-dir" }),
      descending ? "arrow-down" : "arrow-up",
    );
    const like = this.iconButton(bar, "Liked", "heart", () => {
      this.query.liked = !this.query.liked;
      this.paintResults();
      this.paintChrome();
    });
    like.className = "folio-chip folio-liked-filter";
    like.setAttr("aria-pressed", String(this.query.liked));
    like.toggleClass("is-active", this.query.liked);
    this.iconButton(bar, "Update library", "refresh-cw", () =>
      this.plugin.batchCovers(),
    ).className = "folio-chip folio-update-library";
    for (const key of ["statuses", "genres", "lists"] as const)
      for (const value of this.query[key]) {
        const chip = bar.createEl("button", {
          cls: "folio-chip is-active",
          text: `${value} ×`,
          attr: { type: "button", "aria-label": `Remove filter: ${value}` },
        });
        chip.onclick = () => {
          this.query[key] = this.query[key].filter((v) => v !== value);
          this.paintResults();
          this.paintSide();
          this.paintChrome();
        };
      }
  }
  private paintResults(): void {
    if (!this.result) return;
    this.disposeCells();
    this.result.empty();
    const all = this.plugin.books();
    const rows = queryBooks(all, this.query);
    if (this.sortFlip) rows.reverse();
    this.result.toggleClass("is-dense", this.layout === "dense");
    const summary = this.result.createDiv({
      cls: "folio-summary folio-result-count",
      attr: { "aria-live": "polite" },
    });
    summary.createSpan({
      cls: "folio-summary-label",
      text:
        this.query.statuses.length === 1 ? this.query.statuses[0] : "Library",
    });
    summary.createSpan({ text: `${rows.length} books` });
    const toRead = rows.filter((b) => b.status === "To read").length;
    if (toRead) summary.createSpan({ text: `${toRead} to read` });
    const rated = rows.filter((b) => b.rating != null);
    if (rated.length)
      summary.createSpan({
        text: `Avg ${(rated.reduce((n, b) => n + b.rating!, 0) / rated.length).toFixed(1)} ★`,
      });
    if (!rows.length) {
      this.result.createEl("p", {
        text: all.length
          ? "No books match your filters."
          : `No book notes found in ${this.plugin.settings.libraryFolder}. Add Markdown notes with type: book.`,
      });
      return;
    }
    // Adapted from Reel renderPosterGrid: poster, fixed corner marks, caption, tap to details.
    const grid = this.result.createDiv({
      cls: this.layout === "list" ? "folio-list" : "folio-grid",
    });
    for (const b of rows) {
      const cell = grid.createDiv({
        cls: this.layout === "list" ? "folio-cell folio-row" : "folio-cell",
        attr: {
          role: "button",
          tabindex: "0",
          "aria-label": `${b.title}, ${b.status ?? "Status not set"}${b.rating != null ? `, rated ${b.rating} out of 5` : ""}`,
        },
      });
      const poster = cell.createDiv({
        cls:
          this.layout === "list"
            ? "folio-cell-poster folio-row-thumb"
            : "folio-cell-poster",
      });
      this.plugin.cover(poster, b);
      if (b.liked) poster.createDiv({ cls: "folio-cell-heart", text: "♥" });
      else if (b.status === "To read")
        setIcon(
          poster.createDiv({
            cls: "folio-cell-flag",
            attr: { "aria-label": "To read" },
          }),
          "bookmark",
        );
      if (b.rating != null)
        poster.createDiv({ cls: "folio-cell-score", text: `${b.rating} ★` });
      const snapshot = positionLabel(b);
      const percent = b.properties["remarkable-progress"];
      if (
        snapshot &&
        typeof percent === "number" &&
        Number.isFinite(percent) &&
        percent >= 0 &&
        percent <= 100
      ) {
        const bar = poster.createDiv({
          cls: "folio-cell-progress",
          attr: {
            role: "progressbar",
            "aria-label": "Device reading position",
            "aria-valuemin": "0",
            "aria-valuemax": "100",
            "aria-valuenow": String(percent),
            "aria-valuetext": snapshot,
            title: snapshot,
          },
        });
        bar.style.setProperty("--folio-fill", String(percent / 100));
      }
      const caption = cell.createDiv({
        cls:
          this.layout === "list"
            ? "folio-cell-caption folio-row-body"
            : "folio-cell-caption",
      });
      caption.createDiv({ cls: "folio-cell-title", text: b.title });
      caption.createDiv({ cls: "folio-cell-year", text: b.author.join(", ") });
      caption.createDiv({
        cls: "folio-cell-status",
        text:
          b.status ??
          (b.rawStatus ? `Unknown status: ${b.rawStatus}` : "Status not set"),
      });
      if (snapshot)
        caption.createDiv({
          cls: "folio-cell-position",
          text:
            typeof percent === "number" &&
            Number.isFinite(percent) &&
            percent >= 0 &&
            percent <= 100
              ? `${b.properties["remarkable-position-stale"] === true ? "Last position" : "Position"} · ${percent}%`
              : snapshot,
          attr: { title: snapshot },
        });
      const open = () => {
        this.scroll = this.scroller?.scrollTop ?? 0;
        this.selected = b.path;
        this.render();
        if (this.scroller) this.scroller.scrollTop = 0;
        this.contentEl.querySelector<HTMLButtonElement>(".folio-back")?.focus();
      };
      cell.onclick = open;
      cell.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      };
      // Same 500 ms / 8 px gesture thresholds as Reel's wireCell.
      let timer: number | undefined;
      let held = false;
      let x = 0;
      let y = 0;
      const cancel = () => {
        window.clearTimeout(timer);
        cell.removeClass("is-holding");
      };
      this.cellCleanups.push(cancel);
      const menu = (px: number, py: number) => {
        cancel();
        held = true;
        const m = new Menu().setUseNativeMenu(false);
        for (const status of STATUSES)
          m.addItem((i) =>
            i
              .setTitle(status)
              .setChecked(b.status === status)
              .onClick(() => this.save(b, { status })),
          );
        m.addSeparator();
        m.addItem((i) =>
          i
            .setTitle("Open note")
            .onClick(
              () =>
                void this.plugin
                  .openNote(b.path, b.path)
                  .catch(() => this.fail()),
            ),
        );
        m.showAtPosition({ x: px, y: py });
      };
      cell.onpointerdown = (e) => {
        if (e.button !== 0) return;
        held = false;
        x = e.clientX;
        y = e.clientY;
        cell.addClass("is-holding");
        timer = window.setTimeout(() => menu(x, y), 500);
      };
      cell.onpointermove = (e) => {
        if (Math.abs(e.clientX - x) > 8 || Math.abs(e.clientY - y) > 8)
          cancel();
      };
      cell.onpointerup = cancel;
      cell.onpointercancel = cancel;
      cell.onpointerleave = cancel;
      cell.oncontextmenu = (e) => {
        e.preventDefault();
        menu(e.clientX, e.clientY);
      };
      cell.onclick = () => {
        if (held) {
          held = false;
          return;
        }
        open();
      };
    }
  }
  /** Reel DetailScreen.render(): back bar, hero, entry/actions/meta side and reference tabs. */
  private detail(el: HTMLElement, b: Book): void {
    const root = el.createDiv({ cls: "folio-detail" });
    const bar = root.createDiv({ cls: "folio-detail-bar" });
    this.iconButton(bar, "Library", "arrow-left", () => {
      this.selected = undefined;
      this.render();
    }).addClass("folio-back");
    this.iconButton(
      bar,
      "Open note",
      "file-text",
      () => void this.plugin.openNote(b.path, b.path).catch(() => this.fail()),
      true,
    );
    const page = root.createDiv({ cls: "folio-detail-page" });
    const hero = page.createDiv({ cls: "folio-hero" });
    const poster = hero.createDiv({ cls: "folio-hero-poster" });
    this.plugin.cover(poster, b);
    const artwork = poster.querySelector("img");
    if (artwork) {
      hero.addClass("has-cover");
      hero.style.setProperty(
        "--folio-book-art",
        `url(${JSON.stringify(artwork.src)})`,
      );
    }
    const body = hero.createDiv({ cls: "folio-hero-body" });
    const title = body.createDiv({ cls: "folio-hero-title" });
    title.createSpan({ text: b.title });
    if (b.published)
      title.createSpan({ cls: "folio-dim", text: ` ${b.published}` });
    const sub = body.createDiv({ cls: "folio-hero-sub" });
    sub.createSpan({ text: b.author.join(", ") });
    if (b.series)
      sub.createSpan({
        text: `${b.series}${text(b.properties["position-in-series"]) ? ` · Book ${text(b.properties["position-in-series"])}` : ""}`,
      });
    const genres = body.createDiv({ cls: "folio-hero-genres" });
    for (const name of b.genre) {
      const g = genres.createEl("button", {
        cls: "folio-chip static",
        text: name,
      });
      g.onclick = () => {
        this.query.genres = [name];
        this.selected = undefined;
        this.render();
      };
    }
    const facts = body.createDiv({ cls: "folio-hero-sub" });
    facts.createSpan({
      cls: "folio-badge",
      text: b.status || "Status not set",
    });
    if (b.rating != null)
      facts.createSpan({ text: `Your rating ${b.rating} / 5 ★` });
    if (b.liked) facts.createSpan({ text: "♥ Liked" });
    const overview =
      text(b.properties.description) || text(b.properties.overview);
    if (overview) {
      const synopsis = body.createDiv({
        cls: "folio-hero-overview",
        text: overview,
      });
      if (overview.length > 450) {
        synopsis.addClass("is-collapsed");
        const expand = body.createEl("button", {
          cls: "folio-synopsis-toggle",
          text: "Read more",
          attr: { "aria-expanded": "false" },
        });
        expand.onclick = () => {
          const collapsed = synopsis.hasClass("is-collapsed");
          synopsis.toggleClass("is-collapsed", !collapsed);
          expand.setText(collapsed ? "Read less" : "Read more");
          expand.setAttr("aria-expanded", String(collapsed));
        };
      }
    }
    const links = catalogLinks(b.properties);
    if (links.length) {
      const sources = body.createDiv({ cls: "folio-hero-sources" });
      for (const link of links)
        sources.createEl("a", {
          text: link.label,
          href: link.url,
          attr: { target: "_blank", rel: "noopener noreferrer" },
        });
    }
    const cols = page.createDiv({ cls: "folio-detail-cols" });
    const side = cols.createDiv({ cls: "folio-detail-side" });
    const main = cols.createDiv({ cls: "folio-detail-main" });
    const entry = side.createDiv({ cls: "folio-panel" });
    entry.createDiv({ cls: "folio-panel-title", text: "Your entry" });
    const ratingControl = entry.createDiv({ cls: "folio-control" });
    ratingControl.createDiv({ cls: "folio-field-label", text: "Rating" });
    const rating = ratingControl.createDiv({ cls: "folio-rating-row" });
    renderStars(rating, {
      value: b.rating,
      onChange: (v) => this.save(b, { rating: v ?? null }),
    });
    rating.createSpan({
      cls: "folio-rating-readout",
      text: b.rating == null ? "—" : `${b.rating} / 5`,
    });
    const likeBox = entry.createDiv({ cls: "folio-control" });
    likeBox.createDiv({ cls: "folio-field-label", text: "Liked" });
    const heart = this.button(likeBox, b.liked ? "♥ Liked" : "♡ Like", () =>
      this.save(b, { liked: !b.liked }),
    );
    heart.className = "folio-heart";
    heart.toggleClass("is-on", b.liked);
    heart.setAttr("aria-pressed", String(b.liked));
    const controls = entry.createDiv({
      cls: "folio-control folio-detail-controls",
    });
    controls.createDiv({ cls: "folio-field-label", text: "Reading status" });
    const statuses = controls.createDiv({
      cls: "folio-status-row",
      attr: { role: "group", "aria-label": "Reading status" },
    });
    for (const status of STATUSES) {
      const button = statuses.createEl("button", {
        cls: "folio-chip",
        text: status,
        attr: {
          type: "button",
          "aria-label": `Set status: ${status}`,
          "aria-pressed": String(b.status === status),
        },
      });
      button.toggleClass("is-active", b.status === status);
      button.onclick = () => this.save(b, { status });
    }
    controls.createDiv({
      cls: "folio-hint",
      text: `Current status: ${b.status || b.rawStatus || "Not set"}`,
      attr: { role: "status", "aria-live": "polite" },
    });
    const annotations = text(b.properties["remarkable-annotations"]);
    const actions = side
      .createDiv({ cls: "folio-panel" })
      .createDiv({ cls: "folio-detail-actions" });
    this.iconButton(actions, "Update metadata", "search", () =>
      this.plugin.catalogDialog(b),
    );
    this.iconButton(actions, "Choose local cover", "image-plus", () =>
      this.plugin.chooseLocalCover(b),
    );
    if (annotations)
      this.iconButton(
        actions,
        "Open annotations",
        "pen-line",
        () =>
          void this.plugin
            .openNote(annotations, b.path)
            .catch(() => this.fail()),
      );
    const meta = side.createDiv({ cls: "folio-panel folio-meta" });
    meta.createDiv({ cls: "folio-panel-title", text: "Book details" });
    for (const [label, value] of [
      ["Published", b.published],
      ["First published", text(b.properties["original-published-year"])],
      ["Written", text(b.properties["written-year"])],
      ["Publisher", text(b.properties.publisher)],
      ["ISBN", text(b.properties.isbn)],
      ["Language", text(b.properties.language)],
      ["Catalog pages", text(b.properties["catalog-pages"])],
      ["Lists", b.lists.join(", ")],
    ])
      if (value) {
        const row = meta.createDiv({ cls: "folio-meta-row" });
        row.createSpan({ cls: "folio-meta-key", text: label! });
        row.createSpan({ cls: "folio-meta-value", text: value });
      }
    const position = positionLabel(b);
    if (position) {
      const box = main.createDiv({ cls: "folio-panel folio-reading-position" });
      box.createDiv({ cls: "folio-panel-title", text: "Device position" });
      box.createDiv({ text: position });
      const percent = b.properties["remarkable-progress"];
      if (
        typeof percent === "number" &&
        Number.isFinite(percent) &&
        percent >= 0 &&
        percent <= 100
      ) {
        const bar = box.createDiv({
          cls: "folio-progress",
          attr: {
            role: "progressbar",
            "aria-label": "Device reading position",
            "aria-valuemin": "0",
            "aria-valuemax": "100",
            "aria-valuenow": String(percent),
            "aria-valuetext": position,
          },
        });
        bar.style.setProperty("--folio-fill", String(percent / 100));
      }
      box.createDiv({
        cls: "folio-hint",
        text: "Last synced position from reMarkable.",
      });
    }
    const facets = main.createDiv({ cls: "folio-facets" });
    const tabs = facets.createDiv({
      cls: "folio-facet-tabs",
      attr: { role: "tablist", "aria-label": "Book content" },
    });
    const panes = facets.createDiv({ cls: "folio-facet-body" });
    const notes = panes.createDiv({ cls: "folio-my-notes" });

    const personal = notes.createDiv();
    const component = new Component();
    component.load();
    this.markdown = component;
    if (annotations) {
      const section = panes.createDiv({ cls: "folio-annotations" });
      const target = annotations
        .replace(/^!?(\[\[)/, "")
        .replace(/\]\]$/, "")
        .split("|")[0]
        .split("#")[0];
      const source = this.app.metadataCache.getFirstLinkpathDest(
        target,
        b.path,
      );
      const rendered = section.createDiv();
      if (source)
        void this.app.vault
          .cachedRead(source)
          .then(async (content) => {
            if (this.markdown === component)
              await MarkdownRenderer.render(
                this.app,
                content.slice(getFrontMatterInfo(content).contentStart),
                rendered,
                source.path,
                component,
              );
          })
          .catch(() => {
            if (this.markdown === component)
              rendered.setText(
                "Could not load annotations. Use Open annotations to try again.",
              );
          });
      else rendered.setText("Annotation note not found.");
    }
    const annotationPane =
      panes.querySelector<HTMLElement>(".folio-annotations") ??
      panes.createDiv({
        cls: "folio-annotations",
        text: "No annotation note linked to this book.",
      });
    const panels = [notes, annotationPane];
    const keys = ["notes", "annotations"] as const;
    const id = `folio-content-${crypto.randomUUID()}`;
    keys.forEach((key, i) => {
      const label = i === 0 ? "My notes" : "Annotations";
      const tab = tabs.createEl("button", {
        cls: "folio-facet-tab",
        text: label,
        attr: {
          type: "button",
          role: "tab",
          id: `${id}-${key}-tab`,
          "aria-controls": `${id}-${key}`,
          "aria-selected": String(this.detailTab === key),
        },
      });
      panels[i].id = `${id}-${key}`;
      panels[i].setAttr("role", "tabpanel");
      panels[i].setAttr("aria-labelledby", `${id}-${key}-tab`);
      panels[i].hidden = this.detailTab !== key;
      tab.toggleClass("is-active", this.detailTab === key);
      tab.onclick = () => {
        this.detailTab = key;
        for (let j = 0; j < panels.length; j++) {
          panels[j].hidden = j !== i;
          const button = tabs.children[j] as HTMLElement;
          button.toggleClass("is-active", j === i);
          button.setAttr("aria-selected", String(j === i));
        }
      };
      tab.onkeydown = (e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          const next = tabs.children[i === 0 ? 1 : 0] as HTMLButtonElement;
          next.click();
          next.focus();
        }
      };
    });
    const file = this.app.vault.getAbstractFileByPath(b.path);
    if (file instanceof TFile)
      void this.app.vault
        .cachedRead(file)
        .then(async (content) => {
          if (this.markdown !== component) return;
          const body = content
            .slice(getFrontMatterInfo(content).contentStart)
            .trim();
          if (!body) {
            personal.createEl("p", {
              cls: "folio-dim",
              text: "No personal notes yet. Use Open note to write your thoughts.",
            });
            return;
          }
          await MarkdownRenderer.render(
            this.app,
            body,
            personal,
            b.path,
            component,
          );
        })
        .catch(() => {
          if (this.markdown === component)
            personal.setText(
              "Could not load personal notes. Use Open note to try again.",
            );
        });
  }
}
