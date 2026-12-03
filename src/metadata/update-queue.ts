import { Book, Properties, strings } from "../books";

export type UpdateFilter =
  | "needs-attention"
  | "all"
  | "without-covers"
  | "missing-details"
  | "needs-review";
export interface QueuedBook {
  key?: string;
  book: Book;
  snapshot: Properties;
  state: string;
}
/** Local note identity is supplied by the vault adapter, never a title or catalog work ID. */
export function reconcileUpdateQueue<T extends QueuedBook>(
  previous: T[],
  books: Book[],
  identity: (book: Book) => string,
  create: (book: Book) => T,
): T[] {
  const old = new Map(
    previous.map((row) => [row.key ?? identity(row.book), row]),
  );
  const oldSources = new Map<string, T[]>(),
    currentSources = new Map<string, number>();
  const source = (book: Book) => {
    const id = book.properties["remarkable-uuid"];
    return typeof id === "string" && id.trim() ? id : undefined;
  };
  for (const row of previous) {
    const id = source(row.book);
    if (id) oldSources.set(id, [...(oldSources.get(id) ?? []), row]);
  }
  for (const book of books) {
    const id = source(book);
    if (id) currentSources.set(id, (currentSources.get(id) ?? 0) + 1);
  }
  const used = new Set<T>();
  return books.map((book) => {
    const key = identity(book),
      id = source(book);
    let row = old.get(key);
    // A unique source binding can recover a queue entry after an external rename/cache rebuild.
    // An ambiguous UUID must never collapse multiple local notes into one entry.
    if (
      !row &&
      id &&
      currentSources.get(id) === 1 &&
      oldSources.get(id)?.length === 1
    )
      row = oldSources.get(id)![0];
    if (
      !row ||
      used.has(row) ||
      row.snapshot["remarkable-uuid"] !== book.properties["remarkable-uuid"]
    )
      row = create(book);
    used.add(row);
    row.key = key;
    row.book = book;
    return row;
  });
}
export function coverLink(book: Book): string | undefined {
  const raw = book.properties.cover;
  if (typeof raw !== "string" || !raw.trim()) return;
  const link = raw
    .trim()
    .replace(/^!?\[\[/, "")
    .replace(/\]\]$/, "")
    .split("|")[0]
    .split("#")[0]
    .trim();
  return link || undefined;
}
/** Check local availability without fetching external URLs or replacing any cover property. */
export function availableCover(
  book: Book,
  resolve: (link: string, source: string) => boolean,
): boolean {
  const link = coverLink(book);
  return !!link && resolve(link, book.path);
}
export function missingBookDetails(book: Book): boolean {
  const synopsis = book.properties.description ?? book.properties.overview;
  return (
    !strings(book.properties.author).some((author) => author.trim()) ||
    !String(book.properties.published ?? "").trim() ||
    typeof synopsis !== "string" ||
    !synopsis.trim()
  );
}

/** Legacy series can be reviewed for an explicit structured replacement. */
export function legacySeriesFormat(book: Book): boolean {
  const series = book.properties.series;
  return typeof series === "string"
    ? !!series.trim()
    : Array.isArray(series) &&
        series.some((s) => typeof s === "string" && !!s.trim());
}
