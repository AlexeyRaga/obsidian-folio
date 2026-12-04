import {
  Component,
  getFrontMatterInfo,
  ItemView,
  MarkdownRenderer,
  Menu,
  Notice,
  setIcon,
  TFile,
  WorkspaceLeaf,
} from "obsidian";
import {
  Book,
  bookCatalogRating,
  catalogRatingLabel,
  readerPresence,
  READER_PRESENCE_LABELS,
  readingPositionLabel,
  queryBooks,
  Query,
  STATUSES,
  text,
  UserPatch,
  seriesMemberships,
  seriesLabel,
} from "../books";
import { groupBySeries, seriesPosition } from "../series";
import { catalogLinks } from "../metadata/enrichment";
import { suggestions } from "../util/suggest";
import { measure, stampWidth } from "../util/panewidth";
import { BookFilters } from "./filters";
import { renderStars } from "./stars";
import { JACKET_ICON } from "./icon";
import { BookNoteSession } from "../notes/session";
import { InlineBookNotes } from "./book-notes";
import { inlineNotesEditor } from "./notes-editor";

export const JACKET_VIEW = "jacket-library";

/** The view renders library state and delegates operations to its host. */
export interface LibraryHost {
  settings: {
    libraryFolder: string;
    libraryLayout: "grid" | "dense" | "list";
    librarySort: "title" | "author" | "rating";
    librarySortFlip: boolean;
    libraryGroupSeries?: boolean;
  };
  noteDrafts?: Map<TFile, BookNoteSession>;
  books(): Book[];
  readerConnected?(): boolean;
  hasReaderMatch?(path: string): boolean;
  reviewReaderMatch?(path: string): void;
  unlinkReader?(book: Book): void;
  update(path: string, patch: UserPatch): Promise<void>;
  openNote(path: string, source: string, newTab?: boolean): Promise<void>;
  editSeries(book: Book): void;
  browseSeries?(book: Book, name: string, identity?: string): void;
  cover(el: HTMLElement, book: Book): void;
  catalogDialog(existing?: Book): void;
  chooseLocalCover(book: Book): void;
  batchCovers(): void;
  saveViewPreferences(
    layout: "grid" | "dense" | "list",
    sort: string,
    flip: boolean,
    groupSeries?: boolean,
  ): Promise<void>;
}

