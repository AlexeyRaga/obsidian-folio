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
export function readBook(path: string, p: Properties): Book | undefined {
  if (p.type !== "book") return;
  const rawStatus = text(p.status);
  return {
    path,
    title: text(p.title) || path.split("/").pop()!.replace(/\.md$/, ""),
    author: strings(p.author),
    genre: strings(p.genre),
    lists: strings(p.lists),
    series: text(p.series),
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
          [b.title, ...b.author, ...b.genre, b.series, ...b.lists]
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
        (!q.liked || b.liked),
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
