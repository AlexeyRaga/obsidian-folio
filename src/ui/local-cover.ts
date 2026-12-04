import {
  App,
  FuzzyMatch,
  FuzzySuggestModal,
  Modal,
  Notice,
  TFile,
  setIcon,
} from "obsidian";
import { Book, Properties } from "../books";
import { imageExtension } from "../metadata/client";
import { LocalCover, LocalCoverRepository } from "../metadata/local-cover";
class VaultImages extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private choose: (file: TFile) => void,
  ) {
    super(app);
    this.setPlaceholder("Choose a JPG, PNG or WebP image");
    this.modalEl.addClass("jacket-vault-image-picker");
  }
  getItems(): TFile[] {
    return this.app.vault
      .getFiles()
      .filter(
        (file) =>
          /\.(jpe?g|png|webp)$/i.test(file.path) &&
          file.stat.size > 0 &&
          file.stat.size <= 4 * 1024 * 1024,
      );
  }
  getItemText(file: TFile): string {
    return file.path;
  }
  renderSuggestion(result: FuzzyMatch<TFile>, el: HTMLElement): void {
    el.addClass("jacket-vault-image-row");
    const thumb = el.createDiv({ cls: "jacket-vault-image-thumb" });
    const image = thumb.createEl("img", {
      attr: {
        src: this.app.vault.getResourcePath(result.item),
        alt: "",
        loading: "lazy",
        decoding: "async",
      },
    });
    image.onerror = () => {
      image.remove();
      thumb.addClass("is-unavailable");
      thumb.setAttr("aria-label", "Preview unavailable");
      setIcon(thumb, "image-off");
    };
    const details = el.createDiv({ cls: "jacket-vault-image-info" });
    details.createDiv({
      cls: "jacket-vault-image-name",
      text: result.item.name,
    });
    super.renderSuggestion(
      result,
      details.createDiv({ cls: "jacket-vault-image-path" }),
    );
  }
  onChooseItem(file: TFile): void {
    this.choose(file);
  }
}
export class LocalCoverModal extends Modal {
  private snapshot: Properties;
  private selection?: LocalCover;
  private url?: string;
  private alive = false;
  private busy = false;
  private revision = 0;
  private picker?: VaultImages;
  constructor(
    app: App,
    private book: Book,
    private repository: LocalCoverRepository,
    private closed: () => void = () => {},
  ) {
    super(app);
    this.snapshot = structuredClone(book.properties);
  }
  onOpen(): void {
    this.alive = true;
    this.modalEl.addClass("jacket-modal", "jacket-local-cover");
    const root = this.contentEl;
    root.empty();
    root.createEl("h2", { text: "Choose local cover" });
    root.createEl("p", { text: this.book.title });
    const actions = root.createDiv({ cls: "jacket-local-cover-actions" });
    const vault = actions.createEl("button", {
      text: "Choose from vault",
      cls: "jacket-btn",
    });
    vault.onclick = () => {
      if (this.busy) return;
      this.picker = new VaultImages(this.app, (file) => {
        if (this.alive) void this.chooseVault(file);
      });
      this.picker.open();
    };
    const upload = actions.createEl("button", {
      text: "Upload image",
      cls: "jacket-btn",
    });
    const input = root.createEl("input", {
      attr: {
        type: "file",
        accept: "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp",
        "aria-label": "Upload cover image",
      },
    });
    input.hidden = true;
    upload.onclick = () => {
      if (!this.busy) input.click();
    };
    input.onchange = () => {
      const file = input.files?.[0];
      input.value = "";
      if (file && this.alive) void this.chooseUpload(file);
    };
    root.createEl("p", {
      cls: "jacket-hint",
      text: "JPG, PNG or WebP, up to 4 MB. Uploaded images stay in Books/Covers.",
    });
    root.createDiv({ cls: "jacket-local-cover-preview" });
    root.createEl("p", {
      cls: "jacket-local-cover-status",
      attr: { role: "status", "aria-live": "polite" },
    });
    const save = root.createEl("button", {
      text: "Save cover",
      cls: "jacket-btn mod-cta",
    });
    save.disabled = true;
    save.onclick = () => void this.save();
  }
  onClose(): void {
    this.alive = false;
    this.revision++;
    this.picker?.close();
    this.release();
    this.closed();
  }
  private release(): void {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = undefined;
  }
  private message(text: string): void {
    this.contentEl.querySelector(".jacket-local-cover-status")!.textContent =
      text;
  }
  private async chooseVault(file: TFile): Promise<void> {
    const revision = ++this.revision;
    this.reset();
    try {
      if (file.stat.size > 4 * 1024 * 1024 || file.stat.size <= 0)
        throw new Error("Choose an image up to 4 MB.");
      const bytes = await this.app.vault.readBinary(file);
      if (this.alive && revision === this.revision)
        await this.preview({ bytes, file }, file.name, revision);
    } catch (error) {
      if (this.alive && revision === this.revision)
        this.message(
          error instanceof Error ? error.message : "Could not read image.",
        );
    }
  }
  private async chooseUpload(file: File): Promise<void> {
    const revision = ++this.revision;
    this.reset();
    try {
      if (
        !/\.(jpe?g|png|webp)$/i.test(file.name) ||
        file.size > 4 * 1024 * 1024
      )
        throw new Error("Choose a JPG, PNG or WebP image up to 4 MB.");
      imageExtension(await file.slice(0, 32).arrayBuffer());
      if (!this.alive || revision !== this.revision) return;
      await this.preview(
        { bytes: await file.arrayBuffer() },
        file.name,
        revision,
      );
    } catch (error) {
      if (this.alive && revision === this.revision)
        this.message(
          error instanceof Error ? error.message : "Could not read image.",
        );
    }
  }
  private reset(): void {
    this.selection = undefined;
    this.release();
    this.contentEl.querySelector<HTMLButtonElement>(".mod-cta")!.disabled =
      true;
    this.contentEl.querySelector(".jacket-local-cover-preview")!.empty();
    this.message("Loading image…");
  }
  private async preview(
    selection: LocalCover,
    name: string,
    revision: number,
  ): Promise<void> {
    const ext = imageExtension(selection.bytes);
    if (!this.alive || revision !== this.revision) return;
    this.release();
    this.url = URL.createObjectURL(
      new Blob([selection.bytes], {
        type: `image/${ext === "jpg" ? "jpeg" : ext}`,
      }),
    );
    const image = this.contentEl
      .querySelector<HTMLElement>(".jacket-local-cover-preview")!
      .createEl("img", { attr: { alt: "Selected cover preview" } });
    image.onload = () => {
      if (this.alive && revision === this.revision) {
        this.selection = selection;
        this.message(name);
        this.contentEl.querySelector<HTMLButtonElement>(".mod-cta")!.disabled =
          false;
      }
    };
    image.onerror = () => {
      if (this.alive && revision === this.revision) {
        this.selection = undefined;
        this.message("The image could not be displayed. Choose another file.");
      }
    };
    image.src = this.url;
  }
  private async save(): Promise<void> {
    if (this.busy || !this.selection) return;
    this.busy = true;
    const buttons = [
      ...this.contentEl.querySelectorAll<HTMLButtonElement>("button"),
    ];
    buttons.forEach((b) => (b.disabled = true));
    this.message("Saving cover…");
    try {
      await this.repository.apply(this.book, this.snapshot, this.selection);
      if (this.alive) {
        new Notice("Jacket: local cover saved.");
        this.close();
      }
    } catch (error) {
      if (this.alive)
        this.message(
          error instanceof Error ? error.message : "Could not save the cover.",
        );
    } finally {
      this.busy = false;
      if (this.alive) buttons.forEach((b) => (b.disabled = false));
    }
  }
}
