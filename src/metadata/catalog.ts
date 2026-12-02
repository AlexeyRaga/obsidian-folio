import { Properties, strings, text } from "../books";
export type Provider = "openlibrary" | "litres";
export interface Candidate {
  provider: Provider;
  id: string;
  url: string;
  title: string;
  authors: string[];
  scope: "work" | "edition";
  workId?: string;
  format?: string;
  language?: string;
  published?: string;
  firstYear?: number;
  coverUrls: string[];
  /** Representative work image for search only; never an edition cover to apply. */
  previewCoverURL?: string;
  fields: Properties;
}
export const object = (v: unknown): Properties =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Properties) : {};
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const positive = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined;
const date = (v: unknown): string | undefined =>
  typeof v === "string" && /\d{4}/.test(v) ? v : undefined;
const put = (p: Properties, k: string, v: unknown): void => {
  if (
    v !== undefined &&
    v !== null &&
    v !== "" &&
    (!Array.isArray(v) || v.length)
  )
    p[k] = v;
};
export const isAudio = (format?: string): boolean =>
  !!format &&
  /audio|compact disc|\bcd\b|cassette|mp3|sound recording/i.test(format);
export const genres = (subjects: unknown): string[] =>
  strings(subjects).filter((s) =>
    /^(science fiction|fantasy|fiction|historical fiction|mystery|thriller|romance|horror|poetry|drama|biography|autobiography|essays|short stories|nonfiction|history|philosophy)$/i.test(
      s.trim(),
    ),
  );
