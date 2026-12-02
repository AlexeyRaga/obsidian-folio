import { App, TFile } from "obsidian";
import { Properties, strings, text } from "./books";

export function bookStem(p: Properties): string {
  const title = text(p.title) || text(p["remarkable-name"]) || "Untitled book";
  const year = text(p.published)?.match(/\b(?:1[0-9]{3}|20[0-9]{2})\b/)?.[0];
  const author = strings(p.author).join(", ");
  let stem =
    `${title}${year ? ` (${year})` : ""}${author ? ` — ${author}` : ""}`
      .normalize("NFC")
      .replace(/[\\/:*?"<>|#^\[\]\x00-\x1f\x7f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[. ]+|[. ]+$/g, "");
  while (new TextEncoder().encode(stem).length > 190)
    stem = Array.from(stem).slice(0, -1).join("");
  return stem.trim() || "Untitled book";
}
export function managedTitle(p: Properties): boolean {
  return (
    typeof p.title === "string" &&
    (p.title === p["folio-managed-title"] || p.title === p["remarkable-name"])
  );
}
export function managedFilename(path: string, p: Properties): boolean {
  const name = path.split("/").pop();
  return (
    name === p["folio-managed-filename"] ||
    (!!p["remarkable-uuid"] && name === `reMarkable ${p["remarkable-uuid"]}.md`)
  );
}
export function bookPath(
  folder: string,
  p: Properties,
  occupied: (path: string) => boolean,
): string {
  const stem = bookStem(p),
    base = `${folder}/${stem}.md`;
  if (!occupied(base)) return base;
  const id =
    (
      text(p["remarkable-uuid"]) ||
      text(p["litres-edition-id"]) ||
      text(p["openlibrary-edition-id"]) ||
      "copy"
    )
      .replace(/[^a-z0-9-]/gi, "")
      .slice(0, 8) || "copy";
  let path = `${folder}/${stem} [${id}].md`,
    n = 2;
  while (occupied(path)) path = `${folder}/${stem} [${id}-${n++}].md`;
  return path;
}
/** Supported Obsidian rename updates links. A manual filename is never claimed. */
export async function renameManagedBook(
  app: App,
  file: TFile,
  values: Properties,
): Promise<boolean> {
  if (!managedFilename(file.path, values)) return false;
  const previous = file.path;
  const folder = previous.slice(0, previous.lastIndexOf("/"));
  const target = bookPath(
    folder,
    values,
    (path) => path !== previous && !!app.vault.getAbstractFileByPath(path),
  );
  if (target !== previous) await app.fileManager.renameFile(file, target);
  await app.fileManager.processFrontMatter(file, (p) => {
    if (p.type !== "book") return;
    if (managedFilename(previous, p))
      p["folio-managed-filename"] = target.split("/").pop();
  });
  return target !== previous;
}
