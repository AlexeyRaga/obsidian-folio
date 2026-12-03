import { seriesIdentity } from "../series";
import { Book, seriesMemberships, text, volumeNumber } from "../books";
import {
  Candidate,
  flightText,
  namedJSON,
  object,
  litresCandidate,
} from "./catalog";

export interface CatalogSeries {
  id: string;
  name: string;
  url: string;
  authors: string[];
}
export function parseSeriesSearch(html: string): CatalogSeries[] {
  const data = object(namedJSON(flightText(html), "searchData"));
  if (!Array.isArray(data.data))
    throw Error("Series search is unavailable. Please try again.");
  const found = new Map<string, CatalogSeries>();
  for (const raw of data.data) {
    const row = object(raw),
      s = object(row.instance);
    const id = text(s.id),
      name = text(s.name),
      path = text(s.url);
    if (
      row.type !== "series" ||
      !id ||
      !/^\d+$/.test(id) ||
      !name ||
      !path ||
      !new RegExp(`^/series/[a-z0-9-]+-${id}/$`).test(path)
    )
      continue;
    found.set(id, {
      id,
      name,
      url: `https://www.litres.ru${path}`,
      authors: Array.isArray(s.top_persons)
        ? s.top_persons.flatMap((p) => text(object(p).full_name) || [])
        : [],
    });
  }
  return [...found.values()];
}
export function parseSeriesPage(
  html: string,
  id: string,
): { series: CatalogSeries; items: Candidate[]; more: boolean } {
  const source = flightText(html);
  const meta = object(namedJSON(source, "getSeriesMetaInfo", true));
  if (text(meta.id) !== id || !text(meta.name))
    throw Error("Series identity changed or catalog format is unavailable.");
  const facets = object(namedJSON(source, "getSeriesFacets", true));
  if (!Array.isArray(facets.data))
    throw Error("Series books are unavailable. Please try again.");
  const rows = facets.data;
  const items = rows
    .flatMap((raw) => {
      const record = object(raw);
      const memberships = Array.isArray(record.series) ? record.series : [];
      const belongs = memberships.some((s) => text(object(s).id) === id);
      const c = belongs ? litresCandidate(record) : undefined;
      return c ? [c] : [];
    })
    .map((c) => {
      const raw = rows.find((v) => text(object(v).id) === c.id);
      const memberships = Array.isArray(object(raw).series)
        ? (object(raw).series as unknown[])
        : [];
      const entry = memberships.map(object).find((s) => text(s.id) === id);
      return {
        ...c,
        fields: {
          "metadata-series-identities": [
            { name: String(meta.name), provider: "litres", id },
          ],
          series: [
            {
              name: String(meta.name),
              ...(volumeNumber(entry?.art_order) !== undefined
                ? { position: volumeNumber(entry?.art_order) }
                : {}),
            },
          ],
        },
      };
    })
    .sort(
      (a, b) =>
        (seriesMemberships(a.fields)[0]?.position ?? Infinity) -
        (seriesMemberships(b.fields)[0]?.position ?? Infinity),
    );
  return {
    series: {
      id,
      name: String(meta.name),
      url: `https://www.litres.ru/series/${id}/`,
      authors: [],
    },
    items,
    more: object(facets.pagination).next_page != null,
  };
}
/** Exact catalog IDs only; a title never establishes library membership. */
export function libraryMatches(
  candidate: Candidate,
  books: readonly Book[],
): Book[] {
  return books.filter(
    (b) =>
      b.properties[
        `${candidate.provider}-${candidate.scope === "work" ? "work" : "edition"}-id`
      ] === candidate.id ||
      (!!candidate.workId &&
        b.properties[`${candidate.provider}-work-id`] === candidate.workId),
  );
}

export interface SeriesTarget {
  name: string;
  provider: "litres" | "openlibrary";
  id?: string;
}
const normalizeSeries = (value: string) =>
  value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
export function bookInSeries(book: Book, target: SeriesTarget): boolean {
  return seriesMemberships(book.properties).some((entry) => {
    const identity = seriesIdentity(book, entry.name);
    if (target.provider === "litres" && target.id && identity)
      return identity === `litres:${target.id}`;
    return normalizeSeries(entry.name) === normalizeSeries(target.name);
  });
}
export function unlinkedSeriesBooks(
  candidate: Candidate,
  books: readonly Book[],
  target: SeriesTarget,
): Book[] {
  return libraryMatches(candidate, books).filter(
    (book) => !bookInSeries(book, target),
  );
}
/** Already-owned books remain discoverable when they still need this membership. */
export function undiscoveredSeriesBooks(
  candidates: readonly Candidate[],
  books: readonly Book[],
  target?: SeriesTarget,
): Candidate[] {
  return candidates.filter((candidate) => {
    const matches = libraryMatches(candidate, books);
    return (
      !matches.length ||
      (!!target && matches.some((book) => !bookInSeries(book, target)))
    );
  });
}