export function parseOpenSearch(value: unknown): Candidate[] {
  const root = object(value);
  if (!Array.isArray(root.docs))
    throw new Error("Catalog response changed. Please try again later.");
  return root.docs.flatMap((raw) => {
    const d = object(raw),
      key = text(d.key);
    const id = key?.replace(/^\/works\//, "");
    if (!id || !/^OL\d+W$/.test(id) || !text(d.title)) return [];
    return [
      {
        provider: "openlibrary" as const,
        id,
        url: `https://openlibrary.org/works/${id}`,
        title: String(d.title),
        authors: strings(d.author_name),
        scope: "work" as const,
        previewCoverURL: positive(d.cover_i)
          ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg?default=false`
          : undefined,
        workId: id,
        firstYear: positive(d.first_publish_year),
        coverUrls: [],
        fields: {},
      },
    ];
  });
}
export function parseOpenEdition(value: unknown, work: Candidate): Candidate {
  const d = object(value);
  const id = text(d.key)?.replace(/^\/books\//, "");
  if (!id || !/^OL\d+M$/.test(id) || !text(d.title))
    throw new Error("Edition data is incomplete.");
  const workKeys = array(d.works).map((v) => text(object(v).key));
  if (work.workId && !workKeys.includes(`/works/${work.workId}`))
    throw new Error("Edition belongs to a different work.");
  const language =
    array(d.languages)
      .map((v) => text(object(v).key)?.replace("/languages/", ""))
      .filter(Boolean)
      .join(", ") || undefined;
  const covers = array(d.covers).filter(
    (v): v is number => positive(v) !== undefined,
  );
  const fields: Properties = { title: String(d.title) };
  put(fields, "author", work.authors);
  put(fields, "published", date(d.publish_date));
  put(fields, "publisher", strings(d.publishers).join("; "));
  put(fields, "isbn", strings(d.isbn_13)[0] ?? strings(d.isbn_10)[0]);
  put(fields, "language", language);
  put(fields, "catalog-pages", positive(d.number_of_pages));
  put(fields, "original-published-year", work.firstYear);
  put(
    fields,
    "series",
    strings(d.series).length === 1 ? strings(d.series)[0] : undefined,
  );
  return {
    provider: "openlibrary",
    id,
    url: `https://openlibrary.org/books/${id}`,
    title: String(d.title),
    authors: work.authors,
    scope: "edition",
    workId: work.workId,
    format: text(d.physical_format),
    language,
    published: date(d.publish_date),
    firstYear: work.firstYear,
    coverUrls: covers.map(
      (c) => `https://covers.openlibrary.org/b/id/${c}-L.jpg?default=false`,
    ),
    fields,
  };
}
export function parseOpenWork(value: unknown, work: Candidate): Candidate {
  const d = object(value);
  if (d.key !== `/works/${work.id}`) throw new Error("Work identity changed.");
  const fields: Properties = { title: work.title };
  put(fields, "author", work.authors);
  put(fields, "original-published-year", work.firstYear);
  put(fields, "genre", genres(d.subjects));
  // A work has no single language, publisher, page count or edition cover.
  return { ...work, fields, coverUrls: [] };
}
/** Decode only JSON string arguments. Never evaluate scripts from provider HTML. */
export function flightText(html: string): string {
  const chunks: string[] = [];
  for (const m of html.matchAll(/self\.__next_f\.push\((\[.*?\])\)/g))
    try {
      const a: unknown = JSON.parse(m[1]);
      if (Array.isArray(a) && a[0] === 1 && typeof a[1] === "string")
        chunks.push(a[1]);
    } catch {
      /* unrelated script */
    }
  return chunks.join("");
}
export function namedJSON(source: string, name: string): unknown {
  const marker = `"${name}":`;
  const p = source.indexOf(marker);
  if (p < 0) return;
  const start = p + marker.length;
  let quoted = false,
    escape = false,
    depth = 0;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, i + 1));
        } catch {
          return;
        }
      }
    }
  }
}
function litresCandidate(d: Properties): Candidate | undefined {
  const id = text(d.id),
    path = text(d.url),
    title = text(d.title);
  if (
    !id ||
    !/^\d+$/.test(id) ||
    !path?.startsWith("/book/") ||
    !title ||
    d.art_type !== 0
  )
    return;
  const authors = array(d.persons)
    .map(object)
    .filter((p) => p.role === "author")
    .map((p) => text(p.full_name))
    .filter((s): s is string => !!s);
  const cover = text(d.cover_url);
  const coverUrls =
    cover && /^\/pub\/c\/cover[^?]*$/.test(cover)
      ? [`https://cdn.litres.ru${cover}`]
      : [];
  return {
    provider: "litres",
    id,
    url: `https://www.litres.ru${path}`,
    title,
    authors,
    scope: "edition",
    format: "EBook",
    language: text(d.language_code),
    coverUrls,
    fields: {},
  };
}
export function parseLitresSearch(html: string): Candidate[] {
  const data = object(namedJSON(flightText(html), "searchData"));
  if (!Array.isArray(data.data))
    throw new Error(
      "Litres search is unavailable or its public page has changed.",
    );
  const found = new Map<string, Candidate>();
  for (const raw of data.data) {
    const row = object(raw);
    if (row.type !== "text_book") continue;
    const c = litresCandidate(object(row.instance));
    if (c) found.set(c.id, c);
  }
  return [...found.values()];
}
export function parseLitresDetail(html: string, c: Candidate): Candidate {
  const art = object(namedJSON(flightText(html), "initialArt"));
  if (text(art.id) !== c.id)
    throw new Error("Litres edition identity changed.");
  const fresh = litresCandidate(art);
  if (!fresh) throw new Error("Only text book editions are supported.");
  let book: Properties = {};
  for (const m of html.matchAll(
    /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
  ))
    try {
      const v = object(JSON.parse(m[1]));
      if (v["@type"] === "Book" && v.url === c.url) book = v;
    } catch {
      /* ignore non-book structured data */
    }
  const fields: Properties = { title: fresh.title };
  put(fields, "author", fresh.authors);
  put(fields, "language", fresh.language);
  put(fields, "published", date(book.datePublished));
  put(fields, "isbn", text(book.isbn));
  put(fields, "publisher", text(object(book.publisher).name));
  put(fields, "catalog-pages", positive(book.numberOfPages));
  put(
    fields,
    "genre",
    array(art.genres)
      .map((v) => text(object(v).name))
      .filter(Boolean),
  );
  const series = array(art.series).map(object);
  if (series.length === 1) {
    put(fields, "series", text(series[0].name));
    put(fields, "position-in-series", positive(series[0].art_order));
  }
  // The source pads many written dates to Jan 1. Keep the raw value and only claim year precision.
  const written = date(art.date_written_at);
  if (written) {
    const year = written.match(/^(\d{4})(?:-|$)/)?.[1];
    put(fields, "written-year", year ? positive(Number(year)) : undefined);
    put(fields, "metadata-written-date", written);
  }
  return { ...fresh, published: date(book.datePublished), fields };
}
export const METADATA_FIELDS = [
  "title",
  "author",
  "genre",
  "published",
  "original-published-year",
  "written-year",
  "series",
  "position-in-series",
  "publisher",
  "isbn",
  "language",
  "catalog-pages",
] as const;
export interface Change {
  key: string;
  before: unknown;
  after: unknown;
  selected: boolean;
}
export const empty = (v: unknown): boolean =>
  v === undefined ||
  v === null ||
  v === "" ||
  (Array.isArray(v) && v.length === 0);
