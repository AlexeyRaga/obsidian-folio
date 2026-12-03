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
      const c = litresCandidate(object(raw));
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

/** Discovery shows only catalog identities absent from the full local library. */
export function undiscoveredSeriesBooks(
  candidates: readonly Candidate[],
  books: readonly Book[],
): Candidate[] {
  return candidates.filter(
    (candidate) => libraryMatches(candidate, books).length === 0,
  );
}
