import { requestUrl } from "obsidian";
import {
  Candidate,
  Provider,
  object,
  parseOpenSearch,
  parseOpenEdition,
  parseOpenWork,
  parseLitresSearch,
  parseLitresDetail,
} from "./catalog";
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
    return /^\/(search\.json|(?:works\/OL\d+W(?:\/editions)?|books\/OL\d+M)\.json)$/.test(
      u.pathname,
    );
  if (u.hostname === "www.litres.ru")
    return (
      u.pathname === "/search/" ||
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
  private coverCache = new Map<string, { data: ArrayBuffer; ext: string }>();
  constructor(
    private transport: Transport = async (url) =>
      requestUrl({
        url,
        throw: false,
        headers: { Accept: "application/json, text/html;q=0.9, image/*;q=0.8" },
      }),
    private timeoutMs = 20000,
  ) {}
  private async request(url: string): Promise<Response> {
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
    return parseOpenSearch(
      JSON.parse(
        await this.get(`https://openlibrary.org/search.json?${params}`),
      ),
    );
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
  async details(c: Candidate): Promise<Candidate> {
    if (c.provider === "litres")
      return parseLitresDetail(await this.get(c.url), c);
    if (c.scope === "work")
      return parseOpenWork(
        JSON.parse(
          await this.get(`https://openlibrary.org/works/${c.id}.json`),
        ),
        c,
      );
    return parseOpenEdition(
      JSON.parse(await this.get(`https://openlibrary.org/books/${c.id}.json`)),
      c,
    );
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
