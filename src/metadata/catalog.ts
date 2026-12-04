import {
  Properties,
  catalogRating,
  strings,
  text,
  volumeNumber,
  seriesMemberships,
} from "../books";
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
/** Catalog prose only; never execute markup or load embedded resources. */
export function plainDescription(value: unknown): string | undefined {
  const raw = typeof value === "string" ? value : text(object(value).value);
  if (!raw || /^\$(?:[0-9a-f]+(?::.*)?|undefined)$/i.test(raw)) return;
  return (
    raw
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?\s*>|<\/(?:p|div|li)>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(
        /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
        (entity, key: string) => {
          const named: Record<string, string> = {
            amp: "&",
            lt: "<",
            gt: ">",
            quot: '"',
            apos: "'",
            nbsp: " ",
          };
          if (key[0] !== "#") return named[key.toLowerCase()] || entity;
          const point =
            key[1].toLowerCase() === "x"
              ? parseInt(key.slice(2), 16)
              : parseInt(key.slice(1), 10);
          return point > 0 &&
            point <= 0x10ffff &&
            !(point >= 0xd800 && point <= 0xdfff)
            ? String.fromCodePoint(point)
            : "";
        },
      )
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n+/g, "\n\n")
      .trim()
      .slice(0, 12000) || undefined
  );
}
export const isAudio = (format?: string): boolean =>
  !!format &&
  /audio|compact disc|\bcd\b|cassette|mp3|sound recording/i.test(format);