export const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);
export function previewMetadata(
  current: Properties,
  candidate: Candidate,
): Change[] {
  return METADATA_FIELDS.filter(
    (k) =>
      !empty(candidate.fields[k]) && !same(current[k], candidate.fields[k]),
  ).map((key) => ({
    key,
    before: current[key],
    after: candidate.fields[key],
    selected: empty(current[key]),
  }));
}
export function applyMetadata(
  current: Properties,
  changes: Change[],
  candidate: Candidate,
  expectedProvenance: unknown,
): void {
  if (
    isAudio(candidate.format) ||
    /audiobook|audio[ -]?cd|audio cassette|\[sound recording\]/i.test(
      candidate.title,
    )
  )
    throw new Error("Audio editions cannot be applied.");
  const selected = changes.filter((c) => c.selected);
  for (const c of selected) {
    if (
      ![...METADATA_FIELDS, "cover"].includes(
        c.key as (typeof METADATA_FIELDS)[number],
      )
    )
      throw new Error("Unsupported metadata field");
    if (!same(current[c.key], c.before))
      throw new Error("This note changed after preview. Review it again.");
  }
  if (!same(current["metadata-field-sources"], expectedProvenance))
    throw new Error("Metadata changed after preview. Review it again.");
  const provenance = { ...object(current["metadata-field-sources"]) };
  for (const c of selected) {
    current[c.key] = c.after;
    provenance[c.key] = {
      provider: candidate.provider,
      id: candidate.id,
      scope: candidate.scope,
      url: candidate.url,
      ...(c.key === "written-year" && candidate.fields["metadata-written-date"]
        ? {
            sourceDate: candidate.fields["metadata-written-date"],
            precision: "year",
          }
        : {}),
    };
  }
  if (selected.length) {
    current["metadata-field-sources"] = provenance;
  }
  if (selected.some((c) => c.key === "cover")) {
    current["cover-source"] = candidate.provider;
    current["cover-edition"] = candidate.id;
    if (candidate.coverUrls[0]) current["cover-url"] = candidate.coverUrls[0];
  }
  if (selected.some((c) => c.key !== "cover")) {
    current["metadata-provider"] = candidate.provider;
    current["metadata-url"] = candidate.url;
    current["metadata-scope"] =
      candidate.scope === "work" ? "original work" : "edition";
    current["metadata-updated"] = new Date().toISOString();
    if (candidate.workId)
      current[`${candidate.provider}-work-id`] = candidate.workId;
    if (candidate.scope === "edition")
      current[`${candidate.provider}-edition-id`] = candidate.id;
  }
}
