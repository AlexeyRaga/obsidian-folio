import { App, Modal, Notice, TFile, setIcon } from "obsidian";
import {
  Book,
  Properties,
  catalogRatingLabel,
  seriesLabel,
  seriesMemberships,
} from "../books";
import {
  Candidate,
  Change,
  isSeriesFormatChange,
  isAudio,
  Provider,
} from "../metadata/catalog";
import { CatalogClient } from "../metadata/client";
import { enrichmentChanges } from "../metadata/enrichment";
import { MetadataRepository } from "../metadata/repository";
const labels: Record<string, string> = {
  title: "Title",
  description: "Description",
  author: "Authors",
  genre: "Genres",
  published: "Edition publication date",
  "original-published-year": "Original publication year",
  "written-year": "Written year",
  series: "Series and book numbers",

  "position-in-series": "Volume / position in series",
  publisher: "Publisher",
  isbn: "ISBN",
  language: "Language",
  "catalog-rating": "Catalog rating",
  "catalog-pages": "Catalog page count",
};
const display = (v: unknown): string =>
  v === undefined || v === null
    ? "Not set"
    : Array.isArray(v)
      ? v
          .map((item) =>
            item && typeof item === "object" && typeof item.name === "string"
              ? seriesLabel(item)
              : String(item),
          )
          .join("; ")
      : (catalogRatingLabel(v) ?? String(v));
