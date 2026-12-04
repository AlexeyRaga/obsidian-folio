import {
  App,
  ButtonComponent,
  Modal,
  Notice,
  requestUrl,
  Setting,
} from "obsidian";
import { CloudTransport, ReadOnlyCloud, SourceItem, UUID } from "./cloud";
import {
  AnnotationRepository,
  AnnotationConflict,
} from "./annotation-repository";
import { selectBooks } from "./model";
import { CloudAuthError, CloudCancelledError } from "./cloud";
import { SyncSchedule } from "./schedule";
import { SourceRepository, SourceReview } from "./repository";
import { Book, seriesLabel, seriesMemberships, text } from "../books";
export interface SourceSettings {
  rootFolder: string;
  includeTags: string[];
  syncAnnotations?: boolean;
  autoSync?: boolean;
  lastSyncAt?: string;
  lastAttemptAt?: string;
  retryPending?: boolean;
  unlinkedDocuments?: { id: string; title: string }[];
}
interface Secrets {
  getSecret(id: string): string | null;
  setSecret(id: string, value: string): void;
}
const SECRET = "jacket-remarkable-device-token";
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
  private folderRequest?: AbortController;
  private folderStatus = "";
  private settingsContainer?: HTMLElement;
  private folderStatusElement?: HTMLElement;
  private schedule: SyncSchedule;
  private configurationTimer?: ReturnType<typeof setTimeout>;
  private syncRequest?: AbortController;
  private syncStatus = "";
  private reviewContainer?: HTMLElement;
  private unlinkedContainer?: HTMLElement;
  private unlinkDialog?: Modal;
  private reviews: SourceReview[] = [];
  private reviewBookPaths = new Set<string>();
  private bookReview?: { modal: Modal; path: string };
  onReviewsChanged?: () => void;

  private matchesFor(path: string): SourceReview[] {
    return this.reviews.filter(
      (review) =>
        review.existing === path ||
        review.candidates.some((candidate) => candidate.path === path),
    );
  }

  hasBookReview(path: string): boolean {
    return this.reviewBookPaths.has(path);
  }

  openBookReview(path: string): void {
    if (this.disposed || !this.hasBookReview(path)) return;
    this.bookReview?.modal.close();
    const modal = new Modal(this.app);
    this.bookReview = { modal, path };
    modal.modalEl.addClass("jacket-modal");
    modal.setTitle("Review reader matches");
    modal.onOpen = () => this.renderReviews();
    modal.onClose = () => {
      if (this.bookReview?.modal === modal) this.bookReview = undefined;
    };
    modal.open();
  }

  private setReviews(reviews: SourceReview[]): void {
    this.reviews = reviews;
    this.reviewBookPaths.clear();
    for (const review of reviews) {
      if (review.existing) this.reviewBookPaths.add(review.existing);
      for (const book of review.candidates) this.reviewBookPaths.add(book.path);
    }
    this.onReviewsChanged?.();
    this.renderReviews();
  }

  get pendingReviews(): readonly SourceReview[] {
    return this.reviews;
  }
  private sourceRepository(active: () => boolean): SourceRepository {
    return new SourceRepository(this.app, this.libraryFolder, active);
  }
  async resolveReview(id: string, targetPath?: string): Promise<void> {
    if (this.running || this.disposed)
      throw new Error("Wait for the current reMarkable operation to finish.");
    const review = this.reviews.find((entry) => entry.source.item.id === id);
    if (!review) throw new Error("Refresh reMarkable to load current matches.");
    this.running = true;
    this.syncRefreshButton?.setDisabled(true);
    this.renderReviews();
    try {
      await this.sourceRepository(
        () => !this.disposed && this.reviews.includes(review),
      ).resolve(review, targetPath);
      this.setReviews(
        this.reviews
          .filter((entry) => entry !== review)
          .map((entry) => ({
            ...entry,
            candidates: entry.candidates.filter(
              (book) => book.path !== targetPath,
            ),
          }))
          .filter((entry) => !entry.existing || entry.candidates.length),
      );
    } finally {
      this.running = false;
      this.syncRefreshButton?.setDisabled(false);
      if (!this.disposed) this.renderReviews();
    }
  }
  confirmUnlink(book: Book): void {
    const id = book.properties["remarkable-uuid"];
    if (
      this.disposed ||
      this.running ||
      typeof id !== "string" ||
      !UUID.test(id)
    ) {
      new Notice("Jacket: wait for the current refresh and reopen the book.");
      return;
    }
    this.unlinkDialog?.close();
    const modal = new Modal(this.app);
    this.unlinkDialog = modal;
    modal.modalEl.addClass("jacket-modal");
    modal.setTitle("Unlink reader?");
    modal.contentEl.createEl("p", {
      text: `Remove the reader link and position from ${book.title}? Your reading status and notes will be kept. You can allow this document to sync again in Jacket settings.`,
    });
    new Setting(modal.contentEl)
      .addButton((button) =>
        button.setButtonText("Cancel").onClick(() => modal.close()),
      )
      .addButton((button) =>
        button
          .setButtonText("Unlink reader")
          .setWarning()
          .onClick(async () => {
            button.setDisabled(true);
            try {
              await this.unlink(
                book.path,
                id,
                text(book.properties["remarkable-name"]) || book.title,
              );
              modal.close();
              new Notice("Jacket: reader link removed.");
            } catch (error) {
              new Notice(
                error instanceof Error
                  ? error.message
                  : "Jacket: could not remove the reader link.",
              );
              button.setDisabled(false);
            }
          }),
      );
    modal.onClose = () => {
      if (this.unlinkDialog === modal) this.unlinkDialog = undefined;
    };
    modal.open();
  }

  async unlink(path: string, id: string, title: string): Promise<void> {
    if (this.running || this.disposed)
      throw new Error("Wait for the current reMarkable operation to finish.");
    this.running = true;
    this.syncRefreshButton?.setDisabled(true);
    try {
      await this.sourceRepository(() => !this.disposed).unlink(
        path,
        id,
        async () => {
          const before = this.settings.unlinkedDocuments;
          if (before?.some((document) => document.id === id)) return;
          this.settings.unlinkedDocuments = [...(before || []), { id, title }];
          try {
            await this.save();
          } catch {
            this.settings.unlinkedDocuments = before;
            throw new Error(
              "Could not save the sync exclusion. The book was kept unchanged.",
            );
          }
        },
      );
      this.setReviews(
        this.reviews.filter((review) => review.source.item.id !== id),
      );
    } finally {
      this.running = false;
      this.syncRefreshButton?.setDisabled(false);
      if (!this.disposed) this.renderReviews();
    }
  }

  private syncStatusElement?: HTMLElement;
  private syncCancelButton?: ButtonComponent;
  private syncRefreshButton?: ButtonComponent;
  private setSyncStatus(value: string): void {
    this.syncStatus = value;
    this.syncStatusElement?.setText(value);
  }
  start(): void {
    if (!this.disposed) this.schedule.start();
  }
  private async sourceSettingsChanged(): Promise<void> {
    this.settings.lastSyncAt = undefined;
    this.setReviews([]);
    this.syncRequest?.abort();
    await this.save();
    if (this.configurationTimer) clearTimeout(this.configurationTimer);
    this.configurationTimer = setTimeout(
      () => void this.schedule.check(true),
      1000,
    );
  }
  dispose(): void {
    this.disposed = true;
    this.schedule.stop();
    if (this.configurationTimer) clearTimeout(this.configurationTimer);
    this.folderRequest?.abort();
    this.syncRequest?.abort();
    this.settingsContainer = undefined;
    this.folderStatusElement = undefined;
    this.reviewContainer = undefined;
    this.bookReview?.modal.close();
    this.unlinkDialog?.close();
    this.unlinkedContainer = undefined;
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
    private discoverFolders?: (
      signal: AbortSignal,
      progress: (done: number, total: number) => void,
    ) => Promise<import("./cloud").Catalog>,
    private cloudTransport: CloudTransport = transport,
  ) {
    this.schedule = new SyncSchedule(
      () => {
        let connected = false;
        try {
          connected =
            this.settings.autoSync !== false &&
            UUID.test(this.settings.rootFolder) &&
            !!this.secrets().getSecret(SECRET);
        } catch {
          /* Missing host storage is surfaced by manual Connect/Refresh. */
        }
        return {
          enabled: this.settings.autoSync !== false,
          ready:
            !this.disposed && UUID.test(this.settings.rootFolder) && connected,
          busy: this.running,
          lastSyncAt: this.settings.lastSyncAt,
          lastAttemptAt: this.settings.lastAttemptAt,
          retryPending: this.settings.retryPending,
        };
      },
      () => this.refresh(true),
    );
    this.annotations = new AnnotationRepository(
      this.app,
      "Books/Annotations",
      () => !this.disposed && !this.syncRequest?.signal.aborted,
    );
  }
  isConnected(): boolean {
    try {
      return (
        UUID.test(this.settings.rootFolder) &&
        !!this.secrets().getSecret(SECRET)
      );
    } catch {
      return false;
    }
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
  private client(signal?: AbortSignal): ReadOnlyCloud {
    const token = this.secrets().getSecret(SECRET);
    if (!token)
      throw new Error(
        "Connect reMarkable using a registration code in Jacket settings first.",
      );
    return new ReadOnlyCloud(
      async (request) => {
        if (this.disposed) throw new Error("Connection closed.");
        return this.cloudTransport(request);
      },
      token,
      signal,
    );
  }
  async refresh(background = false): Promise<boolean> {
    if (this.running || this.disposed) {
      if (!background && !this.disposed)
        new Notice("Jacket: a reMarkable refresh is already running.");
      return false;
    }
    this.running = true;
    const controller = new AbortController();
    this.syncRequest = controller;
    let timedOut = false;
    const deadline = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 10 * 60000);
    this.syncCancelButton?.setDisabled(false);
    this.syncRefreshButton?.setDisabled(true);
    this.renderReviews();
    this.setSyncStatus("Connecting to reMarkable…");
    this.annotationIssues = [];
    try {
      if (!UUID.test(this.settings.rootFolder))
        throw new Error(
          "Select a reMarkable source folder in Jacket settings.",
        );
      const client = this.client(controller.signal);
      // Persist attempts separately: a restart must not turn partial failures
      // into either a six-hour delay or an immediate retry loop.
      this.settings.lastAttemptAt = new Date().toISOString();
      this.settings.retryPending = true;
      await this.save();
      const catalog = await client.catalog((done, total) =>
        this.setSyncStatus(`Reading catalog metadata: ${done} of ${total}`),
      );
      if (this.disposed) return false;
      const repository = this.sourceRepository(
        () => !this.disposed && !controller.signal.aborted,
      );
      this.setSyncStatus("Updating local book properties…");
      const unlinked = new Set(
        this.settings.unlinkedDocuments?.map((document) => document.id),
      );
      const report = await repository.apply(
        catalog,
        this.settings.rootFolder,
        this.settings.includeTags,
        unlinked,
      );
      if (controller.signal.aborted) throw new CloudCancelledError();
      const previousReviews = new Set(
        this.reviews.map((review) => review.source.item.id),
      );
      this.setReviews(repository.reviews);
      const newReviews = this.reviews.some(
        (review) => !previousReviews.has(review.source.item.id),
      );
      const reviews = this.reviews.length
        ? ` ${this.reviews.length} awaiting review. Open a marked book in Jacket or review them in settings.`
        : "";
      const annotations = {
        updated: 0,
        unchanged: 0,
        empty: 0,
        conflicts: 0,
        failed: 0,
      };
      if (this.settings.syncAnnotations !== false) {
        const importer = this.annotations;
        const selected = selectBooks(
          catalog.items,
          this.settings.rootFolder,
          this.settings.includeTags,
        ).filter((book) => !unlinked.has(book.item.id));
        let completed = 0;
        for (const book of selected) {
          if (controller.signal.aborted) throw new CloudCancelledError();
          this.setSyncStatus(
            `Syncing annotations: ${++completed} of ${selected.length}`,
          );
          if (this.disposed) return false;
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
            if (
              error instanceof CloudAuthError ||
              error instanceof CloudCancelledError
            )
              throw error;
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
      if (controller.signal.aborted) throw new CloudCancelledError();
      const retryPending =
        !catalog.complete || report.failed > 0 || annotations.failed > 0;
      this.settings.retryPending = retryPending;
      // Local conflicts require user review; repeated background attempts cannot
      // resolve them. Transient failures retain the bounded retry schedule.
      if (!retryPending) this.settings.lastSyncAt = new Date().toISOString();
      await this.save();
      this.setSyncStatus(
        `${retryPending ? "Refresh incomplete. Failed items will be retried automatically when automatic sync is enabled." : "Refresh complete."} ${report.created} added, ${report.updated} updated; ${report.failed + annotations.failed} failed, ${report.conflicts + annotations.conflicts} conflicts.`,
      );
      if (
        !background ||
        retryPending ||
        newReviews ||
        report.conflicts > 0 ||
        annotations.conflicts > 0
      )
        new Notice(
          `Jacket reMarkable: ${report.created} added, ${report.updated} updated, ${report.unchanged} unchanged, ${report.conflicts} conflicts, ${report.failed} failed. Annotations: ${annotations.updated} updated, ${annotations.unchanged} unchanged, ${annotations.empty} empty, ${annotations.conflicts} conflicts, ${annotations.failed} failed.${reviews}`,
          12000,
        );
      return !retryPending;
    } catch (error) {
      if (this.disposed) return false;
      const message = timedOut
        ? "reMarkable refresh timed out. Completed local changes were preserved."
        : error instanceof Error
          ? error.message
          : "reMarkable refresh failed.";
      this.setSyncStatus(message);
      new Notice(message);
      return false;
    } finally {
      clearTimeout(deadline);
      if (this.syncRequest === controller) this.syncRequest = undefined;
      this.running = false;
      this.syncCancelButton?.setDisabled(true);
      this.syncRefreshButton?.setDisabled(false);
      if (!this.disposed) this.renderReviews();
    }
  }

  display(container: HTMLElement): void {
    this.settingsContainer = container;
    container.createEl("h3", { text: "reMarkable Cloud" });
    container.createEl("p", {
      text: "Import book catalog entries, reading positions and optional annotations. Book files are never downloaded. Handwriting stays local as SVG without a book background or OCR.",
    });
    let code = "";
    const instructions = container.createEl("p");
    instructions.createSpan({
      text: "For a new connection, obtain a one-time code at ",
    });
    instructions.createEl("a", {
      text: "reMarkable device registration",
      href: "https://my.remarkable.com/device/browser/connect",
    });
    instructions.createSpan({
      text: ". Connect separately on each device. Jacket stores the credential in Obsidian SecretStorage for later refreshes.",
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
              this.cloudTransport,
              code,
              crypto.randomUUID(),
            );
            secrets.setSecret(SECRET, token);
            await this.sourceSettingsChanged();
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
    let cancelLoading: ButtonComponent | undefined;
    const status = container.createDiv({
      attr: { role: "status", "aria-live": "polite" },
    });
    this.folderStatusElement = status;
    status.setText(this.folderStatus);
    new Setting(container)
      .setName("Source folder")
      .setDesc(
        "Choose the folder to sync. Nested folders are included; trash is excluded.",
      )
      .addDropdown((d) => {
        d.selectEl.setAttribute("aria-label", "Source folder");
        d.selectEl.style.maxWidth = "260px";
        d.addOption(
          "",
          this.folders.length ? "Select a folder" : "Load folders first",
        );
        const byID = new Map(this.folders.map((folder) => [folder.id, folder]));
        const path = (folder: SourceItem): string => {
          const parts: string[] = [];
          const seen = new Set<string>();
          let current: SourceItem | undefined = folder;
          while (current && !seen.has(current.id)) {
            seen.add(current.id);
            parts.unshift(
              typeof current.metadata.visibleName === "string"
                ? current.metadata.visibleName
                : "Untitled folder",
            );
            current = byID.get(String(current.metadata.parent));
          }
          return parts.join(" / ");
        };
        for (const folder of [...this.folders].sort((a, b) =>
          path(a).localeCompare(path(b)),
        ))
          d.addOption(folder.id, path(folder));
        if (this.settings.rootFolder && !byID.has(this.settings.rootFolder))
          d.addOption(this.settings.rootFolder, "Saved folder — load names");
        d.setValue(this.settings.rootFolder)
          .setDisabled(!this.folders.length && !this.settings.rootFolder)
          .onChange(async (value) => {
            this.settings.rootFolder = value;
            await this.sourceSettingsChanged();
          });
      })
      .addButton((b) =>
        b
          .setButtonText(this.folderRequest ? "Loading…" : "Load folders")
          .setDisabled(!!this.folderRequest)
          .onClick(async () => {
            if (this.folderRequest) return;
            const controller = new AbortController();
            this.folderRequest = controller;
            b.setDisabled(true).setButtonText("Loading…");
            cancelLoading?.setDisabled(false);
            let timedOut = false;
            const timer = setTimeout(() => {
              timedOut = true;
              controller.abort();
            }, 120000);
            this.folderStatus = "Connecting to reMarkable…";
            this.folderStatusElement?.setText(this.folderStatus);
            try {
              const progress = (done: number, total: number) => {
                if (this.disposed) return;
                this.folderStatus = `Checking folder metadata: ${done} of ${total}`;
                this.folderStatusElement?.setText(this.folderStatus);
              };
              const catalog = await (this.discoverFolders
                ? this.discoverFolders(controller.signal, progress)
                : this.client(controller.signal).folders(progress));
              if (this.disposed || controller.signal.aborted) return;
              this.folders = catalog.items;
              this.folderStatus = catalog.complete
                ? this.folders.length
                  ? `Loaded ${this.folders.length} folders.`
                  : "No available folders found."
                : `Loaded ${this.folders.length} folders; ${catalog.failed.length} items failed. Retry to get a complete folder list.`;
            } catch (error) {
              if (this.disposed) return;
              this.folderStatus = timedOut
                ? "Folder loading timed out. Retry the request."
                : controller.signal.aborted
                  ? "Folder loading cancelled."
                  : error instanceof Error
                    ? error.message
                    : "Could not load folders.";
            } finally {
              clearTimeout(timer);
              if (this.folderRequest === controller)
                this.folderRequest = undefined;
              b.setDisabled(false).setButtonText("Load folders");
              cancelLoading?.setDisabled(true);
              if (!this.disposed) this.displayFresh(container);
            }
          }),
      )
      .addButton((b) => {
        cancelLoading = b;
        b.setButtonText("Cancel")
          .setDisabled(!this.folderRequest)
          .onClick(() => this.folderRequest?.abort());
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
          await this.sourceSettingsChanged();
        }),
      );
    new Setting(container)
      .setName("Automatic sync")
      .setDesc(
        "Refresh on vault open and every 6 hours while Obsidian is open. New books, positions and annotations sync without pressing Refresh now.",
      )
      .addToggle((t) =>
        t.setValue(this.settings.autoSync !== false).onChange(async (value) => {
          this.settings.autoSync = value;
          await this.save();
          if (value) void this.schedule.check(true);
        }),
      );
    if (this.settings.lastSyncAt)
      container.createEl("p", {
        text: `Last successful refresh: ${new Date(this.settings.lastSyncAt).toLocaleString()}`,
      });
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
            await this.sourceSettingsChanged();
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
        "Initial status follows the first position. Later progress can start To read books; Finished, Paused and Abandoned stay unchanged. Personal notes and metadata are preserved.",
      )
      .addButton((b) => {
        this.syncRefreshButton = b;
        b.setButtonText("Refresh now")
          .setDisabled(this.running)
          .onClick(async () => {
            await this.refresh();
            this.displayFresh(container);
          });
      })
      .addButton((b) => {
        this.syncCancelButton = b;
        b.setButtonText("Cancel refresh")
          .setDisabled(!this.running)
          .onClick(() => this.syncRequest?.abort());
      });
    this.syncStatusElement = container.createDiv({
      attr: { role: "status", "aria-live": "polite" },
    });
    this.syncStatusElement.setText(this.syncStatus);
    this.reviewContainer = container.createDiv();
    this.unlinkedContainer = container.createDiv();
    this.renderReviews();
  }

  private renderReviews(): void {
    this.renderUnlinkedDocuments();
    if (this.reviewContainer) {
      this.reviewContainer.empty();
      if (this.reviews.length) {
        this.reviewContainer.createEl("h4", { text: "Review reader matches" });
        this.renderReviewChoices(this.reviewContainer, this.reviews);
      }
    }
    if (this.bookReview) {
      const { modal, path } = this.bookReview;
      const reviews = this.matchesFor(path);
      if (reviews.length) {
        modal.contentEl.empty();
        this.renderReviewChoices(modal.contentEl, reviews);
      } else {
        modal.close();
      }
    }
  }

  private renderUnlinkedDocuments(): void {
    const container = this.unlinkedContainer;
    if (!container) return;
    container.empty();
    const documents = this.settings.unlinkedDocuments;
    if (!documents?.length) return;
    container.createEl("h4", { text: "Unlinked reader documents" });
    for (const { id, title } of documents)
      new Setting(container).setName(title).addButton((button) =>
        button
          .setButtonText("Allow sync")
          .setDisabled(this.running)
          .onClick(async () => {
            if (this.running || this.disposed) return;
            this.running = true;
            this.syncRefreshButton?.setDisabled(true);
            this.renderReviews();
            const before = this.settings.unlinkedDocuments;
            this.settings.unlinkedDocuments = before?.filter(
              (document) => document.id !== id,
            );
            try {
              await this.save();
              new Notice(
                "Jacket: this document will be considered on the next refresh.",
              );
            } catch {
              this.settings.unlinkedDocuments = before;
              new Notice("Jacket: could not update the sync exclusion.");
            } finally {
              this.running = false;
              this.syncRefreshButton?.setDisabled(false);
              if (!this.disposed) this.renderReviews();
            }
          }),
      );
  }

  private renderReviewChoices(
    container: HTMLElement,
    reviews: SourceReview[],
  ): void {
    if (reviews.length === 1 && reviews[0].candidates.length === 1)
      container.createEl("p", {
        text: "Link this reader document to this book?",
      });
    for (const review of reviews) {
      const { item, folder } = review.source;
      const title = text(item.metadata.visibleName) || "Untitled book";
      const source = new Setting(container)
        .setName(title)
        .setDesc(
          `${folder} · ${String(item.content.fileType).toUpperCase()} · ${item.id.slice(-8)}`,
        );
      source.controlEl.style.flexWrap = "wrap";
      const desc = source.descEl;
      if (review.existing) {
        desc.createEl("br");
        desc.createSpan({ text: "Current reader note: " });
        const link = desc.createEl("a", { text: review.existing });
        link.onclick = () =>
          void this.app.workspace.openLinkText(review.existing!, "", true);
        desc.createEl("br");
        desc.createSpan({
          text: "Linking keeps this note at its current path and takes its card out of the library.",
        });
      }
      const selection = desc.createDiv();
      const candidateLabel = (book: Book) =>
        [
          book.title,
          book.author.join(", "),
          book.published,
          ...seriesMemberships(book.properties).map(seriesLabel),
          text(book.properties.isbn),
        ]
          .filter(Boolean)
          .join(" · ");
      const showCandidate = (book?: Book) => {
        selection.empty();
        if (!book) return;
        selection.createSpan({ text: "Library book: " });
        const link = selection.createEl("a", {
          text: candidateLabel(book),
          attr: { title: book.path },
        });
        link.onclick = () =>
          void this.app.workspace.openLinkText(book.path, "", true);
      };
      let target: string | undefined;
      let linkButton: ButtonComponent | undefined;
      const resolve = async (path?: string) => {
        try {
          await this.resolveReview(item.id, path);
          new Notice(
            path
              ? "Jacket: reader linked to the library book."
              : "Jacket: reader document kept as a separate card.",
          );
        } catch (error) {
          new Notice(
            error instanceof Error
              ? error.message
              : "Could not save the reader link. Refresh and retry.",
          );
        }
      };
      if (review.candidates.length === 1) {
        const [candidate] = review.candidates;
        showCandidate(candidate);
        source.addButton((button) =>
          button
            .setButtonText("Link reader")
            .setCta()
            .setDisabled(this.running)
            .onClick(() => resolve(candidate.path)),
        );
      } else if (review.candidates.length > 1) {
        source
          .addDropdown((d) => {
            d.selectEl.setAttribute("aria-label", `Library book for ${title}`);
            d.selectEl.style.maxWidth = "260px";
            d.addOption("", "Choose a library book");
            for (const book of review.candidates)
              d.addOption(book.path, `${candidateLabel(book)} · ${book.path}`);
            d.setDisabled(this.running).onChange((path) => {
              target = path || undefined;
              linkButton?.setDisabled(!target);
              showCandidate(
                review.candidates.find((book) => book.path === path),
              );
            });
          })
          .addButton((b) => {
            linkButton = b;
            b.setButtonText("Link reader")
              .setDisabled(true)
              .onClick(() => {
                if (target) void resolve(target);
              });
          });
      }
      if (review.canKeepSeparate)
        source.addButton((b) =>
          b
            .setButtonText(
              review.existing ? "Keep separate" : "Add separate card",
            )
            .setDisabled(this.running)
            .onClick(() => resolve()),
        );
    }
  }
  private displayFresh(container: HTMLElement): void {
    if (this.disposed) return;
    const target = this.settingsContainer?.isConnected
      ? this.settingsContainer
      : container;
    if (!target.isConnected) return;
    target.empty();
    this.display(target);
  }
}
