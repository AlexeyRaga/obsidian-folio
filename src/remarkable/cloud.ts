/** Narrow read-only Cloud protocol. No generic URL/hash/file download API is exported. */
export interface CloudRequest {
  url: string;
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
  binary?: boolean;
}
export interface CloudResponse {
  status: number;
  text: string;
  bytes?: Uint8Array;
}
export type CloudTransport = (request: CloudRequest) => Promise<CloudResponse>;
export interface Entry {
  id: string;
  hash: string;
  size: number;
  subfiles: number;
}
export interface SourceItem {
  id: string;
  hash: string;
  metadata: Record<string, unknown>;
  content: Record<string, unknown>;
}
export interface Catalog {
  items: SourceItem[];
  failed: string[];
  complete: boolean;
}
const AUTH = "https://webapp-prod.cloud.remarkable.engineering";
const CLOUD = "https://eu.tectonic.remarkable.com";
const HASH = /^[a-f0-9]{64}$/;
export const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const LIMIT = 8 * 1024 * 1024;
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid reMarkable metadata.");
  return value as Record<string, unknown>;
}
export function parseEntries(raw: string): Entry[] {
  const lines = raw.trimEnd().split("\n");
  const version = lines.shift();
  let count: number | undefined;
  if (version === "4") {
    const info = lines.shift()?.split(":");
    if (!info || info.length !== 4 || info[0] !== "0" || !/^\d+$/.test(info[2]))
      throw new Error("Invalid reMarkable index.");
    count = Number(info[2]);
  } else if (version !== "3")
    throw new Error("Unsupported reMarkable index version.");
  if (lines.length > 20000 || (count !== undefined && count !== lines.length))
    throw new Error("Invalid reMarkable index size.");
  const seen = new Set<string>();
  return lines.map((line) => {
    const [hash, type, id, subfiles, size, extra] = line.split(":");
    if (
      extra !== undefined ||
      !HASH.test(hash) ||
      !["0", "80000000"].includes(type) ||
      !id ||
      seen.has(id) ||
      !/^\d+$/.test(subfiles) ||
      !/^\d+$/.test(size) ||
      !Number.isSafeInteger(Number(size))
    )
      throw new Error("Invalid reMarkable index entry.");
    seen.add(id);
    return { id, hash, subfiles: Number(subfiles), size: Number(size) };
  });
}
function token(value: string): string {
  const clean = value.trim();
  if (!clean || clean.length > 16384 || /\s/.test(clean))
    throw new Error("Invalid reMarkable token.");
  return clean;
}
export class CloudAuthError extends Error {
  constructor() {
    super(
      "reMarkable authentication expired or was rejected. Reconnect using a new registration code.",
    );
  }
}
export class CloudCancelledError extends Error {
  constructor() {
    super("reMarkable request cancelled.");
  }
}
export class ReadOnlyCloud {
  private session?: string;
  constructor(
    private transport: CloudTransport,
    private deviceToken: string,
    private signal?: AbortSignal,
  ) {
    token(deviceToken);
  }
  private async response(
    request: CloudRequest,
    limit = LIMIT,
  ): Promise<CloudResponse> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancel: (() => void) | undefined;
    if (this.signal?.aborted) throw new CloudCancelledError();
    try {
      const response = await Promise.race([
        this.transport(request),
        new Promise<never>((_, reject) => {
          cancel = () => reject(new CloudCancelledError());
          this.signal?.addEventListener("abort", cancel, { once: true });
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error()), 20000);
        }),
      ]);
      if (response.status === 401 || response.status === 403) {
        this.session = undefined;
        throw new CloudAuthError();
      }
      if (response.status < 200 || response.status >= 300) throw new Error();
      if (
        (response.bytes?.byteLength ??
          new TextEncoder().encode(response.text).length) > limit
      )
        throw new Error();
      return response;
    } catch (error) {
      // Never propagate provider bodies, headers, URLs or transport exceptions.
      if (
        error instanceof CloudAuthError ||
        error instanceof CloudCancelledError
      )
        throw error;
      throw new Error(
        "reMarkable request failed or exceeded its limits. Retry the refresh.",
      );
    } finally {
      if (timer) clearTimeout(timer);
      if (cancel) this.signal?.removeEventListener("abort", cancel);
    }
  }
  private async request(request: CloudRequest): Promise<string> {
    return (await this.response(request)).text;
  }
  static async register(
    transport: CloudTransport,
    code: string,
    deviceID: string,
  ): Promise<string> {
    if (!/^[a-zA-Z0-9]{8}$/.test(code) || !UUID.test(deviceID))
      throw new Error(
        "Enter the eight-character reMarkable registration code.",
      );
    const client = new ReadOnlyCloud(transport, "registration");
    return token(
      await client.request({
        url: `${AUTH}/token/json/2/device/new`,
        method: "POST",
        headers: {
          Authorization: "Bearer",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code, deviceDesc: "browser-chrome", deviceID }),
      }),
    );
  }
  private async getResponse(
    path: string,
    filename?: string,
    binary = false,
    limit = LIMIT,
  ): Promise<CloudResponse> {
    if (!this.session)
      this.session = token(
        await this.request({
          url: `${AUTH}/token/json/2/user/new`,
          method: "POST",
          headers: { Authorization: `Bearer ${this.deviceToken}` },
        }),
      );
    return this.response(
      {
        url: CLOUD + path,
        binary,
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.session}`,
          ...(filename ? { "rm-filename": filename } : {}),
        },
      },
      limit,
    );
  }
  private async get(path: string, filename?: string): Promise<string> {
    return (await this.getResponse(path, filename)).text;
  }
  async annotations(
    item: SourceItem,
    pageIDs: string[],
    previous?: string,
  ): Promise<AnnotationSnapshot> {
    if (
      !UUID.test(item.id) ||
      pageIDs.length > 100000 ||
      pageIDs.some((p) => !UUID.test(p))
    )
      throw new Error("Invalid annotation identity.");
    const entries = await this.index(item.id, item.hash);
    const pages = new Set(pageIDs);
    const files = entries
      .flatMap((entry) => {
        const file = annotationReference(entry, item.id);
        return file && pages.has(file.pageID) ? [file] : [];
      })
      .sort((a, b) => a.id.localeCompare(b.id));
    if (
      new Set(files.map((file) => file.pageID)).size > 2000 ||
      files.length > 6000 ||
      files.some((f) => f.size > 16 * 1024 * 1024) ||
      files.reduce((sum, f) => sum + f.size, 0) > 64 * 1024 * 1024
    )
      throw new Error("reMarkable annotations exceed the document limits.");
    // Include order and parser version: reorder/delete/visibility changes invalidate the snapshot.
    const signature = await digest(
      JSON.stringify([
        "folio-annotations-v2",
        pageIDs,
        files.map((f) => [f.id, f.hash]),
      ]),
    );
    if (signature === previous)
      return { signature, unchanged: true, files: [] };
    const loaded: AnnotationFile[] = [];
    let total = 0;
    for (const file of files) {
      const response = await this.getResponse(
        `/sync/v3/files/${file.hash}`,
        file.id,
        true,
        16 * 1024 * 1024,
      );
      const bytes = response.bytes ?? new TextEncoder().encode(response.text);
      total += bytes.byteLength;
      if (total > 64 * 1024 * 1024)
        throw new Error("reMarkable annotations exceed the document limits.");
      if ((await digest(bytes)) !== file.hash)
        throw new Error("reMarkable annotation integrity check failed.");
      loaded.push({ ...file, bytes });
    }
    return { signature, unchanged: false, files: loaded };
  }
  private async index(id: string, hash: string): Promise<Entry[]> {
    if ((id !== "root" && !UUID.test(id)) || !HASH.test(hash))
      throw new Error("Invalid reMarkable index reference.");
    return parseEntries(
      await this.get(`/sync/v3/files/${hash}`, `${id}.docSchema`),
    );
  }
  private async metadata(
    entry: Entry,
    id: string,
    extension: "metadata" | "content",
  ): Promise<Record<string, unknown>> {
    if (
      !UUID.test(id) ||
      entry.id !== `${id}.${extension}` ||
      !HASH.test(entry.hash) ||
      entry.size > LIMIT
    )
      throw new Error("Forbidden reMarkable file request.");
    return object(
      JSON.parse(await this.get(`/sync/v3/files/${entry.hash}`, entry.id)),
    );
  }
  /** Folder discovery never reads document content or annotations. */
  async folders(
    onProgress: (done: number, total: number) => void = () => {},
  ): Promise<Catalog> {
    const root = object(JSON.parse(await this.get("/sync/v4/root")));
    if (
      typeof root.hash !== "string" ||
      !HASH.test(root.hash) ||
      ![3, 4].includes(Number(root.schemaVersion))
    )
      throw new Error("Unsupported reMarkable root metadata.");
    const refs = await this.index("root", root.hash);
    const result: Catalog = { items: [], failed: [], complete: true };
    let cursor = 0,
      done = 0;
    let fatal: unknown;
    onProgress(0, refs.length);
    const worker = async () => {
      while (cursor < refs.length && !fatal) {
        const ref = refs[cursor++];
        try {
          if (!UUID.test(ref.id)) throw new Error("Invalid source identity.");
          const entries = await this.index(ref.id, ref.hash);
          const meta = entries.find((e) => e.id === `${ref.id}.metadata`);
          if (!meta) throw new Error("Missing source metadata.");
          const metadata = await this.metadata(meta, ref.id, "metadata");
          if (metadata.type === "CollectionType")
            result.items.push({
              id: ref.id,
              hash: ref.hash,
              metadata,
              content: {},
            });
        } catch (error) {
          if (
            error instanceof CloudAuthError ||
            error instanceof CloudCancelledError
          ) {
            fatal = error;
            return;
          }
          result.failed.push(ref.id);
          result.complete = false;
        } finally {
          onProgress(++done, refs.length);
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(6, refs.length) }, () => worker()),
    );
    if (fatal) throw fatal;
    // Hide trash descendants and incomplete/cyclic folder chains, not just direct trash children.
    const byID = new Map(result.items.map((item) => [item.id, item]));
    result.items = result.items.filter((item) => {
      const seen = new Set<string>();
      let current: SourceItem | undefined = item;
      while (current) {
        if (current.metadata.deleted === true || seen.has(current.id))
          return false;
        seen.add(current.id);
        const parent = current.metadata.parent;
        if (parent === "") return true;
        if (typeof parent !== "string" || parent === "trash") return false;
        current = byID.get(parent);
        if (!current) return false;
      }
      return false;
    });
    return result;
  }
  async catalog(
    onProgress: (done: number, total: number) => void = () => {},
  ): Promise<Catalog> {
    const root = object(JSON.parse(await this.get("/sync/v4/root")));
    if (
      typeof root.hash !== "string" ||
      !HASH.test(root.hash) ||
      ![3, 4].includes(Number(root.schemaVersion))
    )
      throw new Error("Unsupported reMarkable root metadata.");
    const refs = await this.index("root", root.hash);
    const result: Catalog = { items: [], failed: [], complete: true };
    let cursor = 0,
      done = 0;
    let fatal: unknown;
    onProgress(0, refs.length);
    const worker = async () => {
      while (cursor < refs.length && !fatal) {
        const ref = refs[cursor++];
        try {
          if (!UUID.test(ref.id)) throw new Error("Invalid source identity.");
          const entries = await this.index(ref.id, ref.hash);
          if (fatal) return;
          const meta = entries.find((e) => e.id === `${ref.id}.metadata`),
            content = entries.find((e) => e.id === `${ref.id}.content`);
          if (!meta) throw new Error("Missing source metadata.");
          const metadata = await this.metadata(meta, ref.id, "metadata");
          if (fatal) return;
          if (metadata.type === "TemplateType") continue;
          if (
            metadata.type !== "CollectionType" &&
            metadata.type !== "DocumentType"
          )
            throw new Error("Unsupported catalog entry type.");
          if (!content && metadata.type === "DocumentType")
            throw new Error("Missing document content metadata.");
          // An untagged folder can legitimately have only .metadata in Cloud.
          const data = content
            ? await this.metadata(content, ref.id, "content")
            : {};
          result.items.push({
            id: ref.id,
            hash: ref.hash,
            metadata,
            content: data,
          });
        } catch (error) {
          if (
            error instanceof CloudAuthError ||
            error instanceof CloudCancelledError
          ) {
            fatal = error;
            return;
          }
          result.failed.push(ref.id);
          result.complete = false;
        } finally {
          onProgress(++done, refs.length);
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(6, refs.length) }, () => worker()),
    );
    if (fatal) throw fatal;
    return result;
  }
}

export interface AnnotationReference extends Entry {
  pageID: string;
  kind: "rm" | "highlights" | "page-metadata";
}
export interface AnnotationFile extends AnnotationReference {
  bytes: Uint8Array;
}
export interface AnnotationSnapshot {
  signature: string;
  unchanged: boolean;
  files: AnnotationFile[];
}
export function annotationReference(
  entry: Entry,
  documentID: string,
): AnnotationReference | undefined {
  if (!UUID.test(documentID) || !HASH.test(entry.hash)) return;
  let pageID: string | undefined;
  let kind: AnnotationReference["kind"] | undefined;
  if (entry.id.startsWith(documentID + "/") && entry.id.endsWith(".rm")) {
    pageID = entry.id.slice(documentID.length + 1, -3);
    kind = "rm";
  } else if (
    entry.id.startsWith(documentID + ".highlights/") &&
    entry.id.endsWith(".json")
  ) {
    pageID = entry.id.slice(documentID.length + 12, -5);
    kind = "highlights";
  } else if (
    entry.id.startsWith(documentID + "/") &&
    entry.id.endsWith("-metadata.json")
  ) {
    pageID = entry.id.slice(documentID.length + 1, -14);
    kind = "page-metadata";
  }
  if (
    !pageID ||
    !UUID.test(pageID) ||
    !kind ||
    !Number.isSafeInteger(entry.size) ||
    entry.size < 0
  )
    return;
  return { ...entry, pageID, kind };
}
export async function digest(value: string | Uint8Array): Promise<string> {
  const bytes =
    typeof value === "string" ? new TextEncoder().encode(value) : value;
  const result = await crypto.subtle.digest(
    "SHA-256",
    bytes as unknown as ArrayBuffer,
  );
  return Array.from(new Uint8Array(result), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