export class CatalogModal extends Modal {
  private provider: Provider;
  private query: string;
  private alive = false;
  private revision = 0;
  private objectURL?: string;
  private snapshot: Properties;
  private searchTimer?: number;
  private lastSearch = 0;
  constructor(
    app: App,
    private client: CatalogClient,
    private repository: MetadataRepository,
    private existing?: Book,
    private coverOnly = false,
    private closed?: () => void,
    private initialCandidate?: Candidate,
    private hydrated = true,
  ) {
    super(app);
    this.provider =
      existing && /[а-яё]/i.test(existing.title) ? "litres" : "openlibrary";
    this.query = existing
      ? `${existing.title} ${existing.author.join(" ")}`
      : "";
    this.snapshot = JSON.parse(
      JSON.stringify(existing?.properties ?? {}),
    ) as Properties;
  }
  onOpen(): void {
    this.alive = true;
    this.modalEl.addClass("jacket-modal", "jacket-catalog-modal", "jacket-search");
    if (this.initialCandidate) {
      if (this.hydrated) this.preview(structuredClone(this.initialCandidate));
      else {
        this.searchScreen();
        this.choose(structuredClone(this.initialCandidate));
      }
    } else this.searchScreen();
  }
  onClose(): void {
    this.closed?.();
    this.alive = false;
    window.clearTimeout(this.searchTimer);
    this.revision++;
    this.releaseImage();
    this.contentEl.empty();
  }
  private releaseImage(): void {
    if (this.objectURL) {
      URL.revokeObjectURL(this.objectURL);
      this.objectURL = undefined;
    }
  }
  private clear(): HTMLElement {
    this.releaseImage();
    this.contentEl.empty();
    return this.contentEl;
  }
  private button(
    parent: HTMLElement,
    label: string,
    action: () => void,
    primary = false,
  ): HTMLButtonElement {
    const b = parent.createEl("button", {
      text: label,
      cls: `jacket-btn${primary ? " mod-cta" : ""}`,
      attr: { type: "button" },
    });
    b.onclick = action;
    return b;
  }
  private async run(
    button: HTMLButtonElement,
    task: () => Promise<void>,
  ): Promise<void> {
    if (button.disabled) return;
    button.disabled = true;
    const rev = ++this.revision;
    try {
      await task();
    } catch (e) {
      if (this.alive && rev === this.revision) {
        this.contentEl.querySelector(".jacket-catalog-loading")?.remove();
        for (const p of this.contentEl.querySelectorAll(
          ".jacket-catalog-results p",
        ))
          if (p.textContent === "Searching…")
            p.textContent = "No results loaded.";
        this.contentEl.querySelector(".jacket-catalog-error")?.remove();
        const error = this.contentEl.createEl("p", {
          cls: "jacket-catalog-error",
          text:
            e instanceof Error
              ? e.message
              : "Catalog request failed. Please try again.",
          attr: { role: "alert" },
        });
        this.contentEl.querySelector(".jacket-catalog-results")?.before(error);
        error.scrollIntoView({ block: "nearest" });
      }
    } finally {
      button.disabled = false;
    }
  }
  private searchScreen(): void {
    const root = this.clear();
    root.createEl("h2", {
      cls: "jacket-log-title",
      text: this.existing
        ? this.coverOnly
          ? "Change cover"
          : "Update metadata"
        : "Add book",
    });
    if (this.existing)
      root.createEl("p", { text: `For: ${this.existing.title}` });
    const form = root.createEl("form", { cls: "jacket-catalog-search" });
    const provider = form.createEl("select", {
      attr: { "aria-label": "Book catalog" },
    });
    for (const [value, label] of [
      ["openlibrary", "Open Library"],
      ["litres", "Litres"],
    ])
      provider.createEl("option", { value, text: label });
    provider.value = this.provider;
    provider.onchange = () => {
      this.provider = provider.value as Provider;
      scheduleSearch();
    };
    const searchWrap = form.createDiv({ cls: "jacket-catalog-search-wrap" });
    setIcon(searchWrap.createSpan(), "search");
    const input = searchWrap.createEl("input", {
      type: "search",
      placeholder: "Title, author or ISBN",
      attr: { "aria-label": "Catalog query" },
    });
    input.value = this.query;
    input.oninput = () => {
      this.query = input.value;
      scheduleSearch();
    };
    const search = form.createEl("button", {
      type: "submit",
      text: "Search",
      cls: "jacket-btn mod-cta",
    });
    const results = root.createDiv({
      cls: "jacket-catalog-results",
      attr: { "aria-live": "polite" },
    });
    // Reel SearchModal: debounce and sequence guard, with no stale results after a new query.
    const scheduleSearch = () => {
      window.clearTimeout(this.searchTimer);
      this.revision++;
      search.disabled = false;
      results.empty();
      if (input.value.trim().length < 2) return;
      results.createEl("p", { text: "Searching…", attr: { role: "status" } });
      this.searchTimer = window.setTimeout(
        () => {
          if (this.alive && form.isConnected) form.requestSubmit();
        },
        Math.max(300, 1000 - (Date.now() - this.lastSearch)),
      );
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      window.clearTimeout(this.searchTimer);
      this.lastSearch = Date.now();
      void this.run(search, async () => {
        const provider = this.provider;
        const rev = this.revision;
        results.empty();
        results.createEl("p", { text: "Searching…" });
        const found = await this.client.search(provider, this.query);
        if (!this.alive || rev !== this.revision) return;
        results.empty();
        if (!found.length)
          results.createEl("p", {
            text: "No text books found. Try another title or author.",
          });
        for (const c of found) this.result(results, c, () => this.choose(c));
      });
    };
    input.onkeydown = (e) => {
      if (e.key === "ArrowDown") {
        const first = results.querySelector<HTMLButtonElement>(
          ".jacket-catalog-pick",
        );
        if (first) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    results.onkeydown = (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const buttons = [
        ...results.querySelectorAll<HTMLButtonElement>(
          ".jacket-catalog-pick:not(:disabled)",
        ),
      ];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (at < 0) return;
      e.preventDefault();
      const next = at + (e.key === "ArrowDown" ? 1 : -1);
      if (next < 0) input.focus();
      else buttons[Math.min(next, buttons.length - 1)]?.focus();
    };
    input.focus();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (this.alive && input.isConnected) input.focus();
      }),
    );
    if (this.query.trim().length >= 2) scheduleSearch();
  }
  private result(parent: HTMLElement, c: Candidate, choose: () => void): void {
    const row = parent.createDiv({
      cls: "jacket-catalog-result jacket-suggestion",
    });
    const thumb = row.createDiv({ cls: "jacket-suggestion-thumb" });
    const thumbnail = c.previewCoverURL ?? c.coverUrls[0];
    if (thumbnail) {
      const image = thumb.createEl("img", {
        attr: { src: thumbnail, loading: "lazy", alt: "" },
      });
      image.onerror = () => {
        image.remove();
        setIcon(thumb, "book-open");
      };
    } else setIcon(thumb, "book-open");
    const body = row.createDiv({ cls: "jacket-suggestion-body" });
    body.createDiv({ cls: "jacket-suggestion-title", text: c.title });
    body.createDiv({
      cls: "jacket-suggestion-meta",
      text: c.authors.join(", "),
    });
    const meta = body.createDiv({ cls: "jacket-suggestion-meta" });
    meta.createSpan({
      cls: "jacket-badge",
      text: c.scope === "work" ? "Work" : "Edition",
    });
    meta.createSpan({
      text: [
        c.language,
        c.published,
        c.format ?? (c.scope === "edition" ? "Format unknown" : undefined),
        c.id,
      ]
        .filter(Boolean)
        .join(" · "),
    });
    const actions = row.createDiv({ cls: "jacket-catalog-result-actions" });
    actions.createEl("a", {
      cls: "jacket-catalog-source",
      text: "Source",
      href: c.url,
      attr: {
        target: "_blank",
        rel: "noopener noreferrer",
        "aria-label": `View source for ${c.title}`,
      },
    });
    const pick = this.button(
      actions,
      c.scope === "work" ? "Choose edition" : "Review",
      choose,
    );
    pick.addClass("jacket-catalog-pick", "jacket-btn");
    if (c.scope === "edition") pick.onclick = () => this.choose(c, pick);
    if (
      isAudio(c.format) ||
      /audiobook|audio[ -]?cd|audio cassette|\[sound recording\]/i.test(c.title)
    ) {
      pick.disabled = true;
      row.createEl("p", {
        text: "Audio edition — choose a text edition instead.",
      });
    }
  }
  private choose(c: Candidate, button?: HTMLButtonElement): void {
    if (c.scope === "work") {
      this.editionsScreen(c);
      return;
    }
    this.contentEl.querySelector(".jacket-catalog-loading")?.remove();
    this.contentEl.createEl("p", {
      cls: "jacket-catalog-loading",
      text: "Loading edition…",
      attr: { role: "status" },
    });
    const trigger = button ?? document.createElement("button");
    if (trigger.disabled) return;
    if (button) button.setText("Loading…");
    void this.run(trigger, async () => {
      const rev = this.revision;
      const detail = await this.client.details(c);
      if (this.alive && rev === this.revision) this.preview(detail);
    }).finally(() => {
      if (button) button.setText("Review");
    });
  }
  private editionsScreen(work: Candidate): void {
    const root = this.clear();
    this.button(root, "← Search", () => {
      this.revision++;
      this.searchScreen();
    });
    root.createEl("h2", { text: work.title });
    root.createEl("p", {
      text: "Choose the edition matching your book. Check language, format and publication date. No edition is selected automatically.",
    });
    this.button(root, "Use original work metadata", () => {
      const b = document.createElement("button");
      void this.run(b, async () => {
        const rev = this.revision;
        const d = await this.client.details(work);
        if (this.alive && rev === this.revision) this.preview(d);
      });
    });
    const results = root.createDiv({ cls: "jacket-catalog-results" });
    let offset = 0;
    const more = this.button(
      root,
      "Load editions",
      () =>
        void this.run(more, async () => {
          const rev = this.revision;
          const page = await this.client.editions(work, offset);
          if (!this.alive || rev !== this.revision) return;
          for (const c of page.items)
            this.result(results, c, () => this.choose(c));
          if (!page.items.length)
            results.createEl("p", { text: "No usable editions in this page." });
          offset = page.next ?? -1;
          more.textContent = "More editions";
          more.hidden = offset < 0;
        }),
    );
    more.click();
  }
  private preview(c: Candidate): void {
    if (this.existing) {
      const file = this.app.vault.getAbstractFileByPath(this.existing.path);
      if (!(file instanceof TFile))
        throw new Error("The book note moved. Reopen it to update metadata.");
      this.snapshot = JSON.parse(
        JSON.stringify(
          this.app.metadataCache.getFileCache(file)?.frontmatter ?? {},
        ),
      ) as Properties;
    }
    const root = this.clear();
    this.button(root, "← Search", () => {
      this.revision++;
      this.searchScreen();
    });
    const previewHead = root.createDiv({ cls: "jacket-preview-head" });
    const previewPoster = previewHead.createDiv({
      cls: "jacket-preview-poster",
    });
    setIcon(previewPoster, "book-open");
    const previewBody = previewHead.createDiv({ cls: "jacket-preview-body" });
    previewBody.createEl("h2", { cls: "jacket-preview-title", text: c.title });
    previewBody.createEl("p", {
      text: [
        c.authors.join(", "),
        c.scope === "work"
          ? "Original work metadata — not an exact edition match"
          : "Selected edition",
        c.format ?? "Format unknown",
        c.language,
        c.published,
        c.id,
      ]
        .filter(Boolean)
        .join(" · "),
    });
    previewBody.createEl("a", {
      text: c.provider === "litres" ? "View on Litres" : "View on Open Library",
      href: c.url,
      attr: { target: "_blank", rel: "noopener noreferrer" },
    });
    root.createEl("p", {
      text: this.existing
        ? "Existing values are kept unless you select a replacement."
        : "Choose the metadata to include in the new book note.",
    });
    const changes: Change[] = this.coverOnly
      ? []
      : enrichmentChanges(this.snapshot, c);
    const table = root.createEl("table", { cls: "jacket-metadata-preview" });
    const header = table.createEl("tr");
    for (const label of ["Use", "Field", "Current", "Proposed"])
      header.createEl("th", { text: label });
    for (const change of changes) {
      const row = table.createEl("tr");
      const check = row.createEl("td").createEl("input", {
        type: "checkbox",
        attr: { "aria-label": `Use ${labels[change.key] ?? change.key}` },
      });
      check.checked = change.selected;
      if (!this.existing && change.key === "title") check.disabled = true;
      check.onchange = () => {
        change.selected = check.checked;
        refreshApply();
      };
      const field = row.createEl("th", {
        text: isSeriesFormatChange(change)
          ? "Series storage format"
          : (labels[change.key] ?? change.key),
      });
      if (isSeriesFormatChange(change))
        field.createDiv({
          cls: "jacket-hint",
          text: "Same series and book number; convert to structured properties.",
        });
      row.createEl("td", {
        text: display(
          change.key === "series"
            ? seriesMemberships({
                series: change.before,
                "position-in-series": change.legacyPositionBefore,
              })
            : change.before,
        ),
      });
      row.createEl("td", { text: display(change.after) });
    }
    if (!changes.length && !this.coverOnly)
      root.createEl("p", {
        text: "Metadata is already up to date.",
      });
    let selectedCover: string | undefined;
    let coverBusy = false;
    const covers = root.createDiv({ cls: "jacket-catalog-cover" });
    const label = covers.createEl("label");
    const useCover = label.createEl("input", {
      type: "checkbox",
      attr: { "aria-label": "Use selected catalog cover" },
    });
    label.createSpan({
      text: this.snapshot.cover
        ? "Replace existing cover"
        : "Save catalog cover",
    });
    const image = previewPoster;
    const error = covers.createEl("p", {
      cls: "jacket-catalog-error",
      attr: { role: "status" },
    });
    const pick = covers.createEl("select", {
      attr: { "aria-label": "Catalog cover" },
    });
    c.coverUrls.forEach((url, i) =>
      pick.createEl("option", { value: url, text: `Cover ${i + 1}` }),
    );
    const show = async () => {
      const url = pick.value;
      if (!url) return;
      const rev = ++this.revision;
      coverBusy = true;
      selectedCover = undefined;
      refreshApply();
      error.textContent = "Loading cover…";
      image.empty();
      try {
        const payload = await this.client.cover(url);
        if (!this.alive || rev !== this.revision) return;
        this.releaseImage();
        this.objectURL = URL.createObjectURL(
          new Blob([payload.data], {
            type: `image/${payload.ext === "jpg" ? "jpeg" : payload.ext}`,
          }),
        );
        image.createEl("img", {
          attr: { src: this.objectURL, alt: `Catalog cover of ${c.title}` },
        });
        selectedCover = url;
        error.textContent = "";
      } catch (e) {
        if (this.alive && rev === this.revision) {
          useCover.checked = false;
          error.textContent =
            e instanceof Error ? e.message : "Cover unavailable.";
        }
      } finally {
        if (this.alive && rev === this.revision) {
          coverBusy = false;
          refreshApply();
        }
      }
    };
    pick.onchange = () => {
      void show();
    };
    useCover.onchange = () => {
      if (useCover.checked && !selectedCover) void show();
      refreshApply();
    };
    if (!c.coverUrls.length) {
      useCover.disabled = true;
      pick.hidden = true;
      covers.createEl("p", {
        text: "No edition cover available from this source.",
      });
    } else {
      useCover.checked = !this.snapshot.cover;
      void Promise.resolve().then(show);
    }
    const footer = root.createDiv({ cls: "jacket-catalog-footer" });
    const apply = this.button(
      footer,
      this.existing ? "Apply selected changes" : "Add book",
      () =>
        void this.run(apply, async () => {
          // Disable all controls while this exact preview is applied.
          const controls = [
            ...root.querySelectorAll<
              HTMLInputElement | HTMLSelectElement | HTMLButtonElement
            >("input,select,button"),
          ];
          const disabled = controls.map((e) => e.disabled);
          controls.forEach((e) => (e.disabled = true));
          try {
            const result = await this.repository.apply(
              c,
              changes,
              this.snapshot,
              this.existing,
              useCover.checked ? selectedCover : undefined,
            );
            if (this.alive) {
              new Notice(
                result.filenameUpdateFailed
                  ? "Jacket: selected changes saved. Could not update the managed filename."
                  : this.existing
                    ? "Jacket: selected changes saved."
                    : "Jacket: book added.",
              );
              this.close();
            }
          } finally {
            controls.forEach((e, i) => (e.disabled = disabled[i]));
          }
        }),
      true,
    );
    const refreshApply = () => {
      apply.disabled =
        coverBusy ||
        (!!useCover.checked && !selectedCover) ||
        (!!this.existing &&
          !changes.some((c) => c.selected) &&
          !useCover.checked);
    };
    refreshApply();
  }
}
