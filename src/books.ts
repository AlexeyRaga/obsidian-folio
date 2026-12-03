/** Folio book model. Frontmatter is authoritative; device snapshots never set status. */
export const STATUSES = [
  "To read",
  "Reading",
  "Finished",
  "Paused",
  "Abandoned",
] as const;
export type Status = (typeof STATUSES)[number];
export type Properties = Record<string, unknown>;
export interface Book {
  path: string;
  title: string;
  author: string[];
  genre: string[];
  lists: string[];
  series?: string;
  status?: Status;
  rawStatus?: string;
  rating?: number;
  liked: boolean;
  cover?: string;
  published?: string;
  properties: Properties;
}
export const strings = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v == null ? [] : [v]).filter(
    (s): s is string => typeof s === "string",
  );
export const text = (v: unknown): string | undefined =>
  typeof v === "string" || typeof v === "number" ? String(v) : undefined;
export interface SeriesMembership {
  name: string;
  position?: number;
}
export function volumeNumber(raw: unknown): number | undefined {
  if (typeof raw !== "number" && typeof raw !== "string") return;
  if (typeof raw === "string" && !/^\d+(?:\.\d+)?$/.test(raw.trim())) return;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
export function seriesMemberships(p: Properties): SeriesMembership[] {
  const raw = p.series;
  if (Array.isArray(raw)) {
    const entries: SeriesMembership[] = [];
    for (const v of raw) {
      if (!v || typeof v !== "object" || Array.isArray(v)) continue;
      const r = v as Properties;
      if (typeof r.name !== "string" || !r.name.trim()) continue;
      const entry: SeriesMembership = { name: r.name.trim() };
      const position = volumeNumber(r.position);
      if (position !== undefined) entry.position = position;
      if (
        !entries.some(
          (e) =>
            e.name.normalize("NFC").toLowerCase() ===
            entry.name.normalize("NFC").toLowerCase(),
        )
      )
        entries.push(entry);
    }
    // An explicit empty list means no series; malformed values don't hide legacy data.
    if (!raw.length || entries.length) return entries;
  }
  const names = strings(p.series)
    .map((s) => s.trim())
    .filter(Boolean);
  return names.map((name) => ({
    name,
    ...(names.length === 1 &&
    volumeNumber(p["position-in-series"]) !== undefined
      ? { position: volumeNumber(p["position-in-series"]) }
      : {}),
  }));
}
export function seriesLabel(entry: SeriesMembership): string {
  return `${entry.name}${entry.position === undefined ? "" : ` · Book ${entry.position}`}`;
}
export function readBook(path: string, p: Properties): Book | undefined {
  if (p.type !== "book") return;
  const rawStatus = text(p.status);
  return {
    path,
    title: text(p.title) || path.split("/").pop()!.replace(/\.md$/, ""),
    author: strings(p.author),
    genre: strings(p.genre),
    lists: strings(p.lists),
    series: seriesMemberships(p)[0]?.name,
    status: STATUSES.find((s) => s.toLowerCase() === rawStatus?.toLowerCase()),
    rawStatus,
    rating:
      typeof p.rating === "number" &&
      Number.isFinite(p.rating) &&
      p.rating >= 0 &&
      p.rating <= 5
        ? p.rating
        : undefined,
    liked: p.liked === true,
    cover: text(p.cover),
    published: text(p.published),
    properties: p,
  };
}
export type UserPatch = {
  status?: Status;
  rating?: number | null;
  liked?: boolean;
};
export function applyUserPatch(p: Properties, patch: UserPatch): void {
  if (patch.status !== undefined && !STATUSES.includes(patch.status))
    throw new Error("Invalid reading status");
  if (
    patch.rating !== undefined &&
    patch.rating !== null &&
    (!Number.isFinite(patch.rating) ||
      patch.rating < 0.5 ||
      patch.rating > 5 ||
      (patch.rating * 2) % 1)
  )
    throw new Error("Invalid rating");
  if (patch.status !== undefined) {
    p.status = patch.status;
    p["status-source"] = "manual";
  }
  if (patch.rating === null) delete p.rating;
  else if (patch.rating !== undefined) p.rating = patch.rating;
  if (patch.liked !== undefined) p.liked = patch.liked;
}
export interface Query {
  reader?: "present" | "absent";
  search: string;
  statuses: string[];
  genres: string[];
  lists: string[];
  sort: string;
  liked: boolean;
}
export function queryBooks(books: Book[], q: Query): Book[] {
  const needle = q.search.trim().toLocaleLowerCase();
  return books
    .filter(
      (b) =>
        (!needle ||
          [
            b.title,
            ...b.author,
            ...b.genre,
            ...seriesMemberships(b.properties).map((s) => s.name),
            ...b.lists,
          ]
            .filter(Boolean)
            .join(" ")
            .toLocaleLowerCase()
            .includes(needle)) &&
        (!q.statuses.length ||
          q.statuses.some((s) =>
            s === "unset" ? !b.status : b.status === s,
          )) &&
        (!q.genres.length || q.genres.some((g) => b.genre.includes(g))) &&
        (!q.lists.length || q.lists.some((l) => b.lists.includes(l))) &&
        (!q.liked || b.liked) &&
        (!q.reader || readerPresence(b.properties) === q.reader),
    )
    .sort((a, b) =>
      q.sort === "rating"
        ? (b.rating ?? -1) - (a.rating ?? -1) || a.title.localeCompare(b.title)
        : q.sort === "author"
          ? a.author.join().localeCompare(b.author.join()) ||
            a.title.localeCompare(b.title)
          : a.title.localeCompare(b.title),
    );
}
export function positionLabel(b: Book): string | undefined {
  const p = b.properties;
  const page = p["remarkable-page"];
  const total = p["remarkable-page-count"];
  const percent = p["remarkable-progress"];
  if (
    typeof page !== "number" ||
    typeof total !== "number" ||
    !Number.isInteger(page) ||
    !Number.isInteger(total) ||
    page < 1 ||
    total < page
  )
    return;
  return `${p["remarkable-position-stale"] === true ? "Last known position" : "Position"}: page ${page} of ${total}${typeof percent === "number" && Number.isFinite(percent) && percent >= 0 && percent <= 100 ? ` (${percent}%)` : ""}`;
}

/** Aggregate catalog score, kept separate from the owner's rating. */
export interface CatalogRating {
  provider: "litres" | "openlibrary";
  id: string;
  scope: "work" | "edition";
  url: string;
  value: number;
  scale: number;
  count?: number;
}
export function catalogRating(value: unknown): CatalogRating | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const r = value as CatalogRating;
  const validIdentity =
    r.provider === "litres"
      ? r.scope === "edition" &&
        /^\d+$/.test(r.id) &&
        /^https:\/\/www\.litres\.ru\/book\/[a-z0-9-]+\/[a-z0-9-]+-\d+\/$/.test(
          r.url,
        ) &&
        r.url.endsWith(`-${r.id}/`)
      : r.provider === "openlibrary" &&
        r.scope === "work" &&
        /^OL\d+W$/.test(r.id) &&
        r.url === `https://openlibrary.org/works/${r.id}`;
  if (
    !validIdentity ||
    typeof r.value !== "number" ||
    !Number.isFinite(r.value) ||
    r.scale !== 5 ||
    r.value < 0 ||
    r.value > r.scale
  )
    return;
  if (r.count !== undefined && (!Number.isSafeInteger(r.count) || r.count <= 0))
    return;
  return r;
}
export function catalogRatingLabel(value: unknown): string | undefined {
  const r = catalogRating(value);
  if (!r) return;
  return `${r.provider === "litres" ? "Litres" : "Open Library"} ${Number(r.value.toFixed(2))} / ${r.scale} ★${r.count === undefined ? "" : ` · ${r.count.toLocaleString("en-US")} ratings`}${r.scope === "work" ? " · Work rating" : ""}`;
}
export function bookCatalogRating(p: Properties): CatalogRating | undefined {
  const r = catalogRating(p["catalog-rating"]);
  return r && p[`${r.provider}-${r.scope}-id`] === r.id ? r : undefined;
}
export type ReaderPresence = "present" | "absent" | "unknown" | "stale";
/** Last saved presence; sync failures keep the previous known value. */
export function readerPresence(p: Properties): ReaderPresence {
  if (p["remarkable-present"] === true) return "present";
  if (p["remarkable-present"] === false) return "absent";
  if (typeof p["remarkable-uuid"] !== "string" || !p["remarkable-uuid"].trim())
    return "absent";
  return "unknown";
}
export const READER_PRESENCE_LABELS: Record<ReaderPresence, string> = {
  present: "On reader",
  absent: "Not on reader",
  unknown: "Reader presence unknown",
  stale: "Reader presence needs refresh",
};

/** Device position is useful in the UI only while reading or paused. */
export function readingPositionLabel(book: Book): string | undefined {
  return book.status === "Reading" || book.status === "Paused"
    ? positionLabel(book)
    : undefined;
}
