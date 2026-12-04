import { App, getFrontMatterInfo, parseYaml, TFile } from "obsidian";
import { Properties } from "../books";

function parts(content: string): {
  prefix: string;
  body: string;
  properties: Properties;
} {
  const info = getFrontMatterInfo(content);
  const properties: unknown = info.exists
    ? parseYaml(info.frontmatter)
    : undefined;
  if (
    !properties ||
    typeof properties !== "object" ||
    Array.isArray(properties) ||
    (properties as Properties).type !== "book"
  )
    throw new Error(
      "This file is no longer a book note. Your draft is kept here.",
    );
  return {
    prefix: content.slice(0, info.contentStart),
    body: content.slice(info.contentStart),
    properties: properties as Properties,
  };
}
export class NoteBodyConflict extends Error {
  constructor() {
    super(
      "This note changed elsewhere. Your draft is kept here. Open note to merge the changes.",
    );
  }
}
/** Per-view draft. Writes replace only the body of the latest file, never a frontmatter snapshot. */
export class BookNoteSession {
  text: string;
  private failure?: { message: string; bodyConflict: boolean };
  saving = false;
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<void>;
  private listeners = new Set<() => void>();
  private constructor(
    private app: App,
    readonly file: TFile,
    private baseline: string,
    private identity: Properties,
    private newline: string,
    private delay: number,
  ) {
    this.text = baseline;
  }
  static async open(
    app: App,
    file: TFile,
    delay = 500,
  ): Promise<BookNoteSession> {
    if (app.vault.getAbstractFileByPath(file.path) !== file)
      throw new Error("The note moved or no longer exists.");
    const content = await app.vault.read(file),
      parsed = parts(content);
    return new BookNoteSession(
      app,
      file,
      parsed.body,
      structuredClone(parsed.properties),
      content.includes("\r\n") ? "\r\n" : "\n",
      delay,
    );
  }
  get dirty(): boolean {
    return this.text !== this.baseline;
  }
  get error(): string | undefined {
    return this.failure?.message;
  }
  get bodyConflict(): boolean {
    return this.failure?.bodyConflict === true;
  }
  listen(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }
  private notify(): void {
    for (const callback of this.listeners) callback();
  }
  update(text: string): void {
    this.text = text.replace(/\r?\n/g, this.newline);
    this.notify();
    if (!this.error) this.schedule();
  }
  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, this.delay);
  }
  async retry(): Promise<void> {
    this.failure = undefined;
    this.notify();
    await this.flush();
  }
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.pending) {
      await this.pending;
      if (this.dirty && !this.error) await this.flush();
      return;
    }
    if (!this.dirty || this.error) return;
    const next = this.text,
      expected = this.baseline;
    this.saving = true;
    // Install the pending promise before callbacks can trigger another flush.
    this.pending = Promise.resolve()
      .then(async () => {
        if (this.app.vault.getAbstractFileByPath(this.file.path) !== this.file)
          throw new Error(
            "The note moved or no longer exists. Your draft is kept here.",
          );
        await this.app.vault.process(this.file, (content) => {
          if (
            this.app.vault.getAbstractFileByPath(this.file.path) !== this.file
          )
            throw new Error("The note was replaced. Your draft is kept here.");
          const current = parts(content);
          // Enrichment may add/replace catalog IDs while editing the same local note.
          // Only rebinding an existing device document changes the draft's source identity.
          const source = this.identity["remarkable-uuid"];
          if (
            source !== undefined &&
            current.properties["remarkable-uuid"] !== source
          )
            throw new Error("Book source identity changed.");
          if (current.body !== expected && current.body !== next)
            throw new NoteBodyConflict();
          return current.prefix + next;
        });
        this.baseline = next;
      })
      .catch((error) => {
        this.failure = {
          bodyConflict: error instanceof NoteBodyConflict,
          message:
            error instanceof NoteBodyConflict
              ? error.message
              : error instanceof Error &&
                  /identity|no longer|replaced|draft is kept/.test(
                    error.message,
                  )
                ? "The note or its identity changed, or it could not be saved. Your draft is kept here. Open note to review it."
                : "Could not save notes. Your draft is kept here. Retry or use Open note.",
        };
      })
      .finally(() => {
        this.pending = undefined;
        this.saving = false;
        this.notify();
        if (this.dirty && !this.error) this.schedule();
      });
    this.notify();
    await this.pending;
  }
}
