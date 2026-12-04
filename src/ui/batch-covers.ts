import { App, EventRef, Modal, Notice } from "obsidian";
import { Book, Properties } from "../books";
import { CatalogClient } from "../metadata/client";
import { MetadataRepository } from "../metadata/repository";
import { CoverProposal, findCover, hasCover } from "../metadata/batch";
import { enrichmentChanges, savedEdition } from "../metadata/enrichment";
import { Candidate } from "../metadata/catalog";
import {
  availableCover,
  coverLink,
  missingBookDetails,
  legacySeriesFormat,
  reconcileUpdateQueue,
  UpdateFilter,
} from "../metadata/update-queue";
interface Row {
  key?: string;
  candidate?: Candidate;
  coverWasAvailable?: boolean;
  book: Book;
  snapshot: Properties;
  proposal?: CoverProposal;
  state: string;
  selected: boolean;
  imageError?: boolean;
  metadataReview?: boolean;
}
export class BatchCoversModal extends Modal {
  private rows: Row[];
  private metadataChange?: EventRef;
  private noteRename?: EventRef;
  private fileChanges: EventRef[] = [];
  private page = 0;
  private filter: UpdateFilter = "needs-attention";
  private get withoutCovers(): boolean {
    return this.filter === "without-covers";
  }
  private set withoutCovers(value: boolean) {
    this.filter = value ? "without-covers" : "all";
  }
  private fileKeys = new WeakMap<object, string>();
  private nextFileKey = 0;
  private busy = false;
  private alive = false;
  private stop = false;
  private images = new Map<string, string>();
  private pendingImages = new Map<
    string,
    Promise<{ data: ArrayBuffer; ext: string }>
  >();
  private imageRevision = 0;
  private status =
    "Confident updates are saved automatically. Review uncertain editions.";
  private fillMetadata = true;
  constructor(
    app: App,
    books: Book[],
    private client: CatalogClient,
    private repository: MetadataRepository,
    private refreshBooks: () => Book[],
    private review: (
      book: Book,
      done: () => void,
      candidate?: Candidate,
    ) => void,
    private closed: () => void,
  ) {
    super(app);
    this.rows = [];
    this.syncRows(books);
  }
  onOpen(): void {
    if (this.alive) {
      this.reconcileCovers();
      this.render();
      return;
    }
    this.alive = true;
    this.metadataChange = this.app.metadataCache.on("changed", () => {
      if (!this.alive) return;
      this.reconcileCovers();
      this.render();
    });
    this.noteRename = this.app.vault.on("rename", (file, oldPath) => {
      for (const row of this.rows)
        if (row.book.path === oldPath)
          row.book = { ...row.book, path: file.path };
      if (this.alive) {
        this.reconcileCovers();
        this.render();
      }
    });
    const refreshFiles = () => {
      if (this.alive) {
        this.reconcileCovers();
        this.render();
      }
    };
    this.fileChanges = [
      this.app.vault.on("create", refreshFiles),
      this.app.vault.on("delete", refreshFiles),
    ];
    this.reconcileCovers();
    this.modalEl.addClass("jacket-modal", "jacket-batch-covers");
    this.render();
  }
  onClose(): void {
    this.stop = true;
    this.alive = false;
    if (this.metadataChange) this.app.metadataCache.offref(this.metadataChange);
    this.metadataChange = undefined;
    if (this.noteRename) this.app.vault.offref(this.noteRename);
    this.noteRename = undefined;
    for (const ref of this.fileChanges) this.app.vault.offref(ref);
    this.fileChanges = [];
    this.release();
    this.closed();
  }
  private coverAvailable(book: Book): boolean {
    return availableCover(book, (link, source) => {
      const file = this.app.metadataCache.getFirstLinkpathDest(link, source);
      return (
        !!file &&
        /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(file.path) &&
        file.stat.size > 0
      );
    });
  }
  private syncRows(books = this.refreshBooks()): void {
    const counts = new Map<string, number>();
    for (const book of books) {
      const id = book.properties["remarkable-uuid"];
      if (typeof id === "string") counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const identity = (book: Book): string => {
      const id = book.properties["remarkable-uuid"];
      const file = this.app.vault.getAbstractFileByPath(book.path);
      if (!file)
        return typeof id === "string" && id.trim() && counts.get(id) === 1
          ? `source:${id}`
          : `path:${book.path}`;
      let key = this.fileKeys.get(file);
      if (!key) {
        key = `note:${++this.nextFileKey}`;
        this.fileKeys.set(file, key);
      }
      return key;
    };
    this.rows = reconcileUpdateQueue(this.rows, books, identity, (book) => ({
      book,
      snapshot: structuredClone(book.properties),
      state: "Not searched",
      selected: false,
      coverWasAvailable: this.coverAvailable(book),
    }));
    for (const row of this.rows) {
      if (row.candidate?.fields && this.fillMetadata) {
        row.metadataReview = enrichmentChanges(
          row.book.properties,
          row.candidate,
        ).some((c) => !c.selected);
        if (row.metadataReview && !/failed|Updating|Saving/.test(row.state))
          row.state = "Metadata changes available — Review";
        else if (
          !row.metadataReview &&
          row.state === "Metadata changes available — Review"
        )
          row.state = "Already up to date";
      }
    }
  }
  private reconcileCovers(): void {
    this.syncRows();
    for (const row of this.rows) {
      const present = this.coverAvailable(row.book);
      if (present && row.coverWasAvailable === false) {
        row.state = "Applied";
        row.selected = false;
        row.proposal = undefined;
        row.imageError = false;
      } else if (!present && row.coverWasAvailable === true) {
        row.state = "Not searched";
        row.selected = false;
      }
      row.coverWasAvailable = present;
    }
  }
  private release(): void {
    this.imageRevision++;
    for (const url of this.images.values()) URL.revokeObjectURL(url);
    this.images.clear();
  }
  private button(
    parent: HTMLElement,
    label: string,
    action: () => void,
    disabled = false,
  ): HTMLButtonElement {
    const b = parent.createEl("button", {
      cls: "jacket-btn",
      text: label,
      attr: { type: "button" },
    });
    b.disabled = disabled;
    b.onclick = action;
    return b;
  }
  private filteredRows(): Row[] {
    this.syncRows();
    return this.rows.filter((row) => {
      if (this.filter === "needs-attention")
        return (
          !this.coverAvailable(row.book) ||
          missingBookDetails(row.book) ||
          legacySeriesFormat(row.book) ||
          row.metadataReview === true ||
          row.proposal?.confidence === "Needs review" ||
          !!row.imageError ||
          /failed|No reliable|Review|unavailable/i.test(row.state)
        );
      if (this.filter === "without-covers")
        return !this.coverAvailable(row.book);
      if (this.filter === "missing-details")
        return missingBookDetails(row.book);
      if (this.filter === "needs-review")
        return (
          (hasCover(row.book) && !this.coverAvailable(row.book)) ||
          row.metadataReview === true ||
          row.proposal?.confidence === "Needs review" ||
          /failed|No reliable|Review|unavailable/i.test(row.state)
        );
      return true;
    });
  }
  private render(): void {
    if (!this.alive) return;
    this.imageRevision++;
    const rows = this.filteredRows();
    this.page = Math.min(
      this.page,
      Math.max(0, Math.ceil(rows.length / 10) - 1),
    );
    const visible = new Set(
      rows
        .slice(this.page * 10, this.page * 10 + 10)
        .map((r) => r.proposal?.url)
        .filter((url): url is string => !!url),
    );
    for (const [key, url] of this.images)
      if (!visible.has(key)) {
        URL.revokeObjectURL(url);
        this.images.delete(key);
      }
    const revision = this.imageRevision;
    const root = this.contentEl;
    const scroll = root.scrollTop;
    root.empty();
    root.createEl("h2", {
      text: "Update library",
      cls: "jacket-log-title",
    });
    root.createEl("p", {
      text: `${rows.length} books shown. Existing values are kept. Confident updates are saved automatically. Uncertain editions need Review.`,
    });
    const toolbar = root.createDiv({ cls: "jacket-batch-toolbar" });
    this.button(
      toolbar,
      "Update next 10",
      () => void this.search(),
      this.busy || !rows.length,
    );
    this.button(
      toolbar,
      "Update all",
      () => void this.search(this.rows.length, true),
      this.busy || !this.rows.length,
    );
    this.button(
      toolbar,
      "Stop",
      () => {
        this.stop = true;
        this.status = "Stopping after the current catalog request…";
        this.render();
      },
      !this.busy,
    );
    this.button(
      toolbar,
      "Select strong matches",
      () => {
        for (const row of this.rows)
          if (
            row.proposal?.confidence === "Strong match" &&
            row.state !== "Applied" &&
            !row.imageError
          )
            row.selected = true;
        this.render();
      },
      this.busy,
    );
    this.button(
      toolbar,
      `Apply selected (${this.rows.filter((r) => r.selected).length})`,
      () => void this.apply(),
      this.busy || !this.rows.some((r) => r.selected),
    );
    const filter = root.createEl("label", { cls: "jacket-batch-option" });
    filter.createSpan({ text: "Show" });
    const view = filter.createEl("select", {
      attr: { "aria-label": "Library update filter" },
    });
    for (const [value, label] of [
      ["needs-attention", "Needs attention"],
      ["all", "All books"],
      ["without-covers", "Without covers"],
      ["missing-details", "Missing details"],
      ["needs-review", "Needs review"],
    ])
      view.createEl("option", { value, text: label });
    view.value = this.filter;
    view.onchange = () => {
      this.filter = view.value as UpdateFilter;
      this.page = 0;
      this.render();
    };
    const options = root.createEl("label", { cls: "jacket-batch-option" });
    const toggle = options.createEl("input", { attr: { type: "checkbox" } });
    toggle.checked = this.fillMetadata;
    toggle.disabled = this.busy;
    toggle.onchange = () => {
      this.fillMetadata = toggle.checked;
    };
    options.createSpan({
      text: "Fill missing book details (keep existing values)",
    });
    root.createDiv({
      cls: "jacket-batch-status",
      text: this.status,
      attr: { role: "status", "aria-live": "polite" },
    });
    const list = root.createDiv({ cls: "jacket-batch-list" });
    if (!rows.length)
      list.createEl("p", {
        cls: "jacket-hint",
        text: this.rows.length
          ? this.filter === "needs-attention"
            ? "No known issues need attention. Use Update all to check catalog updates, or All books to see every book."
            : "No books match this filter."
          : "No books in the library.",
      });
    for (const row of rows.slice(this.page * 10, this.page * 10 + 10)) {
      const item = list.createDiv({ cls: "jacket-batch-row" });
      const check = item.createEl("input", {
        attr: {
          type: "checkbox",
          "aria-label":
            row.state === "Applied"
              ? `Updates applied for ${row.book.title}`
              : `Select updates for ${row.book.title}`,
        },
      });
      check.checked = row.state === "Applied" || row.selected;
      check.disabled =
        this.busy ||
        (!row.proposal &&
          (!row.candidate ||
            !enrichmentChanges(row.snapshot, row.candidate).some(
              (c) => c.selected,
            ))) ||
        row.state === "Applied" ||
        !!row.imageError ||
        (!!row.proposal && !this.images.has(row.proposal.url));
      check.onchange = () => {
        row.selected = check.checked;
        this.render();
      };
      const poster = item.createDiv({ cls: "jacket-batch-poster" });
      const body = item.createDiv({ cls: "jacket-batch-body" });
      body.createEl("strong", { text: row.book.title });
      body.createDiv({ text: row.state });
      if (row.metadataReview && row.candidate) {
        const names = enrichmentChanges(row.book.properties, row.candidate)
          .filter((c) => !c.selected)
          .map((c) =>
            c.key === "series"
              ? "Series and book numbers"
              : c.key.replace(/-/g, " "),
          );
        body.createDiv({
          cls: "jacket-hint",
          text: `Available changes: ${names.join(", ")}. Use Review to choose replacements.`,
        });
      }
      if (legacySeriesFormat(row.book))
        body.createDiv({
          cls: "jacket-hint",
          text: "Legacy series format — use Review to choose the complete series list.",
        });
      if (hasCover(row.book) && !this.coverAvailable(row.book))
        body.createDiv({
          cls: "jacket-hint",
          text: "Cover file missing or unsupported. Use Review to replace it.",
        });
      if (this.coverAvailable(row.book) && !row.proposal) {
        const book = this.refreshBooks().find((b) => b.path === row.book.path);
        const link = book && coverLink(book);
        const file =
          link &&
          this.app.metadataCache.getFirstLinkpathDest(link, row.book.path);
        if (file)
          poster.createEl("img", {
            attr: {
              src: this.app.vault.getResourcePath(file),
              alt: `Saved cover for ${row.book.title}`,
            },
          });
      } else if (row.proposal) {
        const { candidate, confidence, reason } = row.proposal;
        body.createDiv({
          text: `${candidate.title} — ${candidate.authors.join(", ") || "Author unknown"}`,
        });
        body.createDiv({
          cls: "jacket-hint",
          text: [
            candidate.provider,
            candidate.format,
            candidate.language || "Language unknown",
            candidate.published,
            candidate.fields.publisher,
            candidate.fields.isbn
              ? `ISBN ${String(candidate.fields.isbn)}`
              : undefined,
            candidate.fields["position-in-series"]
              ? `Volume ${candidate.fields["position-in-series"]}`
              : undefined,
          ]
            .filter(Boolean)
            .join(" · "),
        });
        body.createDiv({ text: `${confidence}: ${reason}` });
        body.createEl("a", {
          text: "Catalog source",
          href: candidate.url,
          attr: { target: "_blank", rel: "noopener" },
        });
        const coverURL = row.proposal.url;
        const cached = this.images.get(coverURL);
        if (row.imageError) poster.setText("Cover unavailable");
        else if (cached)
          poster.createEl("img", {
            attr: { src: cached, alt: `Cover proposal for ${row.book.title}` },
          });
        else {
          let pending = this.pendingImages.get(coverURL);
          if (!pending) {
            pending = this.client.cover(coverURL);
            this.pendingImages.set(coverURL, pending);
            void pending
              .finally(() => this.pendingImages.delete(coverURL))
              .catch(() => {});
          }
          void pending
            .then((image) => {
              if (!this.alive || revision !== this.imageRevision) return;
              let url = this.images.get(coverURL);
              if (!url) {
                url = URL.createObjectURL(
                  new Blob([image.data], {
                    type: `image/${image.ext === "jpg" ? "jpeg" : image.ext}`,
                  }),
                );
                this.images.set(coverURL, url);
              }
              poster.createEl("img", {
                attr: { src: url, alt: `Cover proposal for ${row.book.title}` },
              });
              check.disabled = this.busy || row.state === "Applied";
            })
            .catch(() => {
              if (this.alive && revision === this.imageRevision) {
                row.imageError = true;
                row.selected = false;
                row.state = "Cover unavailable — review another edition";
                this.render();
              }
            });
        }
      }
      this.button(
        item,
        "Review",
        () => {
          const book = this.refreshBooks().find(
            (b) => b.path === row.book.path,
          );
          if (book)
            this.review(
              book,
              () => {
                if (!this.alive) return;
                this.reconcileCovers();
                const current = this.refreshBooks().find(
                  (b) => b.path === row.book.path,
                );
                if (current && row.candidate) {
                  row.metadataReview = enrichmentChanges(
                    current.properties,
                    row.candidate,
                  ).some((c) => !c.selected);
                  row.state = row.metadataReview
                    ? "Metadata changes available — Review"
                    : "Already up to date";
                }
                this.render();
              },
              row.candidate,
            );
        },
        this.busy,
      );
      if (
        row.state === "No reliable proposal" ||
        row.state.includes("failed") ||
        row.state === "Search failed" ||
        !!row.imageError
      )
        this.button(
          item,
          "Retry",
          () => {
            row.state = "Not searched";
            row.imageError = false;
            row.proposal = undefined;
            this.render();
          },
          this.busy,
        );
    }
    const pages = root.createDiv({ cls: "jacket-batch-toolbar" });
    this.button(
      pages,
      "Previous",
      () => {
        this.page--;
        this.contentEl.scrollTop = 0;
        this.render();
      },
      this.page === 0,
    );
    pages.createSpan({
      text: `${this.page + 1} / ${Math.max(1, Math.ceil(rows.length / 10))}`,
    });
    this.button(
      pages,
      "Next",
      () => {
        this.page++;
        this.contentEl.scrollTop = 0;
        this.render();
      },
      (this.page + 1) * 10 >= rows.length,
    );
    root.scrollTop = scroll;
  }
  private async search(limit = 10, allBooks = false): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.stop = false;
    this.reconcileCovers();
    const batch = (allBooks ? this.rows : this.filteredRows())
      .filter(
        (row) =>
          row.state !== "Proposal ready" &&
          !(row.state === "Applied" && row.candidate) &&
          row.state !== "Already up to date" &&
          !row.metadataReview,
      )
      .slice(0, limit);
    let done = 0;
    try {
      for (const row of batch) {
        if (!this.alive || this.stop) break;
        this.page = Math.max(
          0,
          Math.floor(this.filteredRows().indexOf(row) / 10),
        );
        row.state = "Updating…";
        this.status = `Updating ${++done} of ${batch.length} in this batch…`;
        this.render();
        try {
          const current = this.refreshBooks().find(
            (b) => b.path === row.book.path,
          );
          if (!current) {
            row.state = "Note no longer in library";
            continue;
          }
          row.book = current;
          row.snapshot = structuredClone(current.properties);
          row.candidate = undefined;
          const edition = savedEdition(current);
          if (edition) {
            await new Promise((resolve) => setTimeout(resolve, 1100));
            if (this.stop || !this.alive) break;
            const candidate = await this.client.details(edition);
            if (this.stop || !this.alive) break;
            if (
              candidate.id !== edition.id ||
              candidate.provider !== edition.provider ||
              candidate.scope !== "edition"
            )
              throw new Error("Edition identity changed");
            row.candidate = candidate;
            row.proposal =
              !hasCover(current) && candidate.coverUrls.length
                ? {
                    candidate,
                    url: candidate.coverUrls[0],
                    confidence: "Strong match",
                    reason: "Previously selected edition.",
                  }
                : undefined;
            const availableChanges = this.fillMetadata
              ? enrichmentChanges(row.snapshot, candidate)
              : [];
            const changes = availableChanges.filter(
              (change) => change.selected,
            );
            row.metadataReview = availableChanges.some(
              (change) => !change.selected,
            );
            if (changes.length || row.proposal) {
              try {
                await this.applyRow(row);
              } catch {
                row.state =
                  "Apply failed — review current note before retrying";
              }
            } else
              row.state =
                hasCover(current) && !this.coverAvailable(current)
                  ? "Cover file unavailable — use Review to replace it"
                  : row.metadataReview
                    ? "Metadata changes available — Review"
                    : missingBookDetails(current)
                      ? "Some details are unavailable from this edition"
                      : "Already up to date";
            continue;
          }
          if (hasCover(current)) {
            row.state = this.coverAvailable(current)
              ? "Choose an edition in Review"
              : "Cover file unavailable — choose an edition in Review";
            continue;
          }
          row.proposal = await findCover(current, this.client, async () => {
            if (this.stop || !this.alive) throw new Error("Stopped");
            await new Promise((resolve) => setTimeout(resolve, 1100));
            if (this.stop || !this.alive) throw new Error("Stopped");
          });
          row.state = row.proposal ? "Proposal ready" : "No reliable proposal";
          if (
            row.proposal?.confidence === "Strong match" &&
            this.alive &&
            !this.stop
          ) {
            row.state = "Saving cover…";
            this.render();
            try {
              await this.applyRow(row);
            } catch {
              row.state = "Apply failed — review current note before retrying";
            }
          }
        } catch (error) {
          row.state = this.stop ? "Not searched" : "Search failed";
          if (error instanceof Error && error.message.includes("rate limit")) {
            this.stop = true;
            this.status = "Catalog rate limit reached. Wait before retrying.";
            break;
          }
        }
      }
      this.status = this.status.includes("rate limit")
        ? this.status
        : this.stop
          ? "Updates stopped. Existing proposals are kept."
          : "Updates complete. Review uncertain editions and unavailable covers.";
    } finally {
      this.busy = false;
      if (!this.stop && this.alive) {
        this.filter = "needs-attention";
        this.page = 0;
      }
      this.render();
    }
  }
  private async applyRow(row: Row): Promise<boolean> {
    this.syncRows();
    if (!this.rows.includes(row))
      throw new Error("Book identity changed; review again");
    const live = this.refreshBooks().find((b) => b.path === row.book.path);
    if (!live) throw new Error("Note moved or no longer exists");
    const candidate = row.proposal?.candidate ?? row.candidate;
    if (!candidate) throw new Error("Choose an edition first");
    const coverURL = row.proposal?.url;
    if (coverURL && hasCover(live)) throw new Error("Cover changed");
    const changes = this.fillMetadata
      ? enrichmentChanges(row.snapshot, candidate)
      : [];
    const { path, filenameUpdateFailed } = await this.repository.apply(
      candidate,
      changes,
      row.snapshot,
      row.book,
      coverURL,
    );
    row.book = { ...row.book, path };
    row.proposal = undefined;
    row.metadataReview = changes.some((c) => !c.selected);
    row.state = row.metadataReview
      ? "Metadata changes available — Review"
      : "Applied";
    row.selected = false;
    return filenameUpdateFailed === true;
  }
  private async apply(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.stop = false;
    let applied = 0,
      failed = 0,
      filenameFailures = 0;
    const summary = () =>
      `${applied} books updated; ${failed} failed.${filenameFailures ? ` Could not update ${filenameFailures} managed filename(s).` : ""}`;
    try {
      for (const row of this.rows.filter(
        (r) => r.selected && (r.proposal || r.candidate) && !r.imageError,
      )) {
        if (!this.alive || this.stop) break;
        try {
          if (await this.applyRow(row)) filenameFailures++;
          applied++;
        } catch {
          row.state = "Apply failed — review current note before retrying";
          row.selected = false;
          failed++;
        }
        this.status = summary();
        this.render();
      }
      new Notice(`Jacket library: ${summary()}`);
    } finally {
      this.busy = false;
      this.render();
    }
  }
}
