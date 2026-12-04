import {
  App,
  Component,
  getFrontMatterInfo,
  MarkdownRenderer,
  setIcon,
  TFile,
} from "obsidian";
import { BookNoteSession } from "../notes/session";
import { NotesEditor } from "./notes-editor";

/** Markdown preview with an inline autosaving body editor. Drafts survive view repaint/navigation. */
export class InlineBookNotes extends Component {
  private alive = false;
  private revision = 0;
  private preview?: Component;
  private status?: HTMLElement;
  private message?: HTMLElement;
  private discard?: HTMLButtonElement;
  private retry?: HTMLButtonElement;
  private editor?: NotesEditor;
  private unsubscribe?: () => void;
  constructor(
    private app: App,
    private container: HTMLElement,
    private file: TFile,
    private drafts: Map<TFile, BookNoteSession>,
    private refresh: () => void,
    private actions: HTMLElement,
  ) {
    super();
  }
  onload(): void {
    this.alive = true;
    this.paint();
  }
  onunload(): void {
    this.alive = false;
    this.revision++;
    this.unsubscribe?.();
    this.editor?.destroy();
    this.actions.empty();
    // Navigation/closing commits the pending body without cancelling it on repaint.
    void this.drafts.get(this.file)?.flush();
  }
  private paint(): void {
    const revision = ++this.revision;
    this.unsubscribe?.();
    if (this.preview) this.removeChild(this.preview);
    this.container.empty();
    this.actions.empty();
    const toolbar = this.actions;
    const session = this.drafts.get(this.file);
    if (session) {
      this.status = this.container.createDiv({
        cls: "jacket-notes-status is-error",
      });
      this.status.hidden = true;
      this.message = this.status.createDiv({ attr: { role: "alert" } });
      this.discard = this.status.createEl("button", {
        cls: "jacket-btn jacket-notes-discard",
        text: "Discard draft and reload note",
        attr: { type: "button" },
      });
      this.discard.onclick = () => {
        if (!session.bodyConflict || this.drafts.get(this.file) !== session)
          return;
        this.drafts.delete(this.file);
        this.refresh();
      };
      const done = toolbar.createEl("button", {
        cls: "clickable-icon jacket-notes-action jacket-notes-done",
        attr: { type: "button", "aria-label": "Finish editing notes" },
      });
      setIcon(done, "check");
      this.retry = toolbar.createEl("button", {
        cls: "jacket-btn jacket-notes-retry",
        text: "Retry",
        attr: { type: "button", "aria-label": "Retry saving notes" },
      });
      this.retry.onclick = () => void session.retry();
      const host = this.container.createDiv({ cls: "jacket-notes-editor" });
      this.editor = new NotesEditor(host, session);
      this.unsubscribe = session.listen(() => this.updateStatus(session));
      this.updateStatus(session);
      done.onclick = () =>
        void (async () => {
          done.disabled = true;
          await session.flush();
          if (!session.dirty && !session.error) {
            this.drafts.delete(this.file);
            this.refresh();
          } else if (this.alive) done.disabled = false;
        })();
      return;
    }
    const edit = toolbar.createEl("button", {
      cls: "clickable-icon jacket-notes-action",
      attr: { type: "button", "aria-label": "Edit personal notes" },
    });
    setIcon(edit, "pencil");
    const rendered = this.container.createDiv({ cls: "jacket-notes-preview" });
    this.preview = this.addChild(new Component());
    const component = this.preview;
    edit.onclick = () =>
      void (async () => {
        edit.disabled = true;
        try {
          const draft = await BookNoteSession.open(this.app, this.file);
          if (!this.drafts.has(this.file)) this.drafts.set(this.file, draft);
          this.refresh();
          if (this.alive) this.editor?.view.focus();
        } catch {
          if (this.alive) {
            rendered.setText(
              "Could not open the note for editing. Use Open note to try again.",
            );
            edit.disabled = false;
          }
        }
      })();
    void this.app.vault
      .read(this.file)
      .then(async (content) => {
        if (!this.alive || revision !== this.revision) return;
        const body = content.slice(getFrontMatterInfo(content).contentStart);
        if (!body.trim())
          rendered.createEl("p", {
            cls: "jacket-dim",
            text: "No personal notes yet. Choose Edit to write your thoughts.",
          });
        else
          await MarkdownRenderer.render(
            this.app,
            body,
            rendered,
            this.file.path,
            component,
          );
      })
      .catch(() => {
        if (this.alive && revision === this.revision)
          rendered.setText(
            "Could not load personal notes. Use Open note to try again.",
          );
      });
  }
  private updateStatus(session: BookNoteSession): void {
    if (!this.alive) return;
    if (this.status) this.status.hidden = !session.error;
    if (this.message?.textContent !== (session.error ?? ""))
      this.message?.setText(session.error ?? "");
    if (this.discard) this.discard.hidden = !session.bodyConflict;
    if (this.retry) this.retry.hidden = !session.error;
    this.editor?.sync();
  }
}
