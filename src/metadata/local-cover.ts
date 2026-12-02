import { App, TFile } from "obsidian";
import { Book, Properties } from "../books";
import { object, same } from "./catalog";
import { imageExtension } from "./client";
export type LocalCover = { bytes: ArrayBuffer; file?: TFile };
const equalBytes = (a: ArrayBuffer, b: ArrayBuffer): boolean => {
  const left = new Uint8Array(a),
    right = new Uint8Array(b);
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
};
export class LocalCoverRepository {
  constructor(private app: App) {}
  async apply(
    book: Book,
    snapshot: Properties,
    selection: LocalCover,
  ): Promise<void> {
    const bytes = selection.bytes.slice(0),
      before = structuredClone(snapshot);
    const ext = imageExtension(bytes);
    const note = this.app.vault.getAbstractFileByPath(book.path);
    if (!(note instanceof TFile))
      throw new Error(
        "The book note moved or no longer exists. Reopen it and try again.",
      );
    let file = selection.file;
    if (file) {
      if (
        !/\.(jpe?g|png|webp)$/i.test(file.path) ||
        this.app.vault.getAbstractFileByPath(file.path) !== file
      )
        throw new Error(
          "The selected image moved or no longer exists. Choose it again.",
        );
      const current = await this.app.vault.readBinary(file);
      if (!equalBytes(current, bytes))
        throw new Error("The image changed after preview. Choose it again.");
    } else {
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      )
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      const path = `Books/Covers/folio-local-${hash}.${ext}`;
      for (const folder of ["Books", "Books/Covers"])
        if (!this.app.vault.getAbstractFileByPath(folder))
          await this.app.vault.createFolder(folder);
      const existing = this.app.vault.getAbstractFileByPath(path);
      if (existing) {
        if (
          !(existing instanceof TFile) ||
          !equalBytes(await this.app.vault.readBinary(existing), bytes)
        )
          throw new Error(
            "An existing cover file changed. Choose an image from the vault instead.",
          );
        file = existing;
      } else file = await this.app.vault.createBinary(path, bytes);
    }
    const path = file.path;
    await this.app.fileManager.processFrontMatter(note, (p) => {
      if (
        p.type !== "book" ||
        p["remarkable-uuid"] !== before["remarkable-uuid"]
      )
        throw new Error(
          "This book changed after preview. Reopen it and try again.",
        );
      for (const key of ["cover", "cover-source", "cover-url", "cover-edition"])
        if (!same(p[key], before[key]))
          throw new Error(
            "The cover changed after preview. Reopen it and try again.",
          );
      const sources = object(p["metadata-field-sources"]);
      if (!same(sources.cover, object(before["metadata-field-sources"]).cover))
        throw new Error(
          "The cover changed after preview. Reopen it and try again.",
        );
      p.cover = `[[${path}]]`;
      p["cover-source"] = "local";
      delete p["cover-url"];
      delete p["cover-edition"];
      p["metadata-field-sources"] = {
        ...sources,
        cover: { provider: "local", path },
      };
    });
  }
}
