import { Properties } from "../books";
import { SourceItem, UUID } from "./cloud";
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
const names = (v: unknown): string[] =>
  Array.isArray(v)
    ? v
        .map((t) => (typeof t === "string" ? t : record(t).name))
        .filter((t): t is string => typeof t === "string")
    : [];
export function pageOrder(content: Properties): string[] {
  const modern = record(content.cPages);
  let pages: string[];
  if (Array.isArray(modern.pages)) {
    // The actual SDK and reference preserve array order. idx is an opaque fractional key.
    pages = modern.pages
      .filter((p) => record(p).deleted === undefined)
      .map((p) => record(p).id)
      .filter((id): id is string => typeof id === "string");
  } else pages = names(content.pages);
  return pages;
}
export interface Position {
  page: number;
  count: number;
  percent: number;
  pageID?: string;
  lastOpened?: string;
}
export function position(
  content: Properties,
  metadata: Properties,
): Position | undefined {
  const modern = record(content.cPages);
  const pages = pageOrder(content);
  if (!pages.length || new Set(pages).size !== pages.length) return;
  const lastID = record(modern.lastOpened).value;
  let index: number;
  if (typeof lastID === "string" && lastID) {
    index = pages.indexOf(lastID);
    // A deleted/unknown modern page is not a valid legacy index into another order.
    if (index < 0) return;
  } else {
    const value = metadata.lastOpenedPage ?? content.lastOpenedPage;
    if (typeof value !== "number" || !Number.isInteger(value)) return;
    index = value;
  }
  if (index < 0 || index >= pages.length) return;
  const result: Position = {
    page: index + 1,
    count: pages.length,
    percent:
      index === 0
        ? 0
        : index === pages.length - 1
          ? 100
          : Math.min(
              99.9,
              Math.max(
                0.1,
                Math.round((index / (pages.length - 1)) * 1000) / 10,
              ),
            ),
    pageID: pages[index],
  };
  // Source uses epoch-millisecond strings. Keep raw precision; reject invalid dates.
  if (
    typeof metadata.lastOpened === "string" &&
    /^\d{12,14}$/.test(metadata.lastOpened) &&
    Number.isFinite(new Date(Number(metadata.lastOpened)).getTime())
  )
    result.lastOpened = metadata.lastOpened;
  return result;
}
export interface SourceBook {
  item: SourceItem;
  folder: string;
  tags: string[];
  position?: Position;
}
export function selectBooks(
  items: SourceItem[],
  rootID: string,
  includeTags: string[] = [],
): SourceBook[] {
  if (!UUID.test(rootID)) throw new Error("Select a reMarkable source folder.");
  const byID = new Map<string, SourceItem>();
  for (const item of items) {
    if (byID.has(item.id))
      throw new Error("Duplicate reMarkable source identity.");
    byID.set(item.id, item);
  }
  const root = byID.get(rootID);
  if (
    !root ||
    root.metadata.type !== "CollectionType" ||
    root.metadata.deleted === true
  )
    throw new Error(
      "The selected reMarkable folder is unavailable. No notes were changed.",
    );
  const chain = (item: SourceItem): SourceItem[] | undefined => {
    const parents: SourceItem[] = [];
    const seen = new Set<string>([item.id]);
    let next = item.metadata.parent;
    while (typeof next === "string" && next) {
      if (next === "trash" || seen.has(next)) return;
      seen.add(next);
      const parent = byID.get(next);
      if (
        !parent ||
        parent.metadata.type !== "CollectionType" ||
        parent.metadata.deleted === true
      )
        return;
      parents.unshift(parent);
      next = parent.metadata.parent;
    }
    return parents;
  };
  if (!chain(root))
    throw new Error(
      "The selected reMarkable folder is in trash or has an incomplete hierarchy.",
    );
  return items.flatMap((item) => {
    if (
      item.metadata.type !== "DocumentType" ||
      item.metadata.deleted === true ||
      !["pdf", "epub"].includes(String(item.content.fileType))
    )
      return [];
    const parents = chain(item);
    if (!parents?.some((p) => p.id === rootID)) return [];
    const tags = [
      ...new Set([...parents, item].flatMap((p) => names(p.content.tags))),
    ].sort();
    if (includeTags.length && !includeTags.some((t) => tags.includes(t)))
      return [];
    return [
      {
        item,
        tags,
        folder: parents
          .map((p) => String(p.metadata.visibleName || p.id))
          .join("/"),
        position: position(item.content, item.metadata),
      },
    ];
  });
}
/** Source-owned keys only. No status, history, ratings, covers or catalog facts. */
export function sourceProperties(book: SourceBook): Properties {
  const values: Properties = {
    "remarkable-uuid": book.item.id,
    "remarkable-name": book.item.metadata.visibleName,
    "remarkable-folder": book.folder,
    "remarkable-tags": book.tags,
    "remarkable-format": book.item.content.fileType,
    "remarkable-source-hash": book.item.hash,
    "remarkable-present": true,
    "remarkable-presence-stale": false,
  };
  if (book.position) {
    Object.assign(values, {
      "remarkable-page": book.position.page,
      "remarkable-page-count": book.position.count,
      "remarkable-progress": book.position.percent,
      "remarkable-page-id": book.position.pageID,
    });
    if (book.position.lastOpened)
      values["remarkable-last-opened"] = book.position.lastOpened;
  }
  return values;
}

/** Full-catalog presence, deliberately independent of import folder/tag selection. */
export function catalogPresence(
  byID: ReadonlyMap<string, SourceItem>,
  id: string,
  complete: boolean,
): boolean | undefined {
  let item = byID.get(id);
  if (!item) return complete ? false : undefined;
  if (
    item.metadata.type !== "DocumentType" ||
    !["epub", "pdf"].includes(String(item.content.fileType))
  )
    return undefined;
  const seen = new Set<string>();
  while (item) {
    if (item.metadata.deleted === true || item.metadata.parent === "trash")
      return false;
    if (seen.has(item.id)) return undefined;
    seen.add(item.id);
    if (item.metadata.parent === "") return true;
    if (typeof item.metadata.parent !== "string") return undefined;
    item = byID.get(item.metadata.parent);
    if (!item || item.metadata.type !== "CollectionType") return undefined;
  }
  return undefined;
}
