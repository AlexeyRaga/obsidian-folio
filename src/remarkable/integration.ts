import { App, Notice, requestUrl, Setting } from "obsidian";
import { CloudTransport, ReadOnlyCloud, SourceItem, UUID } from "./cloud";
import { SourceRepository } from "./repository";
export interface SourceSettings {
  rootFolder: string;
  includeTags: string[];
}
interface Secrets {
  getSecret(id: string): string | null;
  setSecret(id: string, value: string): void;
}
const SECRET = "folio-remarkable-device-token";
const transport: CloudTransport = async (request) => {
  const response = await requestUrl({ ...request, throw: false });
  return { status: response.status, text: response.text };
};
export class RemarkableIntegration {
  private running = false;
  private disposed = false;
  dispose(): void {
    this.disposed = true;
    this.folders = [];
  }
  private folders: SourceItem[] = [];
  constructor(
    private app: App,
    private settings: SourceSettings,
    private save: () => Promise<void>,
    private libraryFolder: () => string,
  ) {}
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
    try {
      if (!UUID.test(this.settings.rootFolder))
        throw new Error("Select a reMarkable source folder in Folio settings.");
      const catalog = await this.client().catalog();
      if (this.disposed) return;
      const report = await new SourceRepository(
        this.app,
        this.libraryFolder,
        () => !this.disposed,
      ).apply(catalog, this.settings.rootFolder, this.settings.includeTags);
      new Notice(
        `Folio reMarkable: ${report.created} added, ${report.updated} updated, ${report.unchanged} unchanged, ${report.conflicts} conflicts, ${report.failed} failed.`,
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
      text: "Import book catalog entries and reading positions. Book files are never downloaded. Highlights and handwriting are not imported in this preview.",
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
      .setName("Refresh source catalog")
      .setDesc(
        "Keeps manual status, rating, metadata, covers and personal notes. A 100% position never marks a book Finished.",
      )
      .addButton((b) =>
        b.setButtonText("Refresh now").onClick(() => this.refresh()),
      );
  }
  private displayFresh(container: HTMLElement): void {
    container.empty();
    this.display(container);
  }
}
