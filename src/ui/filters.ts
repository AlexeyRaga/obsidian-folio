/** Book-domain adaptation of Reel ui/filterSheet.ts: one sheet, chip groups, immediate filtering. */
import { App, Modal } from "obsidian";
import { Book, Query, STATUSES } from "../books";
export class BookFilters extends Modal {
  constructor(
    app: App,
    private query: Query,
    private books: Book[],
    private changed: () => void,
    private closed?: () => void,
  ) {
    super(app);
  }
  onOpen(): void {
    this.modalEl.addClass("jacket-modal", "jacket-filter-sheet");
    this.paint();
  }
  onClose(): void {
    this.contentEl.empty();
    this.closed?.();
  }
  private paint(): void {
    const root = this.contentEl;
    root.empty();
    root.createEl("h2", { cls: "jacket-log-title", text: "Filters" });
    const group = (
      label: string,
      key: "statuses" | "genres" | "lists",
      values: [string, string][],
    ) => {
      const section = root.createEl("fieldset", { cls: "jacket-filter-group" });
      section.createEl("legend", { cls: "jacket-field-label", text: label });
      const chips = section.createDiv({
        cls: "jacket-chips",
        attr: { role: "group", "aria-label": label },
      });
      for (const [value, text] of values) {
        const b = chips.createEl("button", {
          cls: "jacket-chip",
          text,
          attr: {
            type: "button",

            "aria-pressed": String(
              value ? this.query[key].includes(value) : !this.query[key].length,
            ),
            "aria-label": `Filter ${label.toLowerCase()}: ${text}`,
          },
        });
        b.toggleClass(
          "is-active",
          value ? this.query[key].includes(value) : !this.query[key].length,
        );
        b.onclick = () => {
          this.query[key] = !value
            ? []
            : this.query[key].includes(value)
              ? this.query[key].filter((v) => v !== value)
              : [...this.query[key], value];
          this.changed();
          this.paint();
        };
      }
    };
    group("Status", "statuses", [
      ["", "All statuses"],
      ...STATUSES.map((v) => [v, v] as [string, string]),
      ["unset", "Status not set"],
    ]);
    const reader = root.createEl("fieldset", { cls: "jacket-filter-group" });
    reader.createEl("legend", { cls: "jacket-field-label", text: "Reader" });
    const readerChips = reader.createDiv({
      cls: "jacket-chips",
      attr: { role: "group", "aria-label": "Reader" },
    });
    for (const [value, label] of [
      [undefined, "All books"],
      ["present", "On reader"],
      ["absent", "Not on reader"],
    ] as const) {
      const chip = readerChips.createEl("button", {
        cls: "jacket-chip",
        text: label,
        attr: {
          type: "button",
          "aria-label": `Filter reader: ${label}`,
          "aria-pressed": String(this.query.reader === value),
        },
      });
      chip.toggleClass("is-active", this.query.reader === value);
      chip.onclick = () => {
        this.query.reader = value;
        this.changed();
        this.paint();
      };
    }
    reader.createDiv({
      cls: "jacket-muted",
      text: "Not on reader includes books without a reader link.",
    });
    for (const [label, key] of [
      ["Genres", "genres"],
      ["Lists", "lists"],
    ] as const) {
      const values = [
        ...new Set(
          this.books.flatMap((b) => (key === "genres" ? b.genre : b.lists)),
        ),
      ].sort();
      if (values.length)
        group(label, key, [
          ["", `All ${label.toLowerCase()}`],
          ...values.map((v) => [v, v] as [string, string]),
        ]);
    }
    const footer = root.createDiv({ cls: "jacket-filter-footer" });
    const clear = footer.createEl("button", {
      cls: "jacket-btn",
      text: "Clear filters",
    });
    clear.onclick = () => {
      this.query.statuses = [];
      this.query.genres = [];
      this.query.lists = [];
      this.query.liked = false;
      this.query.reader = undefined;
      this.changed();
      this.paint();
    };
    const done = footer.createEl("button", {
      cls: "jacket-btn mod-cta",
      text: "Done",
    });
    done.onclick = () => this.close();
  }
}