export class JacketView extends ItemView {
  openBook(path: string): void {
    this.selected = path;
    this.render();
  }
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
  private groupSeries = false;
  private collapsedSeries = new Set<string>();
  private scroller?: HTMLElement;
  private chrome?: HTMLElement;
  private side?: HTMLElement;
  private librarySearch?: HTMLInputElement;
  private detailTab: "notes" | "annotations" = "notes";
  private markdown?: Component;
  private noteDrafts = new Map<TFile, BookNoteSession>();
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
    private plugin: LibraryHost,
  ) {
    super(leaf);
    this.noteDrafts = plugin.noteDrafts ?? this.noteDrafts;
    this.layout = plugin.settings.libraryLayout;
    this.query.sort = plugin.settings.librarySort;
    this.sortFlip = plugin.settings.librarySortFlip;
    this.groupSeries = plugin.settings.libraryGroupSeries === true;
  }
  getViewType(): string {
    return JACKET_VIEW;
  }
  getDisplayText(): string {
    return "Jacket";
  }
  getIcon(): string {
    return JACKET_ICON;
  }
  async onOpen(): Promise<void> {
    this.contentEl.addClass("jacket-view");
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
  refresh(): void {
    if (this.selected) {
      const top = this.scroller?.scrollTop || 0;
      const editor = inlineNotesEditor(this.contentEl);
      const editorFocused = editor?.hasFocus ?? false;
      const active = this.contentEl.contains(document.activeElement)
        ? document.activeElement?.getAttribute("aria-label")
        : undefined;
      this.render();
      if (this.scroller) this.scroller.scrollTop = top;
      if (editorFocused) inlineNotesEditor(this.contentEl)?.focus();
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
      "Jacket: could not save or open the book note. Check that it still exists and is writable.",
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
      cls: `jacket-btn${primary ? " mod-cta" : ""}`,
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
    const shell = root.createDiv({ cls: "jacket-shell" });
    this.side = shell.createEl("aside", {
      cls: "jacket-side",
      attr: { "aria-label": "Book library navigation" },
    });
    const main = shell.createDiv({ cls: "jacket-main" });
    this.paintSide();
    const book = this.plugin.books().find((b) => b.path === this.selected);
    if (this.selected && !book) this.selected = undefined;
    if (book) {
      this.scroller = main.createDiv({
        cls: "jacket-view-body jacket-detail-scroll",
      });
      this.detail(this.scroller, book);
      return;
    }
    const header = main.createDiv({ cls: "jacket-view-header is-open" });
    const mobile = header.createDiv({ cls: "jacket-mobile-nav" });
    this.iconButton(
      mobile,
      this.query.statuses.length === 1 ? this.query.statuses[0] : "Library",
      JACKET_ICON,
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
      cls: "jacket-search-wrap search-input-container",
    });
    setIcon(wrap.createSpan({ cls: "jacket-search-icon" }), "search");
    const input = wrap.createEl("input", {
      cls: "jacket-input jacket-search-input",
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
    }).addClass("jacket-search-clear");
    this.chrome = main.createDiv({ cls: "jacket-view-filters" });
    this.paintChrome();
    this.scroller = main.createDiv({ cls: "jacket-view-body" });
    this.result = this.scroller.createDiv({ cls: "jacket-gridwrap" });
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
      cls: `jacket-btn${primary ? " mod-cta" : ""}`,
      attr: { type: "button", "aria-label": label, title: label },
    });
    setIcon(b.createSpan({ cls: "jacket-button-icon" }), icon);
    b.createSpan({ text: label });
    b.onclick = action;
    return b;
  }
  private paintSide(): void {
    const side = this.side;
    if (!side) return;
    side.empty();
    const books = this.plugin.books();
    const tabs = side.createDiv({ cls: "jacket-tabs" });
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
        cls: "jacket-tab",
        attr: {
          type: "button",
          "aria-label": status || "Library",
          "aria-pressed": String(
            this.query.statuses.length === (status ? 1 : 0) &&
              (!status || this.query.statuses[0] === status),
          ),
        },
      });
      setIcon(b.createSpan({ cls: "jacket-tab-icon" }), icons[i]);
      b.createSpan({ cls: "jacket-tab-label", text: status || "Library" });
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
    const tags = side.createDiv({ cls: "jacket-side-tags" });
    for (const [label, key] of [
      ["Genres", "genres"],
      ["Lists", "lists"],
    ] as const) {
      const counts = new Map<string, number>();
      for (const b of books)
        for (const value of key === "genres" ? b.genre : b.lists)
          counts.set(value, (counts.get(value) || 0) + 1);
      if (!counts.size) continue;
      tags.createDiv({ cls: "jacket-side-heading", text: label });
      for (const [name, n] of [...counts]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 12)) {
        const row = tags.createEl("button", {
          cls: "jacket-side-tag",
          attr: {
            type: "button",
            "aria-label": `${label}: ${name}`,
            "aria-pressed": String(this.query[key].includes(name)),
          },
        });
        row.createSpan({
          cls: "jacket-side-tag-name",
          text:
            key === "genres"
              ? `#${name.toLocaleLowerCase().replace(/\s+/g, "-")}`
              : name,
        });
        row.createSpan({ cls: "jacket-side-tag-count", text: String(n) });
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
      cls: "jacket-side-add",
      attr: { type: "button", "aria-label": "Add book" },
    });
    setIcon(add.createSpan({ cls: "jacket-side-add-icon" }), "plus");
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
      const tryRow = el.createDiv({ cls: "jacket-suggest" });
      tryRow.createSpan({ cls: "jacket-suggest-label", text: "Try" });
      for (const pick of suggestions({
        recent: [],
        people: books.flatMap((b) => b.author),
        genres: books.flatMap((b) => b.genre),
        years: [],
      })) {
        const chip = tryRow.createEl("button", {
          cls: `jacket-chip jacket-suggest-chip is-${pick.kind}`,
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
    const bar = el.createDiv({ cls: "jacket-chips jacket-filterbar" });
    const active = [
      ...this.query.statuses,
      ...this.query.genres,
      ...this.query.lists,
      this.query.liked ? "Liked" : "",
      this.query.reader ? READER_PRESENCE_LABELS[this.query.reader] : "",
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
    filters.className = "jacket-chip jacket-filter-btn";
    if (active.length)
      filters.createSpan({
        cls: "jacket-filter-count",
        text: String(active.length),
      });
    const seg = bar.createDiv({
      cls: "jacket-seg jacket-layout-seg",
      attr: { role: "group", "aria-label": "View" },
    });
    for (const [id, label, icon] of [
      ["grid", "Covers", "layout-grid"],
      ["dense", "Dense", "grip"],
      ["list", "List", "list"],
    ] as const) {
      const b = seg.createEl("button", {
        cls: "jacket-seg-btn",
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
    sort.className = "jacket-chip jacket-sort-btn";
    const descending =
      this.query.sort === "rating" ? !this.sortFlip : this.sortFlip;
    sort.setAttr(
      "aria-label",
      `Sort books: ${sortLabels[this.query.sort]}, ${descending ? "descending" : "ascending"}`,
    );
    setIcon(
      sort.createSpan({ cls: "jacket-sort-dir" }),
      descending ? "arrow-down" : "arrow-up",
    );
    const group = this.iconButton(bar, "Group by series", "library", () => {
      this.groupSeries = !this.groupSeries;
      void this.plugin.saveViewPreferences(
        this.layout,
        this.query.sort,
        this.sortFlip,
        this.groupSeries,
      );
      this.paintResults();
      this.paintChrome();
    });
    group.className = "jacket-chip jacket-group-series";
    group.toggleClass("is-active", this.groupSeries);
    group.setAttr("aria-pressed", String(this.groupSeries));
    group.title = "Group by series; books within a series follow volume order";
    const like = this.iconButton(bar, "Liked", "heart", () => {
      this.query.liked = !this.query.liked;
      this.paintResults();
      this.paintChrome();
    });
    like.className = "jacket-chip jacket-liked-filter";
    like.setAttr("aria-pressed", String(this.query.liked));
    like.toggleClass("is-active", this.query.liked);
    this.iconButton(bar, "Update library", "refresh-cw", () =>
      this.plugin.batchCovers(),
    ).className = "jacket-chip jacket-update-library";
    if (this.query.reader) {
      const label = READER_PRESENCE_LABELS[this.query.reader];
      const chip = bar.createEl("button", {
        cls: "jacket-chip is-active",
        text: `${label} ×`,
        attr: { type: "button", "aria-label": `Remove filter: ${label}` },
      });
      chip.onclick = () => {
        this.query.reader = undefined;
        this.paintResults();
        this.paintSide();
        this.paintChrome();
      };
    }
    for (const key of ["statuses", "genres", "lists"] as const)
      for (const value of this.query[key]) {
        const chip = bar.createEl("button", {
          cls: "jacket-chip is-active",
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
      cls: "jacket-summary jacket-result-count",
      attr: { "aria-live": "polite" },
    });
    summary.createSpan({
      cls: "jacket-summary-label",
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
    if (this.groupSeries) {
      for (const group of groupBySeries(rows, all)) {
        const section = this.result.createEl("section", {
          cls: "jacket-series-group",
        });
        const heading = section.createEl("h3", {
          cls: "jacket-series-heading",
        });
        const toggle = heading.createEl("button", {
          cls: "jacket-series-toggle",
          attr: {
            type: "button",
            "aria-expanded": String(!this.collapsedSeries.has(group.key)),
          },
        });
        const icon = toggle.createSpan({ cls: "jacket-series-chevron" });
        const label = toggle.createSpan({ cls: "jacket-series-label" });
        label.createSpan({ text: group.title });
        if (group.authors)
          label.createSpan({
            cls: "jacket-series-author",
            text: group.authors,
          });
        toggle.createSpan({
          cls: "jacket-series-count",
          text: `${group.books.length} ${group.books.length === 1 ? "book" : "books"}`,
        });
        if (group.key !== "no-series") {
          const browse = heading.createEl("button", {
            cls: "jacket-btn jacket-browse-series",
            attr: { type: "button" },
          });
          setIcon(browse.createSpan(), "sparkles");
          browse.createSpan({ text: "More in series" });
          browse.onclick = () =>
            this.plugin.browseSeries?.(
              group.books[0],
              group.title,
              group.key.startsWith("source:") ? group.key.slice(7) : undefined,
            );
        }
        const content = section.createDiv({ cls: "jacket-series-books" });
        content.id = `jacket-series-${crypto.randomUUID()}`;
        toggle.setAttr("aria-controls", content.id);
        const update = () => {
          const collapsed = this.collapsedSeries.has(group.key);
          content.hidden = collapsed;
          toggle.setAttr("aria-expanded", String(!collapsed));
          setIcon(icon, collapsed ? "chevron-right" : "chevron-down");
        };
        let rendered = false;
        const renderBooks = () => {
          if (!rendered && !this.collapsedSeries.has(group.key)) {
            this.paintBookGrid(
              content,
              group.books,
              group.title,
              group.positions,
            );
            rendered = true;
          }
        };
        toggle.onclick = () => {
          if (this.collapsedSeries.has(group.key))
            this.collapsedSeries.delete(group.key);
          else this.collapsedSeries.add(group.key);
          renderBooks();
          update();
        };
        renderBooks();
        update();
      }
    } else this.paintBookGrid(this.result, rows);
  }
  private paintBookGrid(
    parent: HTMLElement,
    rows: Book[],
    seriesName?: string,
    positions?: ReadonlyMap<string, number | undefined>,
  ): void {
    // Adapted from Reel renderPosterGrid: poster, fixed corner marks, caption, tap to details.
    const grid = parent.createDiv({
      cls: this.layout === "list" ? "jacket-list" : "jacket-grid",
    });
    for (const b of rows) {
      const needsReaderReview = this.plugin.hasReaderMatch?.(b.path);
      const cell = grid.createDiv({
        cls: this.layout === "list" ? "jacket-cell jacket-row" : "jacket-cell",
        attr: {
          role: "button",
          tabindex: "0",
          "aria-label": `${b.title}, ${b.status ?? "Status not set"}${b.rating != null ? `, rated ${b.rating} out of 5` : ""}${needsReaderReview ? ", reader match to review" : ""}`,
        },
      });
      const poster = cell.createDiv({
        cls:
          this.layout === "list"
            ? "jacket-cell-poster jacket-row-thumb"
            : "jacket-cell-poster",
      });
      this.plugin.cover(poster, b);
      const presence = readerPresence(b.properties);
      if (needsReaderReview) poster.addClass("needs-reader-review");
      if (needsReaderReview || presence === "present") {
        const label = needsReaderReview
          ? "Reader match to review"
          : READER_PRESENCE_LABELS[presence];
        const badge = poster.createDiv({
          cls: needsReaderReview
            ? "jacket-reader-presence is-review"
            : "jacket-reader-presence",
          attr: { role: "img", "aria-label": label },
        });
        setIcon(badge, needsReaderReview ? "link" : "tablet");
      }
      const catalogScore = bookCatalogRating(b.properties);
      const statusIcon =
        b.status === "Reading"
          ? "play"
          : b.status === "Paused"
            ? "pause"
            : b.status === "Finished"
              ? "check"
              : b.status === "Abandoned"
                ? "x"
                : undefined;
      if (statusIcon)
        setIcon(
          poster.createDiv({
            cls: "jacket-cell-status-icon",
            attr: { role: "img", "aria-label": b.status! },
          }),
          statusIcon,
        );
      let scoreOverlay: HTMLElement | undefined;
      if (b.rating != null || b.liked || catalogScore) {
        const scores = poster.createDiv({ cls: "jacket-cover-ratings" });
        scoreOverlay = scores;
        if (b.rating != null || b.liked) {
          const label = `${b.rating == null ? "No personal rating" : `Your rating ${b.rating} / 5`}${b.liked ? " · Liked" : ""}`;
          const personal = scores.createDiv({
            cls: "jacket-cover-rating is-personal",
            attr: { role: "img", "aria-label": label },
          });
          setIcon(personal.createSpan({ cls: "jacket-rating-symbol" }), "star");
          if (b.rating != null) personal.createSpan({ text: String(b.rating) });
          if (b.liked)
            setIcon(
              personal.createSpan({ cls: "jacket-rating-liked" }),
              "heart",
            );
        }
        if (catalogScore) {
          const source = scores.createDiv({
            cls: `jacket-cover-rating is-${catalogScore.provider}`,
            attr: {
              role: "img",
              "aria-label": catalogRatingLabel(catalogScore)!,
            },
          });
          setIcon(
            source.createSpan({ cls: "jacket-rating-symbol" }),
            "book-open",
          );
          source.createSpan({
            text: String(Number(catalogScore.value.toFixed(2))),
          });
        }
      }
      const snapshot = readingPositionLabel(b);
      const percent = b.properties["remarkable-progress"];
      if (
        snapshot &&
        typeof percent === "number" &&
        Number.isFinite(percent) &&
        percent >= 0 &&
        percent <= 100
      ) {
        const bar = poster.createDiv({
          cls: "jacket-cell-progress",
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
        bar.style.setProperty("--jacket-fill", String(percent / 100));
      }
      const caption = cell.createDiv({
        cls:
          this.layout === "list"
            ? "jacket-cell-caption jacket-row-body"
            : "jacket-cell-caption",
      });
      caption.createDiv({ cls: "jacket-cell-title", text: b.title });
      caption.createDiv({ cls: "jacket-cell-year", text: b.author.join(", ") });
      if (this.layout === "list" && scoreOverlay)
        caption.appendChild(scoreOverlay);
      if (this.groupSeries && seriesMemberships(b.properties).length) {
        const volume = positions
          ? positions.get(b.path)
          : seriesPosition(b, seriesName);
        if (volume !== undefined)
          caption.createDiv({
            cls: "jacket-cell-volume",
            text: `Book ${volume}`,
          });
      }
      if (snapshot)
        caption.createDiv({
          cls: "jacket-cell-position",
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
        this.contentEl
          .querySelector<HTMLButtonElement>(".jacket-back")
          ?.focus();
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
    const root = el.createDiv({ cls: "jacket-detail" });
    const bar = root.createDiv({ cls: "jacket-detail-bar" });
    this.iconButton(bar, "Library", "arrow-left", () => {
      this.selected = undefined;
      this.render();
    }).addClass("jacket-back");
    this.iconButton(
      bar,
      "Open note",
      "file-text",
      () => void this.plugin.openNote(b.path, b.path).catch(() => this.fail()),
    ).addClass("jacket-open-note");
    const more = this.iconButton(bar, "More actions", "ellipsis", () => {
      const menu = new Menu().setUseNativeMenu(false);
      menu.addItem((i) =>
        i
          .setTitle("Open note")
          .setIcon("file-text")
          .onClick(
            () =>
              void this.plugin
                .openNote(b.path, b.path, false)
                .catch(() => this.fail()),
          ),
      );
      menu.addItem((i) =>
        i
          .setTitle("Open note in new tab")
          .setIcon("file-plus")
          .onClick(
            () =>
              void this.plugin
                .openNote(b.path, b.path, true)
                .catch(() => this.fail()),
          ),
      );
      menu.addSeparator();
      menu.addItem((i) =>
        i
          .setTitle("Edit series…")
          .setIcon("library")
          .onClick(() => this.plugin.editSeries(b)),
      );
      menu.addItem((i) =>
        i
          .setTitle("Copy link")
          .setIcon("link")
          .onClick(() => {
            const file = this.app.vault.getAbstractFileByPath(b.path);
            if (!(file instanceof TFile)) {
              this.fail();
              return;
            }
            const link = this.app.fileManager.generateMarkdownLink(
              file,
              b.path,
            );
            void navigator.clipboard
              .writeText(link)
              .catch(() => new Notice("Jacket: could not copy the note link."));
          }),
      );
      if (b.properties["remarkable-uuid"] && this.plugin.unlinkReader)
        menu.addItem((item) =>
          item
            .setTitle("Unlink reader")
            .setIcon("unlink")
            .onClick(() => this.plugin.unlinkReader?.(b)),
        );
      const bounds = more.getBoundingClientRect();
      menu.showAtPosition({ x: bounds.left, y: bounds.bottom });
    });
    more.addClass("jacket-more-actions");
    const page = root.createDiv({ cls: "jacket-detail-page" });
    const hero = page.createDiv({ cls: "jacket-hero" });
    const poster = hero.createDiv({ cls: "jacket-hero-poster" });
    this.plugin.cover(poster, b);
    const artwork = poster.querySelector("img");
    if (artwork) {
      hero.addClass("has-cover");
      hero.style.setProperty(
        "--jacket-book-art",
        `url(${JSON.stringify(artwork.src)})`,
      );
    }
    const body = hero.createDiv({ cls: "jacket-hero-body" });
    const title = body.createDiv({ cls: "jacket-hero-title" });
    title.createSpan({ text: b.title });
    if (b.published)
      title.createSpan({ cls: "jacket-dim", text: ` ${b.published}` });
    const sub = body.createDiv({ cls: "jacket-hero-sub" });
    sub.createSpan({ text: b.author.join(", ") });
    for (const entry of seriesMemberships(b.properties)) {
      const membership = sub.createSpan({ cls: "jacket-series-membership" });
      membership.createSpan({ text: seriesLabel(entry) });
      const browse = membership.createEl("button", {
        cls: "jacket-btn jacket-browse-series",
        attr: { type: "button", "aria-label": `More in series: ${entry.name}` },
      });
      setIcon(browse.createSpan(), "sparkles");
      browse.createSpan({ text: "More in series" });
      browse.onclick = () => this.plugin.browseSeries?.(b, entry.name);
    }
    const genres = body.createDiv({ cls: "jacket-hero-genres" });
    for (const name of b.genre) {
      const g = genres.createEl("button", {
        cls: "jacket-chip static",
        text: name,
      });
      g.onclick = () => {
        this.query.genres = [name];
        this.selected = undefined;
        this.render();
      };
    }
    const facts = body.createDiv({ cls: "jacket-hero-sub" });
    facts.createSpan({
      cls: "jacket-badge",
      text: b.status || "Status not set",
    });
    if (b.rating != null)
      facts.createSpan({ text: `Your rating ${b.rating} / 5 ★` });
    if (b.liked) facts.createSpan({ text: "♥ Liked" });
    const catalogScore = bookCatalogRating(b.properties);
    if (catalogScore)
      facts.createEl("a", {
        cls: "jacket-catalog-rating",
        text: catalogRatingLabel(catalogScore),
        href: catalogScore.url,
        attr: { target: "_blank", rel: "noopener noreferrer" },
      });
    if (this.plugin.readerConnected?.()) {
      const presence = readerPresence(b.properties);
      facts.createSpan({
        cls: `jacket-reader-state is-${presence}`,
        text: READER_PRESENCE_LABELS[presence],
        attr: {
          title:
            "Based on the reader cloud catalog; offline device availability is not verified.",
        },
      });
    }
    if (this.plugin.hasReaderMatch?.(b.path)) {
      const review = facts.createEl("button", {
        cls: "jacket-reader-review",
        text: "Review reader match",
        attr: { type: "button" },
      });
      review.onclick = () => this.plugin.reviewReaderMatch?.(b.path);
    }
    const overview =
      text(b.properties.description) || text(b.properties.overview);
    if (overview) {
      const synopsis = body.createDiv({
        cls: "jacket-hero-overview",
        text: overview,
      });
      if (overview.length > 450) {
        synopsis.addClass("is-collapsed");
        const expand = body.createEl("button", {
          cls: "jacket-synopsis-toggle",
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
      const sources = body.createDiv({ cls: "jacket-hero-sources" });
      for (const link of links)
        sources.createEl("a", {
          text: link.label,
          href: link.url,
          attr: { target: "_blank", rel: "noopener noreferrer" },
        });
    }
    const cols = page.createDiv({ cls: "jacket-detail-cols" });
    const side = cols.createDiv({ cls: "jacket-detail-side" });
    const main = cols.createDiv({ cls: "jacket-detail-main" });
    const entry = side.createDiv({ cls: "jacket-panel" });
    entry.createDiv({ cls: "jacket-panel-title", text: "Your entry" });
    const ratingControl = entry.createDiv({ cls: "jacket-control" });
    ratingControl.createDiv({ cls: "jacket-field-label", text: "Rating" });
    const rating = ratingControl.createDiv({ cls: "jacket-rating-row" });
    renderStars(rating, {
      value: b.rating,
      onChange: (v) => this.save(b, { rating: v ?? null }),
    });
    rating.createSpan({
      cls: "jacket-rating-readout",
      text: b.rating == null ? "—" : `${b.rating} / 5`,
    });
    const likeBox = entry.createDiv({ cls: "jacket-control" });
    likeBox.createDiv({ cls: "jacket-field-label", text: "Liked" });
    const heart = this.button(likeBox, b.liked ? "♥ Liked" : "♡ Like", () =>
      this.save(b, { liked: !b.liked }),
    );
    heart.className = "jacket-heart";
    heart.toggleClass("is-on", b.liked);
    heart.setAttr("aria-pressed", String(b.liked));
    const controls = entry.createDiv({
      cls: "jacket-control jacket-detail-controls",
    });
    controls.createDiv({ cls: "jacket-field-label", text: "Reading status" });
    const statuses = controls.createDiv({
      cls: "jacket-status-row",
      attr: { role: "group", "aria-label": "Reading status" },
    });
    for (const status of STATUSES) {
      const button = statuses.createEl("button", {
        cls: "jacket-chip",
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
      cls: "jacket-hint",
      text: `Current status: ${b.status || b.rawStatus || "Not set"}`,
      attr: { role: "status", "aria-live": "polite" },
    });
    const annotations = text(b.properties["remarkable-annotations"]);
    const actions = side
      .createDiv({ cls: "jacket-panel" })
      .createDiv({ cls: "jacket-detail-actions" });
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
    const meta = side.createDiv({ cls: "jacket-panel jacket-meta" });
    meta.createDiv({ cls: "jacket-panel-title", text: "Book details" });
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
        const row = meta.createDiv({ cls: "jacket-meta-row" });
        row.createSpan({ cls: "jacket-meta-key", text: label! });
        row.createSpan({ cls: "jacket-meta-value", text: value });
      }
    const position = readingPositionLabel(b);
    if (position) {
      const box = main.createDiv({
        cls: "jacket-panel jacket-reading-position",
      });
      box.createDiv({ cls: "jacket-panel-title", text: "Device position" });
      box.createDiv({ text: position });
      const percent = b.properties["remarkable-progress"];
      if (
        typeof percent === "number" &&
        Number.isFinite(percent) &&
        percent >= 0 &&
        percent <= 100
      ) {
        const bar = box.createDiv({
          cls: "jacket-progress",
          attr: {
            role: "progressbar",
            "aria-label": "Device reading position",
            "aria-valuemin": "0",
            "aria-valuemax": "100",
            "aria-valuenow": String(percent),
            "aria-valuetext": position,
          },
        });
        bar.style.setProperty("--jacket-fill", String(percent / 100));
      }
      box.createDiv({
        cls: "jacket-hint",
        text: "Last synced position from reMarkable.",
      });
    }
    const facets = main.createDiv({ cls: "jacket-facets" });
    const header = facets.createDiv({ cls: "jacket-notes-header" });
    const tabs = header.createDiv({
      cls: "jacket-facet-tabs",
      attr: { role: "tablist", "aria-label": "Book content" },
    });
    const noteActions = header.createDiv({ cls: "jacket-notes-toolbar" });
    noteActions.hidden = this.detailTab !== "notes";
    const panes = facets.createDiv({ cls: "jacket-facet-body" });
    const notes = panes.createDiv({ cls: "jacket-my-notes" });

    const personal = notes.createDiv();
    const component = new Component();
    component.load();
    this.markdown = component;
    if (annotations) {
      const section = panes.createDiv({ cls: "jacket-annotations" });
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
      panes.querySelector<HTMLElement>(".jacket-annotations") ??
      panes.createDiv({
        cls: "jacket-annotations",
        text: "No annotation note linked to this book.",
      });
    const panels = [notes, annotationPane];
    const keys = ["notes", "annotations"] as const;
    const id = `jacket-content-${crypto.randomUUID()}`;
    keys.forEach((key, i) => {
      const label = i === 0 ? "My notes" : "Annotations";
      const tab = tabs.createEl("button", {
        cls: "jacket-facet-tab",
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
        noteActions.hidden = key !== "notes";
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
      component.addChild(
        new InlineBookNotes(
          this.app,
          personal,
          file,
          this.noteDrafts,
          () => {
            this.refresh();
            inlineNotesEditor(this.contentEl)?.focus();
          },
          noteActions,
        ),
      );
    else personal.setText("Book note not found.");
  }
}
