import { App, Modal, EventRef } from "obsidian";
import { Book, seriesLabel, seriesMemberships } from "../books";
import { Candidate } from "../metadata/catalog";
import { CatalogClient } from "../metadata/client";
import {
  libraryMatches,
  undiscoveredSeriesBooks,
} from "../metadata/series-catalog";

export class SeriesBrowser extends Modal {
  private alive = false;
  private metadataChange?: EventRef;
  private refreshRows = new Set<() => void>();
  private revision = 0;
  private provider: "litres" | "openlibrary";
  private results!: HTMLElement;
  private query: string;
  constructor(
    app: App,
    private name: string,
    private identity: string | undefined,
    private client: CatalogClient,
    private books: () => Book[],
    private add: (candidate: Candidate, closed: () => void) => void,
    private closed: () => void,
  ) {
    super(app);
    this.query = name;
    this.provider =
      identity?.startsWith("litres:") || /[а-яё]/i.test(name)
        ? "litres"
        : "openlibrary";
  }
  onOpen(): void {
    this.alive = true;
    this.metadataChange = this.app.metadataCache.on("changed", () => {
      for (const refresh of this.refreshRows) refresh();
    });
    this.modalEl.addClass("folio-modal", "folio-series-browser");
    this.contentEl.createEl("h2", { text: this.name });
    this.contentEl.createEl("p", {
      text: "Discover more books in this series. Books already in your library are hidden. Catalog coverage may be incomplete.",
    });
    const form = this.contentEl.createEl("form", {
      cls: "folio-catalog-search",
    });
    const provider = form.createEl("select", {
      attr: { "aria-label": "Series catalog" },
    });
    provider.createEl("option", { value: "litres", text: "Litres" });
    provider.createEl("option", { value: "openlibrary", text: "Open Library" });
    provider.value = this.provider;
    const input = form.createEl("input", {
      type: "search",
      value: this.query,
      attr: { "aria-label": "Series name", maxlength: "200" },
    });
    form.createEl("button", {
      text: "Search series",
      type: "submit",
      cls: "folio-btn",
    });
    this.results = this.contentEl.createDiv({
      cls: "folio-catalog-results",
      attr: { "aria-live": "polite" },
    });
    form.onsubmit = (e) => {
      e.preventDefault();
      this.query = input.value.trim();
      this.provider = provider.value as typeof this.provider;
      void this.load();
    };
    provider.onchange = () => {
      this.revision++;
      this.refreshRows.clear();
      this.results.empty();
      this.results.createEl("p", {
        text: "Select Search series to load this catalog.",
      });
    };
    void this.load(
      this.identity?.startsWith("litres:") ? this.identity.slice(7) : undefined,
    );
  }
  onClose(): void {
    this.alive = false;
    if (this.metadataChange) this.app.metadataCache.offref(this.metadataChange);
    this.metadataChange = undefined;
    this.refreshRows.clear();
    this.revision++;
    this.contentEl.empty();
    this.closed();
  }
  private button(parent: HTMLElement, text: string, action: () => void) {
    const button = parent.createEl("button", {
      text,
      cls: "folio-btn",
      attr: { type: "button" },
    });
    button.onclick = action;
    return button;
  }
  private async load(id?: string, page = 1): Promise<void> {
    const rev = ++this.revision;
    this.refreshRows.clear();
    this.results.empty();
    this.results.createEl("p", { text: "Loading…" });
    try {
      if (this.provider === "litres" && !id) {
        const series = await this.client.searchSeries(this.query);
        if (!this.alive || rev !== this.revision) return;
        this.results.empty();
        this.results.createEl("p", {
          text: series.length
            ? "Choose the matching catalog series."
            : "No series found. Try another name or catalog.",
        });
        for (const s of series) {
          const row = this.results.createDiv({ cls: "folio-series-result" });
          row.createEl("strong", { text: s.name });
          row.createEl("p", { text: s.authors.join(", ") });
          this.button(row, "More in series", () => void this.load(s.id));
        }
        return;
      }
      const data =
        this.provider === "litres"
          ? await this.client.seriesBooks(id!)
          : await this.client.openSeries(this.query, page);
      if (!this.alive || rev !== this.revision) return;
      this.results.empty();
      if (
        "series" in data &&
        data.series &&
        typeof data.series === "object" &&
        "name" in data.series
      )
        this.results.createEl("h3", { text: String(data.series.name) });
      else
        this.results.createEl("p", {
          text: "Search matches — review the work and edition before adding. Catalog search can include related works.",
        });
      for (const candidate of undiscoveredSeriesBooks(data.items, this.books()))
        this.row(candidate, rev, data.more);
      this.updateEmpty(data.more);
      if (data.more) {
        if (this.provider === "openlibrary")
          this.button(
            this.results,
            "Next page",
            () => void this.load(undefined, page + 1),
          );
        else {
          this.results.createEl("p", {
            text: "Showing the first catalog page. More books may be available on Litres.",
          });
          this.results.createEl("a", {
            text: "View full series on Litres",
            href: `https://www.litres.ru/series/${id}/`,
            attr: { target: "_blank", rel: "noopener noreferrer" },
          });
        }
      }
    } catch {
      if (!this.alive || rev !== this.revision) return;
      this.results.empty();
      this.results.createEl("p", {
        text: "Could not load the series. Please try again.",
        attr: { role: "alert" },
      });
      this.button(this.results, "Retry", () => void this.load(id, page));
    }
  }
  private updateEmpty(more: boolean): void {
    this.results.querySelector(".folio-series-empty")?.remove();
    if (!this.results.querySelector(".folio-series-result"))
      this.results.createEl("p", {
        cls: "folio-series-empty",
        text: more
          ? "No new books on this catalog page."
          : "No more books in this series found in this catalog.",
      });
  }
  private row(candidate: Candidate, rev: number, more: boolean): void {
    const row = this.results.createDiv({ cls: "folio-series-result" });
    const cover = candidate.coverUrls[0] || candidate.previewCoverURL;
    if (cover)
      row.createEl("img", {
        cls: "folio-series-result-cover",
        attr: {
          src: cover,
          alt: "",
          loading: "lazy",
          referrerpolicy: "no-referrer",
        },
      });
    row.createEl("strong", { text: candidate.title });
    row.createEl("p", { text: candidate.authors.join(", ") });
    for (const s of seriesMemberships(candidate.fields))
      row.createEl("p", { text: seriesLabel(s) });
    const actions = row.createDiv();
    const refresh = () => {
      if (!this.alive || rev !== this.revision) return;
      actions.empty();
      const matches = libraryMatches(candidate, this.books());
      if (matches.length) {
        this.refreshRows.delete(refresh);
        row.remove();
        this.updateEmpty(more);
      } else {
        const add = this.button(actions, "Add book", () => {
          add.disabled = true;
          this.add(candidate, () => {
            add.disabled = false;
            refresh();
          });
        });
      }
    };
    this.refreshRows.add(refresh);
    refresh();
  }
}