export const genres = (subjects: unknown): string[] => {
  const aliases: Record<string, string> = {
    "fantasy fiction": "Fantasy",
    "juvenile fantasy fiction": "Fantasy",
    "english fantasy fiction": "Fantasy",
    "fiction, fantasy, general": "Fantasy",
    "science-fiction": "Science fiction",
    "sci-fi": "Science fiction",
    scifi: "Science fiction",
    "science fiction literature": "Science fiction",
    "mystery fiction": "Mystery",
    "mystery & detective": "Mystery",
    "fiction, mystery & detective, general": "Mystery",
  };
  return [
    ...new Set(
      strings(subjects)
        .map((s) => aliases[s.trim().toLowerCase()] ?? s)
        .filter((s) =>
          /^(science fiction|fantasy|fiction|historical fiction|mystery|thriller|romance|horror|poetry|drama|biography|autobiography|essays|short stories|nonfiction|history|philosophy)$/i.test(
            s.trim(),
          ),
        ),
    ),
  ];
};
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
  put(
    fields,
    "description",
    plainDescription(d.description) ||
      plainDescription(work.fields.description),
  );
  if (
    !plainDescription(d.description) &&
    fields.description &&
    work.fields["metadata-description-url"]
  ) {
    fields["metadata-description-url"] =
      work.fields["metadata-description-url"];
    fields["metadata-description-id"] = work.fields["metadata-description-id"];
  }
  put(fields, "catalog-rating", catalogRating(work.fields["catalog-rating"]));
  put(fields, "publisher", strings(d.publishers).join("; "));
  put(fields, "isbn", strings(d.isbn_13)[0] ?? strings(d.isbn_10)[0]);
  put(fields, "language", language);
  put(fields, "catalog-pages", positive(d.number_of_pages));
  const editionGenres = genres(d.subjects);
  put(
    fields,
    "genre",
    editionGenres.length ? editionGenres : strings(work.fields.genre),
  );
  if (!editionGenres.length && strings(work.fields.genre).length) {
    put(fields, "metadata-genre-url", work.fields["metadata-genre-url"]);
    put(fields, "metadata-genre-id", work.fields["metadata-genre-id"]);
  }
  put(fields, "original-published-year", work.firstYear);
  put(
    fields,
    "series",
    strings(d.series)
      .filter((s) => s.trim())
      .map((name) => ({ name: name.trim() })),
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
  put(fields, "description", plainDescription(d.description));
  // A work has no single language, publisher, page count or edition cover.
  return { ...work, fields, coverUrls: [] };
}
/** Decode only JSON string arguments. Never evaluate scripts from provider HTML. */
export function flightText(html: string): string {
  const chunks: string[] = [];
  const marker = /self\.__next_f\.push\(\s*/g;
  let match: RegExpExecArray | null;
  while ((match = marker.exec(html))) {
    const start = marker.lastIndex;
    if (html[start] !== "[") continue;
    let depth = 0,
      quoted = false,
      escaped = false;
    for (let i = start; i < html.length; i++) {
      const c = html[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') quoted = false;
        continue;
      }
      if (c === '"') quoted = true;
      else if (c === "[" || c === "{") depth++;
      else if (c === "]" || c === "}") {
        depth--;
        if (depth === 0) {
          try {
            const a: unknown = JSON.parse(html.slice(start, i + 1));
            if (Array.isArray(a) && a[0] === 1 && typeof a[1] === "string")
              chunks.push(a[1]);
          } catch {
            /* malformed JSON data is never executed */
          }
          marker.lastIndex = i + 1;
          break;
        }
      }
      if (i === html.length - 1) marker.lastIndex = html.length;
    }
    if (marker.lastIndex === start) break;
  }
  return chunks.join("");
}
/** Flight text records are UTF-8 byte-counted and need not end with a newline. */
function flightRecords(source: string): Map<string, unknown> {
  const bytes = new TextEncoder().encode(source),
    decoder = new TextDecoder("utf-8", { fatal: true });
  const records = new Map<string, unknown>();
  let cursor = 0;
  while (cursor < bytes.length) {
    while (bytes[cursor] === 10 || bytes[cursor] === 13) cursor++;
    if (cursor >= bytes.length) break;
    // Anonymous resource hints/timestamps are control records, not referenceable models.
    if (
      bytes[cursor] === 58 &&
      (bytes[cursor + 1] === 72 || bytes[cursor + 1] === 78)
    ) {
      const newline = bytes.indexOf(10, cursor);
      cursor = newline < 0 ? bytes.length : newline + 1;
      continue;
    }
    let colon = cursor;
    while (
      colon < bytes.length &&
      colon - cursor < 16 &&
      ((bytes[colon] >= 48 && bytes[colon] <= 57) ||
        (bytes[colon] >= 97 && bytes[colon] <= 102))
    )
      colon++;
    if (colon === cursor || bytes[colon] !== 58) break;
    const id = decoder.decode(bytes.subarray(cursor, colon));
    const start = colon + 1;
    if (bytes[start] === 84) {
      let comma = start + 1;
      while (
        comma < bytes.length &&
        comma - start < 16 &&
        ((bytes[comma] >= 48 && bytes[comma] <= 57) ||
          (bytes[comma] >= 97 && bytes[comma] <= 102))
      )
        comma++;
      if (bytes[comma] !== 44 || comma === start + 1) break;
      const length = parseInt(
          decoder.decode(bytes.subarray(start + 1, comma)),
          16,
        ),
        end = comma + 1 + length;
      if (!Number.isSafeInteger(length) || end > bytes.length) break;
      try {
        records.set(id, decoder.decode(bytes.subarray(comma + 1, end)));
      } catch {
        break;
      }
      cursor = end;
    } else {
      const newline = bytes.indexOf(10, start),
        end = newline < 0 ? bytes.length : newline;
      try {
        records.set(id, JSON.parse(decoder.decode(bytes.subarray(start, end))));
      } catch {
        /* import/debug records are not JSON models */
      }
      cursor = end + 1;
    }
  }
  return records;
}
export function namedJSON(
  source: string,
  name: string,
  endpoint = false,
): unknown {
  const records = flightRecords(source);
  let roots = [...records.values()];
  if (!records.size) {
    try {
      roots = [JSON.parse(source)];
    } catch {
      return;
    }
  }
  const resolve = (value: unknown, depth = 0): unknown => {
    if (depth > 8) return;
    if (typeof value !== "string" || !value.startsWith("$")) return value;
    const match = value.match(/^\$([0-9a-f]+)((?::[^:]+)*)$/i);
    if (!match || !records.has(match[1])) return;
    let result = records.get(match[1]);
    for (const key of match[2].split(":").slice(1)) {
      result = resolve(result, depth + 1);
      if (
        key === "props" &&
        Array.isArray(result) &&
        result[0] === "$" &&
        result.length === 4
      ) {
        result = result[3];
        continue;
      }
      if (
        !result ||
        typeof result !== "object" ||
        !Object.prototype.hasOwnProperty.call(result, key) ||
        ["__proto__", "constructor", "prototype"].includes(key)
      )
        return;
      result = (result as Record<string, unknown>)[key];
    }
    return typeof result === "string" && result.startsWith("$")
      ? resolve(result, depth + 1)
      : result;
  };
  // Search parsed models only: a synopsis/text record can contain JSON-like text,
  // but must never impersonate initialArt/searchData or executable provider code.
  const pending = roots.map((value) => ({ value, depth: 0 })).reverse();
  let budget = 50000;
  while (pending.length && budget-- > 0) {
    const { value, depth } = pending.pop()!;
    if (!value || typeof value !== "object" || depth > 64) continue;
    if (endpoint && (value as Properties).endpointName === name)
      return resolve((value as Properties).value);
    if (!endpoint && Object.prototype.hasOwnProperty.call(value, name))
      return resolve((value as Record<string, unknown>)[name]);
    for (const nested of Object.values(value).reverse())
      if (nested && typeof nested === "object")
        pending.push({ value: nested, depth: depth + 1 });
  }
}
export function litresCandidate(d: Properties): Candidate | undefined {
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
  if (!text(art.id))
    throw new Error(
      "Litres edition data is unavailable or its page format changed.",
    );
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
  put(
    fields,
    "description",
    plainDescription(book.description) || plainDescription(art.html_annotation),
  );
  const aggregate = object(book.aggregateRating);
  const numeric = (v: unknown): number | undefined =>
    typeof v === "number"
      ? v
      : typeof v === "string" && /^\d+(?:\.\d+)?$/.test(v)
        ? Number(v)
        : undefined;
  const score = catalogRating({
    provider: "litres",
    id: fresh.id,
    scope: "edition",
    url: fresh.url,
    value: numeric(aggregate.ratingValue),
    scale: numeric(aggregate.bestRating) ?? 5,
    // Litres' Book JSON-LD calls its rating count reviewCount.
    count: numeric(aggregate.ratingCount ?? aggregate.reviewCount),
  });
  put(fields, "catalog-rating", score);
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
  const memberships = series
    .filter((s) => typeof s.name === "string" && s.name.trim())
    .map((s) => ({
      name: String(s.name).trim(),
      ...(volumeNumber(s.art_order) !== undefined
        ? { position: volumeNumber(s.art_order) }
        : {}),
      provider: "litres",
      ...(text(s.id) ? { id: text(s.id) } : {}),
    }));
  put(
    fields,
    "series",
    memberships.map(({ name, position }) => ({
      name,
      ...(position !== undefined ? { position } : {}),
    })),
  );
  put(
    fields,
    "metadata-series-identities",
    memberships.map(({ name, provider, id }) => ({
      name,
      provider,
      ...(id ? { id } : {}),
    })),
  );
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
  "description",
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
  "catalog-rating",
] as const;
export interface Change {
  key: string;
  before: unknown;
  after: unknown;
  selected: boolean;
  legacyPositionBefore?: unknown;
}
export function isSeriesFormatChange(change: Change): boolean {
  return (
    change.key === "series" &&
    Array.isArray(change.after) &&
    !Array.isArray(change.before) &&
    JSON.stringify(
      seriesMemberships({
        series: change.before,
        "position-in-series": change.legacyPositionBefore,
      }),
    ) === JSON.stringify(seriesMemberships({ series: change.after }))
  );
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
      !(k === "position-in-series" && Array.isArray(candidate.fields.series)) &&
      !empty(candidate.fields[k]) &&
      !same(current[k], candidate.fields[k]),
  ).map((key) => ({
    key,
    before: current[key],
    after: candidate.fields[key],
    ...(key === "series" && Array.isArray(candidate.fields.series)
      ? { legacyPositionBefore: current["position-in-series"] }
      : {}),
    selected:
      (empty(current[key]) ||
        (key === "catalog-rating" && !!catalogRating(current[key]))) &&
      object(object(current["metadata-field-sources"])[key]).provider !==
        "manual" &&
      !(key === "series" && !empty(current["position-in-series"])),
  }));
}
/** Keep each provider's active work and edition binding consistent. */
export function bindCatalogIdentity(
  current: Properties,
  candidate: Candidate,
): void {
  const workKey = `${candidate.provider}-work-id`;
  const editionKey = `${candidate.provider}-edition-id`;
  if (candidate.scope === "work") {
    if (current[workKey] !== candidate.id) delete current[editionKey];
    current[workKey] = candidate.id;
  } else {
    if (candidate.workId) current[workKey] = candidate.workId;
    else if (current[editionKey] !== candidate.id) delete current[workKey];
    current[editionKey] = candidate.id;
  }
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
    if (c.key === "catalog-rating") {
      const score = catalogRating(c.after);
      if (
        !score ||
        score.provider !== candidate.provider ||
        score.id !==
          (score.scope === "work"
            ? (candidate.workId ?? candidate.id)
            : candidate.id)
      )
        throw new Error("Catalog rating identity changed. Review it again.");
    }
    if (
      ![...METADATA_FIELDS, "cover"].includes(
        c.key as (typeof METADATA_FIELDS)[number],
      )
    )
      throw new Error("Unsupported metadata field");
    if (
      c.key === "series" &&
      Array.isArray(c.after) &&
      !same(current["position-in-series"], c.legacyPositionBefore)
    )
      throw new Error(
        "Series position changed after preview. Review it again.",
      );
    if (!same(current[c.key], c.before))
      throw new Error("This note changed after preview. Review it again.");
  }
  if (!same(current["metadata-field-sources"], expectedProvenance))
    throw new Error("Metadata changed after preview. Review it again.");
  const provenance = { ...object(current["metadata-field-sources"]) };
  for (const c of selected) {
    current[c.key] = c.after;
    if (c.key === "series" && Array.isArray(c.after))
      delete current["position-in-series"];
    const ratingSource =
      c.key === "catalog-rating" ? catalogRating(c.after) : undefined;
    const workField =
      c.key === "description" || c.key === "genre" ? c.key : undefined;
    const workDescription =
      !!workField &&
      candidate.provider === "openlibrary" &&
      /^OL\d+W$/.test(
        String(candidate.fields[`metadata-${workField}-id`] || ""),
      );
    provenance[c.key] = {
      provider: candidate.provider,
      id: ratingSource
        ? ratingSource.id
        : workDescription
          ? candidate.fields[`metadata-${workField}-id`]
          : candidate.id,
      scope: ratingSource
        ? ratingSource.scope
        : workDescription
          ? "work"
          : candidate.scope,
      url: ratingSource
        ? ratingSource.url
        : workDescription
          ? candidate.fields[`metadata-${workField}-url`]
          : candidate.url,
      ...(c.key === "series" &&
      Array.isArray(candidate.fields["metadata-series-identities"])
        ? { identities: candidate.fields["metadata-series-identities"] }
        : {}),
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
    const oldRating = catalogRating(current["catalog-rating"]);
    if (
      oldRating &&
      (oldRating.provider !== candidate.provider ||
        oldRating.id !==
          (oldRating.scope === "work"
            ? (candidate.workId ?? candidate.id)
            : candidate.id))
    ) {
      delete current["catalog-rating"];
      delete provenance["catalog-rating"];
    }
    current["metadata-provider"] = candidate.provider;
    current["metadata-url"] = candidate.url;
    current["metadata-scope"] =
      candidate.scope === "work" ? "original work" : "edition";
    current["metadata-updated"] = new Date().toISOString();
    bindCatalogIdentity(current, candidate);
  }
}
