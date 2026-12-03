import { catalogRating } from "../books";
import { requestUrl } from "obsidian";
import {
  Candidate,
  genres,
  Provider,
  object,
  parseOpenSearch,
  parseOpenEdition,
  parseOpenWork,
  parseLitresSearch,
  parseLitresDetail,
} from "./catalog";
import { parseSeriesSearch, parseSeriesPage } from "./series-catalog";
export interface Response {
  status: number;
  text: string;
  arrayBuffer: ArrayBuffer;
  headers: Record<string, string>;
}
export type Transport = (url: string) => Promise<Response>;
export function permittedCatalogURL(raw: string): boolean {
  const u = new URL(raw);
  if (u.protocol !== "https:" || u.username || u.password || u.port)
    return false;
  if (u.hostname === "openlibrary.org")
    return /^\/(search\.json|(?:works\/OL\d+W(?:\/(?:editions|ratings))?|books\/OL\d+M|authors\/OL\d+A|tags\/OL\d+T)\.json)$/.test(
      u.pathname,
    );
  if (u.hostname === "www.litres.ru")
    return (
      u.pathname === "/search/" ||
      u.pathname === "/search/series/" ||
      /^\/series\/(?:[a-z0-9-]+-)?\d+\/$/.test(u.pathname) ||
      /^\/book\/[a-z0-9-]+\/[a-z0-9-]+-\d+\/$/.test(u.pathname)
    );
  return false;
}
export function permittedCoverURL(raw: string): boolean {
  const u = new URL(raw);
  return (
    u.protocol === "https:" &&
    !u.username &&
    !u.password &&
    !u.port &&
    ((u.hostname === "covers.openlibrary.org" &&
      /^\/b\/id\/\d+-L\.jpg$/.test(u.pathname)) ||
      (u.hostname === "cdn.litres.ru" &&
        /^\/pub\/c\/cover(?:_\d+)?\/\d+(?:\.jpg)?$/.test(u.pathname)))
  );
}
export function imageExtension(data: ArrayBuffer): "jpg" | "png" | "webp" {
  const b = new Uint8Array(data);
  if (b.length > 4 * 1024 * 1024 || b.length < 16)
    throw new Error("Cover image is missing or too large.");
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return "jpg";
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => b[i] === v))
    return "png";
  if (
    String.fromCharCode(...b.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...b.slice(8, 12)) === "WEBP"
  )
    return "webp";
  throw new Error("The catalog did not return a supported cover image.");
}
export class CatalogClient {
  private genreCache = new Map<string, string>();
  private coverCache = new Map<string, { data: ArrayBuffer; ext: string }>();
  constructor(
    private transport: Transport = async (url) =>
      requestUrl({
        url,
        throw: false,
        headers: { Accept: "application/json, text/html;q=0.9, image/*;q=0.8" },
      }),
    private timeoutMs = 20000,
    private beforeRequest: () => Promise<void> = async () => {},
  ) {}
  private async request(url: string): Promise<Response> {
    await this.beforeRequest();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.transport(url),
        new Promise<Response>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Request timed out")),
            this.timeoutMs,
          );
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  private async get(url: string): Promise<string> {
    if (!permittedCatalogURL(url))
      throw new Error("Unsupported catalog request.");
    let r: Response;
    try {
      r = await this.request(url);
    } catch {
      throw new Error("Catalog connection failed. Please try again.");
    }
    if (r.status !== 200)
      throw new Error(
        r.status === 429
          ? "Catalog rate limit reached. Please try again later."
          : "Catalog request failed. Please try again later.",
      );
    if (r.text.length > 3 * 1024 * 1024)
      throw new Error("Catalog response is too large.");
    return r.text;
  }
  async search(provider: Provider, query: string): Promise<Candidate[]> {
    const q = query.trim();
    if (q.length < 2 || q.length > 240)
      throw new Error("Enter a title, author or ISBN (2–240 characters).");
    if (provider === "litres")
      return parseLitresSearch(
        await this.get(
          `https://www.litres.ru/search/?q=${encodeURIComponent(q)}`,
        ),
      );
    const isbn = q.replace(/[- ]/g, "");
    const params = new URLSearchParams({
      limit: "12",
      fields: "key,title,author_name,first_publish_year,cover_i",
      ...(/^\d{9}[\dX]$|^\d{13}$/.test(isbn) ? { isbn } : { q }),
    });
    const first = parseOpenSearch(
      JSON.parse(
        await this.get(`https://openlibrary.org/search.json?${params}`),
      ),
    );
    const titleKey = (value: string) =>
      value
        .normalize("NFKC")
        .toLowerCase()
        .replace(/^(?:the|an|a)\s+/i, "")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
    const withoutArticle = q.replace(/^(?:the|an|a)\s+/i, "");
    let results = first;
    if (
      withoutArticle !== q &&
      !first.some((c) => titleKey(c.title) === titleKey(q))
    ) {
      const retry = new URLSearchParams(params);
      retry.delete("isbn");
      retry.set("q", withoutArticle);
      const extra = parseOpenSearch(
        JSON.parse(
          await this.get(`https://openlibrary.org/search.json?${retry}`),
        ),
      );
      results = [
        ...new Map([...first, ...extra].map((c) => [c.id, c])).values(),
      ];
    }
    return results.sort(
      (a, b) =>
        Number(titleKey(b.title) === titleKey(q)) -
        Number(titleKey(a.title) === titleKey(q)),
    );
  }
  async searchSeries(name: string) {
    const q = name.trim();
    if (q.length < 2 || q.length > 200)
      throw Error("Enter a series name (2–200 characters).");
    return parseSeriesSearch(
      await this.get(
        `https://www.litres.ru/search/series/?q=${encodeURIComponent(q)}`,
      ),
    );
  }
  async seriesBooks(id: string) {
    if (!/^\d+$/.test(id)) throw Error("Invalid series identity.");
    return parseSeriesPage(
      await this.get(`https://www.litres.ru/series/${id}/`),
      id,
    );
  }
  async openSeries(name: string, page = 1) {
    if (
      !name.trim() ||
      name.length > 200 ||
      !Number.isInteger(page) ||
      page < 1
    )
      throw Error("Invalid series search.");
    const params = new URLSearchParams({
      q: `series:"${name.replace(/["\\]/g, " ")}"`,
      limit: "20",
      page: String(page),
      fields: "key,title,author_name,first_publish_year,cover_i",
    });
    const raw = JSON.parse(
      await this.get(`https://openlibrary.org/search.json?${params}`),
    );
    return {
      items: parseOpenSearch(raw),
      more: typeof raw.numFound === "number" && page * 20 < raw.numFound,
    };
  }
  async editions(
    work: Candidate,
    offset = 0,
  ): Promise<{ items: Candidate[]; next?: number }> {
    if (work.provider !== "openlibrary" || !/^OL\d+W$/.test(work.id))
      throw new Error("Invalid work identity.");
    const root = object(
      JSON.parse(
        await this.get(
          `https://openlibrary.org/works/${work.id}/editions.json?limit=20&offset=${offset}`,
        ),
      ),
    );
    if (!Array.isArray(root.entries))
      throw new Error("Catalog editions response changed.");
    const items: Candidate[] = [];
    for (const entry of root.entries)
      try {
        items.push(parseOpenEdition(entry, work));
      } catch {
        /* malformed or mismatched edition */
      }
    return {
      items,
      next:
        typeof root.size === "number" && offset + 20 < root.size
          ? offset + 20
          : undefined,
    };
  }
  private async workGenres(work: Record<string, unknown>): Promise<string[]> {
    const labels: string[] = [];
    const keys = Array.isArray(work.genres)
      ? work.genres
          .filter(
            (key): key is string =>
              typeof key === "string" && /^\/tags\/OL\d+T$/.test(key),
          )
          .slice(0, 12)
      : [];
    for (const key of [...new Set(keys)]) {
      let name = this.genreCache.get(key);
      if (!name) {
        try {
          const tag = object(
            JSON.parse(await this.get(`https://openlibrary.org${key}.json`)),
          );
          if (
            tag.key !== key ||
            object(tag.type).key !== "/type/tag" ||
            tag.tag_type !== "genre" ||
            typeof tag.name !== "string" ||
            !tag.name.trim() ||
            tag.name.length > 120
          )
            continue;
          name = tag.name.trim();
          if (this.genreCache.size >= 128)
            this.genreCache.delete(this.genreCache.keys().next().value!);
          this.genreCache.set(key, name);
        } catch (error) {
          if (error instanceof Error && error.message.includes("rate limit"))
            break;
          continue;
        } // Optional labels never discard otherwise valid bibliographic metadata.
      }
      labels.push(name);
    }
    return labels.length ? [...new Set(labels)] : genres(work.subjects);
  }
  private async rating(
    workID: string,
  ): Promise<import("../books").CatalogRating | undefined> {
    if (!/^OL\d+W$/.test(workID)) return;
    try {
      const raw = object(
        JSON.parse(
          await this.get(
            `https://openlibrary.org/works/${workID}/ratings.json`,
          ),
        ),
      );
      const summary = object(raw.summary);
      return catalogRating({
        provider: "openlibrary",
        id: workID,
        scope: "work",
        url: `https://openlibrary.org/works/${workID}`,
        value: summary.average,
        scale: 5,
        count: summary.count,
      });
    } catch {
      return;
    } // Optional scores must not discard bibliographic metadata.
  }
  async details(c: Candidate): Promise<Candidate> {
    if (c.provider === "litres")
      return parseLitresDetail(await this.get(c.url), c);
    if (c.scope === "work") {
      const raw = object(
        JSON.parse(
          await this.get(`https://openlibrary.org/works/${c.id}.json`),
        ),
      );
      const parsed = parseOpenWork(raw, c);
      const score = await this.rating(c.id);
      if (score) parsed.fields["catalog-rating"] = score;
      const labels = await this.workGenres(raw);
      if (labels.length) parsed.fields.genre = labels;
      return parsed;
    }
    const raw = object(
      JSON.parse(await this.get(`https://openlibrary.org/books/${c.id}.json`)),
    );
    if (raw.key !== `/books/${c.id}`)
      throw new Error("Edition identity changed.");
    let context = c,
      work: Record<string, unknown> | undefined;
    if (Array.isArray(raw.works) && raw.works.length === 1) {
      const key = object(raw.works[0]).key;
      if (typeof key === "string" && /^\/works\/OL\d+W$/.test(key)) {
        if (c.workId && key !== `/works/${c.workId}`)
          throw new Error("Edition belongs to a different work.");
        work = object(
          JSON.parse(await this.get(`https://openlibrary.org${key}.json`)),
        );
        if (work.key !== key) throw new Error("Work identity changed.");
        const fields = {
          ...c.fields,
          genre: await this.workGenres(work),
          "metadata-genre-url": `https://openlibrary.org${key}`,
          "metadata-genre-id": key.slice("/works/".length),
        };
        if (!raw.description)
          Object.assign(fields, {
            description: work.description,
            "metadata-description-url": `https://openlibrary.org${key}`,
            "metadata-description-id": key.slice("/works/".length),
          });
        context = { ...c, workId: key.slice("/works/".length), fields };
      }
    }
    if (!c.authors.length) {
      let refs = Array.isArray(raw.authors)
        ? raw.authors.map((v) => object(v).key)
        : [];
      if (!refs.length && work)
        refs = Array.isArray(work.authors)
          ? work.authors.map((v) => object(object(v).author).key)
          : [];
      if (refs.length > 12)
        throw new Error(
          "Too many catalog author references. Review this edition.",
        );
      const authors: string[] = [];
      for (const key of [...new Set(refs)]) {
        if (typeof key !== "string" || !/^\/authors\/OL\d+A$/.test(key))
          continue;
        const author = object(
          JSON.parse(await this.get(`https://openlibrary.org${key}.json`)),
        );
        if (author.key !== key) throw new Error("Author identity changed.");
        if (typeof author.name === "string" && author.name.trim())
          authors.push(author.name);
      }
      context = { ...context, authors };
    }
    const parsed = parseOpenEdition(raw, context);
    // Fetch only after validating the edition's explicit work association.
    if (context.workId && work) {
      const score = await this.rating(context.workId);
      if (score) parsed.fields["catalog-rating"] = score;
    }
    return parsed;
  }
  async cover(url: string): Promise<{ data: ArrayBuffer; ext: string }> {
    if (!permittedCoverURL(url))
      throw new Error("Unsupported catalog cover URL.");
    const cached = this.coverCache.get(url);
    if (cached) return { data: cached.data.slice(0), ext: cached.ext };
    let r: Response;
    try {
      r = await this.request(url);
    } catch {
      throw new Error("Cover download failed. Retry or apply without a cover.");
    }
    if (r.status !== 200)
      throw new Error(
        "Cover is unavailable. Select another cover or apply without one.",
      );
    const ext = imageExtension(r.arrayBuffer);
    if (this.coverCache.size >= 4)
      this.coverCache.delete(this.coverCache.keys().next().value!);
    this.coverCache.set(url, { data: r.arrayBuffer.slice(0), ext });
    return { data: r.arrayBuffer, ext };
  }
}
