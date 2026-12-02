import { App, Notice, requestUrl, Setting } from "obsidian";
import { CloudTransport, ReadOnlyCloud, SourceItem, UUID } from "./cloud";
import {
  AnnotationRepository,
  AnnotationConflict,
} from "./annotation-repository";
import { selectBooks } from "./model";
import { CloudAuthError } from "./cloud";
import { SourceRepository } from "./repository";
export interface SourceSettings {
  rootFolder: string;
  includeTags: string[];
  syncAnnotations?: boolean;
}
interface Secrets {
  getSecret(id: string): string | null;
  setSecret(id: string, value: string): void;
}
const SECRET = "folio-remarkable-device-token";
const transport: CloudTransport = async (request) => {
  const { binary, ...options } = request;
  const response = await requestUrl({ ...options, throw: false });
  return binary
    ? {
        status: response.status,
        text: "",
        bytes: new Uint8Array(response.arrayBuffer),
      }
    : { status: response.status, text: response.text };
};
export class RemarkableIntegration {
  private running = false;
  private disposed = false;
  dispose(): void {
    this.disposed = true;
    this.folders = [];
  }
  private folders: SourceItem[] = [];
  readonly annotations: AnnotationRepository;
  private annotationIssues: { path: string; reason: string }[] = [];
  constructor(
    private app: App,
    private settings: SourceSettings,
    private save: () => Promise<void>,
    private libraryFolder: () => string,
  ) {
    this.annotations = new AnnotationRepository(
      this.app,
      "Books/Annotations",
      () => !this.disposed,
    );
  }
  private secrets(): Secrets {
    const store = (this.app as App & { secretStorage?: Secrets }).secretStorage;
    if (
      !store ||
      typeof store.getSecret !== "function" ||
      typeof store.setSecret !== "function"
    )
      throw new Error(
        "reMarkable connection requires Obsidian SecretStorage. Update Obsidian to connect.",
      );
    return store;
  }
  private client(): ReadOnlyCloud {
    const token = this.secrets().getSecret(SECRET);
    if (!token)
      throw new Error(
        "Connect a reMarkable device token in Folio settings first.",
      );
    return new ReadOnlyCloud(async (request) => {
      if (this.disposed) throw new Error("Connection closed.");
      return transport(request);
    }, token);
  }
  async refresh(): Promise<void> {
    if (this.running) {
      new Notice("Folio: a reMarkable refresh is already running.");
      return;
    }
    this.running = true;
    this.annotationIssues = [];
    try {
      if (!UUID.test(this.settings.rootFolder))
        throw new Error("Select a reMarkable source folder in Folio settings.");
      const client = this.client();
      const catalog = await client.catalog();
      if (this.disposed) return;
      const repository = new SourceRepository(
        this.app,
        this.libraryFolder,
        () => !this.disposed,
      );
      const report = await repository.apply(
        catalog,
        this.settings.rootFolder,
        this.settings.includeTags,
      );
      const annotations = {
        updated: 0,
        unchanged: 0,
        empty: 0,
        conflicts: 0,
        failed: 0,
      };
      if (this.settings.syncAnnotations !== false) {
        const importer = this.annotations;
        for (const book of selectBooks(
          catalog.items,
          this.settings.rootFolder,
          this.settings.includeTags,
        )) {
          if (this.disposed) return;
          const card = repository.applied.get(book.item.id);
          if (!card) continue;
          try {
            const state = await importer.sync(
              book.item,
              card,
              (pages, previous) =>
                client.annotations(book.item, pages, previous),
            );
            annotations[state]++;
          } catch (error) {
            if (error instanceof CloudAuthError) throw error;
            if (error instanceof AnnotationConflict) annotations.conflicts++;
            else annotations.failed++;
            this.annotationIssues.push({
              path: card.path,
              reason:
                error instanceof AnnotationConflict
                  ? "Local annotation edits or duplicate source identities. Kept unchanged."
                  : "Annotation import failed or uses an unsupported format. Previous annotations were preserved.",
            });
          }
        }
      }
      new Notice(
        `Folio reMarkable: ${report.created} added, ${report.updated} updated, ${report.unchanged} unchanged, ${report.conflicts} conflicts, ${report.failed} failed. Annotations: ${annotations.updated} updated, ${annotations.unchanged} unchanged, ${annotations.empty} empty, ${annotations.conflicts} conflicts, ${annotations.failed} failed.`,
        12000,
      );
    } catch (error) {
      new Notice(
        error instanceof Error ? error.message : "reMarkable refresh failed.",
      );
    } finally {
      this.running = false;
    }
  }
  display(container: HTMLElement): void {
    container.createEl("h3", { text: "reMarkable Cloud" });
    container.createEl("p", {
      text: "Import book catalog entries, reading positions and optional annotations. Book files are never downloaded. Handwriting stays local as SVG without a book background or OCR.",
    });
    let credential = "";
    let code = "";
    new Setting(container)
      .setName("Device token")
      .setDesc(
        "Stored in Obsidian SecretStorage, outside Folio settings. Connect separately on each device. Existing plugin credentials are never copied.",
      )
      .addText((t) => {
        t.inputEl.type = "password";
        t.setPlaceholder("Paste device token").onChange(
          (v) => (credential = v.trim()),
        );
      })
      .addButton((b) =>
        b.setButtonText("Save token").onClick(() => {
          try {
            new ReadOnlyCloud(transport, credential);
            this.secrets().setSecret(SECRET, credential);
            credential = "";
            this.displayFresh(container);
            new Notice("reMarkable token saved.");
          } catch (error) {
            new Notice(
              error instanceof Error ? error.message : "Could not save token.",
            );
          }
        }),
      );
    const instructions = container.createEl("p");
    instructions.createSpan({
      text: "For a new connection, obtain a one-time code at ",
    });
    instructions.createEl("a", {
      text: "reMarkable device registration",
      href: "https://my.remarkable.com/device/browser/connect",
    });
    instructions.createSpan({
      text: ". Later refreshes use the saved token without browser sign-in.",
    });
    new Setting(container)
      .setName("Registration code")
      .addText((t) => {
        t.inputEl.type = "password";
        t.setPlaceholder("Eight-character code").onChange(
          (v) => (code = v.trim()),
        );
      })
      .addButton((b) =>
        b.setButtonText("Connect").onClick(async () => {
          b.setDisabled(true);
          try {
            const secrets = this.secrets();
            const token = await ReadOnlyCloud.register(
              transport,
              code,
              crypto.randomUUID(),
            );
            secrets.setSecret(SECRET, token);
            code = "";
            this.displayFresh(container);
            new Notice("reMarkable connected.");
          } catch (error) {
            new Notice(
              error instanceof Error
                ? error.message
                : "Could not connect to reMarkable.",
            );
          } finally {
            b.setDisabled(false);
          }
        }),
      );
    new Setting(container)
      .setName("Source folder")
      .setDesc(
        "Choose a folder after loading the catalog, or enter its UUID. Includes nested folders; trash is excluded.",
      )
      .addText((t) =>
        t
          .setValue(this.settings.rootFolder)
          .setPlaceholder("Folder UUID")
          .onChange(async (v) => {
            if (!v.trim() || UUID.test(v.trim())) {
              this.settings.rootFolder = v.trim();
              await this.save();
            }
          }),
      )
      .addButton((b) =>
        b.setButtonText("Load folders").onClick(async () => {
          b.setDisabled(true);
          try {
            const catalog = await this.client().catalog();
            this.folders = catalog.items.filter(
              (i) =>
                i.metadata.type === "CollectionType" &&
                i.metadata.deleted !== true &&
                i.metadata.parent !== "trash",
            );
            this.displayFresh(container);
            if (!catalog.complete)
              new Notice(
                "Some reMarkable items could not be loaded. Refresh again before syncing.",
              );
          } catch (error) {
            new Notice(
              error instanceof Error
                ? error.message
                : "Could not load folders.",
            );
          } finally {
            b.setDisabled(false);
          }
        }),
      );
    if (this.folders.length)
      new Setting(container).setName("Available folders").addDropdown((d) => {
        d.addOption("", "Select a folder");
        for (const folder of this.folders)
          d.addOption(
            folder.id,
            `${String(folder.metadata.visibleName)} · ${folder.id}`,
          );
        d.setValue(this.settings.rootFolder).onChange(async (v) => {
          this.settings.rootFolder = v;
          await this.save();
        });
      });
    new Setting(container)
      .setName("Optional tags")
      .setDesc(
        "Comma-separated, exact names. Match any selected tag, including inherited folder tags. Leave empty to include all books.",
      )
      .addText((t) =>
        t.setValue(this.settings.includeTags.join(", ")).onChange(async (v) => {
          this.settings.includeTags = [
            ...new Set(
              v
                .split(",")
                .map((t) => t.trim())
                .filter(Boolean),
            ),
          ];
          await this.save();
        }),
      );
    new Setting(container)
      .setName("Sync annotations")
      .setDesc(
        "Highlights and typed notes in a separate linked Markdown note; handwriting as local SVG. Manual changes to imported blocks are conflicts and stay untouched.",
      )
      .addToggle((t) =>
        t
          .setValue(this.settings.syncAnnotations !== false)
          .onChange(async (value) => {
            this.settings.syncAnnotations = value;
            await this.save();
          }),
      );
    if (this.annotationIssues.length) {
      container.createEl("h4", { text: "Annotation sync issues" });
      const list = container.createEl("ul");
      for (const issue of this.annotationIssues) {
        const row = list.createEl("li");
        const link = row.createEl("a", { text: issue.path });
        link.onclick = () =>
          void this.app.workspace.openLinkText(issue.path, "", true);
        row.createSpan({ text: ` — ${issue.reason}` });
      }
    }
    new Setting(container)
      .setName("Refresh source catalog")
      .setDesc(
        "Keeps manual status, rating, metadata, covers and personal notes. A 100% position never marks a book Finished.",
      )
      .addButton((b) =>
        b.setButtonText("Refresh now").onClick(async () => {
          await this.refresh();
          this.displayFresh(container);
        }),
      );
  }
  private displayFresh(container: HTMLElement): void {
    container.empty();
    this.display(container);
  }
}
