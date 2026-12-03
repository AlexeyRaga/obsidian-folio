import { type Book, seriesMemberships } from "./books";

export interface SeriesGroup {
  key: string;
  title: string;
  authors: string;
  books: Book[];
  positions: Map<string, number | undefined>;
}
const normalized = (s: string): string =>
  s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** Unknown/ambiguous volume labels remain unknown rather than guessed. */
export function seriesPosition(book: Book, name?: string): number | undefined {
  const entries = seriesMemberships(book.properties);
  return (
    name
      ? entries.find((e) => normalized(e.name) === normalized(name))
      : entries[0]
  )?.position;
}

/** Only an unambiguous saved provider series ID can cross author boundaries. */
export function seriesIdentity(book: Book, name: string): string | undefined {
  const sources = book.properties["metadata-field-sources"] as
    | Record<string, unknown>
    | undefined;
  const source = sources?.series as Record<string, unknown> | undefined;
  if (!source || !Array.isArray(source.identities)) return;
  const ids = new Set<string>();
  for (const raw of source.identities) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    if (
      typeof entry.name !== "string" ||
      normalized(entry.name) !== normalized(name) ||
      (entry.provider !== source.provider && source.provider !== "manual")
    )
      continue;
    if (
      entry.provider === "litres" &&
      typeof entry.id === "string" &&
      /^\d+$/.test(entry.id)
    )
      ids.add(`litres:${entry.id}`);
  }
  return ids.size === 1 ? [...ids][0] : undefined;
}

/** Display groups only: never merge local notes or infer missing volumes. */
export function groupBySeries(
  books: readonly Book[],
  universe: readonly Book[] = books,
): SeriesGroup[] {
  const authorKey = (book: Book) =>
    [...new Set(book.author.map(normalized).filter(Boolean))].sort();
  const fallbackKey = (book: Book, name: string) =>
    JSON.stringify([
      normalized(name),
      authorKey(book).length ? authorKey(book) : book.path,
    ]);
  // Resolve manual/legacy memberships only against a unique, author-compatible source.
  // Use the full library so changing filters cannot manufacture an unambiguous match.
  const known = new Map<string, Set<string>>();
  for (const book of universe)
    for (const entry of seriesMemberships(book.properties)) {
      const id = seriesIdentity(book, entry.name);
      if (!id) continue;
      const key = fallbackKey(book, entry.name);
      const ids = known.get(key) ?? new Set<string>();
      ids.add(id);
      known.set(key, ids);
    }
  const groups = new Map<string, SeriesGroup>();
  for (const book of books) {
    const memberships = seriesMemberships(book.properties);
    for (const membership of memberships.length
      ? memberships
      : [{ name: "" }]) {
      const title = membership.name;
      // Provider identity is independent of author names and displayed series titles.
      const fallback = fallbackKey(book, title);
      const compatible = known.get(fallback);
      const sourceId = title
        ? (seriesIdentity(book, title) ??
          (compatible?.size === 1 ? [...compatible][0] : undefined))
        : undefined;
      const key = title
        ? sourceId
          ? `source:${sourceId}`
          : fallback
        : "no-series";
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          title: title || "No series",
          authors: title ? book.author.join(", ") : "",
          books: [],
          positions: new Map(),
        };
        groups.set(key, group);
      }
      if (!group.books.some((b) => b.path === book.path)) {
        group.books.push(book);
        group.positions.set(book.path, membership.position);
      } else if (group.positions.get(book.path) !== membership.position) {
        group.positions.set(book.path, undefined);
      }
      group.authors = title
        ? [...new Set(group.books.flatMap((b) => b.author))].join(", ")
        : "";
    }
  }
  return [...groups.values()]
    .sort((a, b) =>
      a.key === "no-series"
        ? 1
        : b.key === "no-series"
          ? -1
          : a.title.localeCompare(b.title) ||
            a.authors.localeCompare(b.authors),
    )
    .map((group) => ({
      ...group,
      // Stable ties retain the user's current sorting; No series retains it entirely.
      books:
        group.key === "no-series"
          ? group.books
          : group.books.sort((a, b) => {
              const ap = group.positions.get(a.path),
                bp = group.positions.get(b.path);
              return ap == null
                ? bp == null
                  ? 0
                  : 1
                : bp == null
                  ? -1
                  : ap - bp;
            }),
    }));
}
