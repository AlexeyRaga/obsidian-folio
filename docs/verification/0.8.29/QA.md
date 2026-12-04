# CodeMirror inline notes acceptance — 0.8.29

The earlier 0.8.28 textarea was replaced with a standalone CodeMirror 6 editor using public @codemirror modules. Obsidian's active Editor/MarkdownView APIs do not provide a supported ready-made embedded Live Preview control for a plugin panel. No private editor constructor, monkey patch, plugin dependency or moving a core view's DOM was used.

The embedded editor uses Markdown language support, list editing, selection, history/undo/redo, soft wrapping, spellcheck attributes, theme colors and Obsidian note-font variables. Standard cm-* token classes and CSS variables provide syntax styling. A persistent EditorState retains selection/history through a Folio repaint. The same body-only atomic autosave/conflict protection is unchanged. This is source-mode Markdown editing; Obsidian Live Preview, vault wikilink completion, image pasting and arbitrary editor extensions are not claimed.

Validation:
- All 17 offline suites passed, including the 8-case notes concurrency suite.
- Production typecheck/build/package and diff checks passed. Shared CodeMirror state/view/language/commands modules stay external as provided by Obsidian; Markdown/HTML language parsers are bundled with MIT notices added to NOTICE.
- Actual isolated-vault plugin load succeeded with the new editor modules.
- Eight native acceptance groups passed: autosave without Save; concurrent property preservation; focus/caret/text after repaint; actual Folio property actions; dark/light color and note-font matching plus Markdown syntax; undo/redo across autosave/property repaint; Done preview; concurrent external body conflict with both texts preserved.
- Test-only theme changes are restored in finally. A first theme check had a syntax error in its test string; after correction the complete run passed. Synthetic screenshot /tmp/folio-inline-notes-conflict.png inspected.
- Installed 0.8.29 only after checking no source/update/dialog activity or open note drafts. Settings, queue/view and book count preserved; five installed artifact SHA-256 comparisons passed. No deployment writes to book notes.

Physical mobile devices, arbitrary third-party themes/extensions and full Obsidian Live Preview are not covered. Unsaved/conflicting drafts remain session-only. No commit/push/release in this task.
