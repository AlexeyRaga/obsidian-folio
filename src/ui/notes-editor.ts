import { EditorState, Transaction } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { markdown, markdownKeymap } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { BookNoteSession } from "../notes/session";

const states = new WeakMap<
  BookNoteSession,
  { state: EditorState; scroll: number }
>();
const editors = new WeakMap<HTMLElement, EditorView>();
export function inlineNotesEditor(root: HTMLElement): EditorView | undefined {
  const host = root.querySelector<HTMLElement>(".jacket-notes-editor");
  return host ? editors.get(host) : undefined;
}
const highlight = HighlightStyle.define([
  {
    tag: tags.heading1,
    class: "cm-header cm-header-1",
    color: "var(--h1-color)",
    fontWeight: "var(--h1-weight)",
  },
  {
    tag: tags.heading2,
    class: "cm-header cm-header-2",
    color: "var(--h2-color)",
    fontWeight: "var(--h2-weight)",
  },
  {
    tag: tags.heading3,
    class: "cm-header cm-header-3",
    color: "var(--h3-color)",
    fontWeight: "var(--h3-weight)",
  },
  {
    tag: tags.strong,
    class: "cm-strong",
    fontWeight: "bold",
    color: "var(--bold-color)",
  },
  {
    tag: tags.emphasis,
    class: "cm-em",
    fontStyle: "italic",
    color: "var(--italic-color)",
  },
  {
    tag: tags.link,
    class: "cm-link",
    color: "var(--link-color)",
    textDecoration: "underline",
  },
  { tag: tags.url, class: "cm-url", color: "var(--link-color)" },
  {
    tag: tags.monospace,
    class: "cm-inline-code",
    fontFamily: "var(--font-monospace)",
    color: "var(--code-normal)",
  },
  {
    tag: tags.processingInstruction,
    class: "cm-formatting",
    color: "var(--text-faint)",
  },
  { tag: tags.quote, class: "cm-quote", color: "var(--blockquote-color)" },
]);

/** Standalone CM6 with Obsidian theme variables, not the private Live Preview editor. */
export class NotesEditor {
  readonly view: EditorView;
  private stored: { state: EditorState; scroll: number };
  constructor(
    host: HTMLElement,
    private session: BookNoteSession,
  ) {
    let stored = states.get(session);
    if (!stored) {
      stored = { state: EditorState.create(), scroll: 0 };
      const keep = stored;
      stored.state = EditorState.create({
        doc: session.text.replace(/\r\n/g, "\n"),
        extensions: [
          history(),
          markdown(),
          EditorView.lineWrapping,
          syntaxHighlighting(highlight),
          keymap.of([
            ...markdownKeymap,
            ...defaultKeymap,
            ...historyKeymap,
            indentWithTab,
            {
              key: "Mod-Enter",
              run: () => {
                void session.flush();
                return true;
              },
            },
          ]),
          placeholder("Write your thoughts…"),
          EditorView.contentAttributes.of({
            "aria-label": "Personal notes (Markdown)",
            "aria-multiline": "true",
            spellcheck: "true",
          }),
          EditorView.domEventHandlers({
            blur: () => {
              void session.flush();
              return false;
            },
            keydown: (event) => {
              if (event.key === "Escape") event.stopPropagation();
              return false;
            },
          }),
          EditorView.updateListener.of((update) => {
            keep.state = update.state;
            keep.scroll = update.view.scrollDOM.scrollTop;
            if (update.docChanged) session.update(update.state.doc.toString());
          }),
        ],
      });
      states.set(session, stored);
    }
    this.stored = stored;
    const normalized = session.text.replace(/\r\n/g, "\n");
    if (stored.state.doc.toString() !== normalized)
      stored.state = stored.state.update({
        changes: { from: 0, to: stored.state.doc.length, insert: normalized },
        annotations: Transaction.addToHistory.of(false),
      }).state;
    this.view = new EditorView({ state: stored.state, parent: host });
    this.view.scrollDOM.scrollTop = stored.scroll;
    editors.set(host, this.view);
  }
  sync(): void {
    const text = this.session.text.replace(/\r\n/g, "\n");
    if (!this.view.hasFocus && this.view.state.doc.toString() !== text)
      this.view.dispatch({
        changes: { from: 0, to: this.view.state.doc.length, insert: text },
        annotations: Transaction.addToHistory.of(false),
      });
    this.view.contentDOM.setAttribute(
      "aria-invalid",
      String(!!this.session.error),
    );
  }
  destroy(): void {
    this.stored.state = this.view.state;
    this.stored.scroll = this.view.scrollDOM.scrollTop;
    this.view.destroy();
  }
}
