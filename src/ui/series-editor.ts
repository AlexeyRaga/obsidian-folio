import { App, Modal } from "obsidian";
import {
  Book,
  SeriesMembership,
  seriesMemberships,
  volumeNumber,
} from "../books";
import { SeriesEdit } from "../metadata/series-editor";

export class SeriesEditor extends Modal {
  busy = false;
  private alive = false;
  private entries: { name: string; position: string }[];
  private error?: HTMLElement;
  private list?: HTMLElement;
  private saveButton?: HTMLButtonElement;
  constructor(
    app: App,
    book: Book,
    private names: string[],
    private edit: Pick<SeriesEdit, "save">,
    private closed: () => void,
  ) {
    super(app);
    this.entries = seriesMemberships(book.properties).map((s) => ({
      name: s.name,
      position: s.position === undefined ? "" : String(s.position),
    }));
  }
  onOpen(): void {
    this.alive = true;
    this.modalEl.addClass("jacket-modal", "jacket-series-editor");
    const root = this.contentEl;
    root.empty();
    root.createEl("h2", { text: "Edit series" });
    root.createEl("p", {
      text: "Choose an existing series or enter a new name. Book numbers are optional. Manual changes are kept during library updates.",
    });
    const suggestions = root.createEl("datalist");
    suggestions.id = `jacket-series-options-${crypto.randomUUID()}`;
    for (const name of this.names)
      suggestions.createEl("option", { value: name });
    this.list = root.createDiv({ cls: "jacket-series-editor-rows" });
    const draw = () => {
      this.list!.empty();
      this.entries.forEach((entry, index) => {
        const row = this.list!.createDiv({ cls: "jacket-series-editor-row" });
        const name = row.createEl("input", {
          type: "text",
          placeholder: "Series name",
          attr: {
            "aria-label": `Series name ${index + 1}`,
            list: suggestions.id,
          },
        });
        name.value = entry.name;
        name.oninput = () => (entry.name = name.value);
        const position = row.createEl("input", {
          type: "text",
          placeholder: "Book number",
          attr: {
            "aria-label": `Book number ${index + 1}`,
            inputmode: "decimal",
          },
        });
        position.value = entry.position;
        position.oninput = () => (entry.position = position.value);
        const remove = row.createEl("button", {
          text: "Remove",
          attr: { type: "button", "aria-label": `Remove series ${index + 1}` },
        });
        remove.onclick = () => {
          if (this.busy) return;
          this.entries.splice(index, 1);
          draw();
        };
      });
      if (!this.entries.length)
        this.list!.createEl("p", { text: "No series assigned." });
    };
    draw();
    const add = root.createEl("button", {
      text: "Add series",
      attr: { type: "button" },
    });
    add.onclick = () => {
      if (this.busy) return;
      this.entries.push({ name: "", position: "" });
      draw();
      this.list!.querySelectorAll<HTMLInputElement>('input[type="text"]')[
        Math.max(0, (this.entries.length - 1) * 2)
      ]?.focus();
    };
    this.error = root.createDiv({ cls: "jacket-hint", attr: { role: "alert" } });
    const actions = root.createDiv({ cls: "jacket-batch-toolbar" });
    const cancel = actions.createEl("button", {
      text: "Cancel",
      attr: { type: "button" },
    });
    cancel.onclick = () => {
      if (!this.busy) this.close();
    };
    this.saveButton = actions.createEl("button", {
      text: "Save",
      cls: "mod-cta",
      attr: { type: "button" },
    });
    this.saveButton.onclick = () => void this.save();
  }
  private async save(): Promise<void> {
    if (this.busy) return;
    const entries: SeriesMembership[] = [];
    for (const entry of this.entries) {
      const raw = entry.position.trim(),
        position = volumeNumber(raw);
      if (raw && position === undefined) {
        this.error?.setText(
          "Book number must be a nonnegative number, or empty.",
        );
        return;
      }
      entries.push({
        name: entry.name,
        ...(position !== undefined ? { position } : {}),
      });
    }
    this.busy = true;
    const controls = this.contentEl.querySelectorAll<
      HTMLInputElement | HTMLButtonElement
    >("input, button");
    controls.forEach((c) => (c.disabled = true));
    try {
      await this.edit.save(entries);
      if (this.alive) this.close();
    } catch (error) {
      if (this.alive)
        this.error?.setText(
          error instanceof Error &&
            /series|number|Book identity/i.test(error.message)
            ? error.message
            : "Could not save series. Reopen the editor and try again.",
        );
    } finally {
      this.busy = false;
      if (this.alive) controls.forEach((c) => (c.disabled = false));
    }
  }
  onClose(): void {
    this.alive = false;
    this.closed();
  }
}
