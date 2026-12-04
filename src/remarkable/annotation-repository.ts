import {
  App,
  getFrontMatterInfo,
  parseYaml,
  stringifyYaml,
  TFile,
} from "obsidian";
import { AnnotationSnapshot, digest, SourceItem, UUID } from "./cloud";
import { AnnotatedPage, parseAnnotations, quoteLines } from "./annotations";
import { pageOrder } from "./model";
// These markers and the folio-annotation-* fields are the persisted note format.
const START = "<!-- folio-annotations:start -->";
const END = "<!-- folio-annotations:end -->";
const HASH = /^[a-f0-9]{64}$/;
interface Asset {
  path: string;
  hash: string;
}
interface State {
  version: 1;
  signature: string;
  bodyHash: string;
  assets: Asset[];
}
interface Managed {
  state: State;
  body: string;
  block: string;
}
export class AnnotationConflict extends Error {
  constructor() {
    super(
      "Local annotations changed or have conflicting identities. Automatic overwrite was skipped.",
    );
  }
}
const frontmatter = (content: string): Record<string, unknown> => {
  const info = getFrontMatterInfo(content);
  const value = info.exists ? parseYaml(info.frontmatter) : {};
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
};
export function managedAnnotations(content: string): Managed {
  const start = content.indexOf(START),
    end = content.indexOf(END);
  if (
    start < 0 ||
    end <= start ||
    content.indexOf(START, start + START.length) >= 0 ||
    content.indexOf(END, end + END.length) >= 0
  )
    throw new AnnotationConflict();
  const inner = content.slice(start + START.length, end);
  if (!inner.startsWith("\n") || !inner.endsWith("\n"))
    throw new AnnotationConflict();
  const p = frontmatter(content);
  const assetPaths = p["folio-annotation-assets"];
  if (
    p["folio-annotation-version"] !== 1 ||
    typeof p["folio-annotation-signature"] !== "string" ||
    !HASH.test(p["folio-annotation-signature"]) ||
    typeof p["folio-annotation-body-hash"] !== "string" ||
    !HASH.test(p["folio-annotation-body-hash"]) ||
    !Array.isArray(assetPaths) ||
    assetPaths.length > 2000
  )
    throw new AnnotationConflict();
  const assets = assetPaths.map((path) => {
    if (typeof path !== "string") throw new AnnotationConflict();
    const hash = /-([a-f0-9]{64})\.svg$/.exec(path)?.[1];
    if (!hash) throw new AnnotationConflict();
    return { path, hash };
  });
  const state: State = {
    version: 1,
    signature: p["folio-annotation-signature"],
    bodyHash: p["folio-annotation-body-hash"],
    assets,
  };
  return {
    state,
    body: inner.slice(1, -1),
    block: content.slice(start, end + END.length),
  };
}
function stateProperties(state: State): Record<string, unknown> {
  return {
    "folio-annotation-version": state.version,
    "folio-annotation-signature": state.signature,
    "folio-annotation-body-hash": state.bodyHash,
    "folio-annotation-assets": state.assets.map((a) => a.path),
  };
}
/** Atomic source-note body+properties transaction using Obsidian's YAML APIs. */
function withProperties(
  content: string,
  properties: Record<string, unknown>,
): string {
  const info = getFrontMatterInfo(content);
  const yaml = stringifyYaml(properties);
  return `---\n${yaml}${yaml.endsWith("\n") ? "" : "\n"}---\n${content.slice(info.contentStart)}`;
}

function replaceManaged(
  content: string,
  expected: string,
  replacement: string,
  id: string,
  expectedState: State,
  nextState: State,
): string {
  if (frontmatter(content)["remarkable-uuid"] !== id)
    throw new AnnotationConflict();
  const current = managedAnnotations(content);
  if (
    current.block !== expected ||
    JSON.stringify(current.state) !== JSON.stringify(expectedState)
  )
    throw new AnnotationConflict();
  return withProperties(
    content.replace(expected, () => replacement),
    {
      ...frontmatter(content),
      ...stateProperties(nextState),
    },
  );
}
export class AnnotationRepository {
  constructor(
    private app: App,
    private root = "Books/Annotations",
    private active: () => boolean = () => true,
  ) {}
  private assertActive(): void {
    if (!this.active()) throw new Error("reMarkable refresh cancelled.");
  }
  private async folders(path: string): Promise<void> {
    for (const part of path
      .split("/")
      .map((_, i, parts) => parts.slice(0, i + 1).join("/")))
      if (!this.app.vault.getAbstractFileByPath(part))
        await this.app.vault.createFolder(part);
  }
  async sync(
    item: SourceItem,
    card: TFile,
    load: (pageIDs: string[], previous?: string) => Promise<AnnotationSnapshot>,
  ): Promise<"updated" | "unchanged" | "empty"> {
    this.assertActive();
    if (
      !UUID.test(item.id) ||
      !this.root ||
      this.root.startsWith("/") ||
      this.root.split("/").some((p) => p === ".." || p === "." || !p)
    )
      throw new Error("Invalid annotation destination.");
    const cardText = await this.app.vault.read(card);
    const properties = frontmatter(cardText);
    if (properties.type !== "book" || properties["remarkable-uuid"] !== item.id)
      throw new AnnotationConflict();
    const oldLink = properties["remarkable-annotations"];
    const canonical = `${this.root}/${item.id}.md`;
    let note: TFile | undefined;
    if (oldLink !== undefined) {
      if (typeof oldLink !== "string" || !/^\[\[[^\]|#]+\]\]$/.test(oldLink))
        throw new AnnotationConflict();
      note =
        this.app.metadataCache.getFirstLinkpathDest(
          oldLink.slice(2, -2),
          card.path,
        ) ?? undefined;
      if (!note) throw new AnnotationConflict();
    } else {
      const existing = this.app.vault.getAbstractFileByPath(canonical);
      if (existing) {
        if (!(existing instanceof TFile)) throw new AnnotationConflict();
        note = existing;
      }
    }
    // Never silently pick one of two source notes sharing a device identity.
    const duplicates = this.app.vault
      .getMarkdownFiles()
      .filter(
        (f) =>
          f.path.startsWith(this.root + "/") &&
          this.app.metadataCache.getFileCache(f)?.frontmatter?.[
            "remarkable-uuid"
          ] === item.id,
      );
    if (duplicates.some((f) => f.path !== note?.path))
      throw new AnnotationConflict();
    let current: Managed | undefined;
    if (note) {
      const content = await this.app.vault.read(note);
      if (frontmatter(content)["remarkable-uuid"] !== item.id)
        throw new AnnotationConflict();
      current = managedAnnotations(content);
      if ((await digest(current.body)) !== current.state.bodyHash)
        throw new AnnotationConflict();
      for (const asset of current.state.assets) {
        if (
          !asset.path.startsWith(this.root + "/Ink/") ||
          asset.path.includes("..")
        )
          throw new AnnotationConflict();
        const file = this.app.vault.getAbstractFileByPath(asset.path);
        if (
          !(file instanceof TFile) ||
          (await digest(await this.app.vault.read(file))) !== asset.hash
        )
          throw new AnnotationConflict();
      }
    }
    const previous =
      current?.state.signature ??
      (typeof properties["remarkable-annotation-empty-signature"] === "string"
        ? properties["remarkable-annotation-empty-signature"]
        : undefined);
    const modern = item.content.cPages;
    const rawPages =
      modern && typeof modern === "object"
        ? (modern as Record<string, unknown>).pages
        : item.content.pages;
    if (
      !Array.isArray(rawPages) ||
      rawPages.some((p) =>
        modern
          ? !p ||
            typeof p !== "object" ||
            !UUID.test(String((p as Record<string, unknown>).id))
          : typeof p !== "string" || !UUID.test(p),
      )
    )
      throw new Error(
        "No trustworthy annotation page order. Previous annotations were preserved.",
      );
    const pages = pageOrder(item.content);
    if (
      pages.some((p) => !UUID.test(p)) ||
      new Set(pages).size !== pages.length
    )
      throw new Error("Duplicate annotation page identity.");
    const snapshot = await load(pages, previous);
    this.assertActive();
    if (
      !HASH.test(snapshot.signature) ||
      (snapshot.unchanged && snapshot.signature !== previous)
    )
      throw new Error("Invalid annotation snapshot signature.");
    if (snapshot.unchanged) {
      if (note) await this.link(card, item.id, note.path, oldLink);
      return "unchanged";
    }
    const parsed = parseAnnotations(snapshot.files, pages);
    if (!parsed.length && !note) {
      if (
        properties["remarkable-annotation-empty-signature"] !==
        snapshot.signature
      )
        await this.app.fileManager.processFrontMatter(card, (p) => {
          this.assertActive();
          if (
            p["remarkable-uuid"] !== item.id ||
            p["remarkable-annotations"] !== oldLink
          )
            throw new AnnotationConflict();
          p["remarkable-annotation-empty-signature"] = snapshot.signature;
        });
      return "empty";
    }
    const assets: Asset[] = [];
    const sections: string[] = [];
    for (const page of parsed)
      sections.push(await this.section(item.id, page, assets));
    const body =
      sections.join("\n\n") ||
      "*No highlights, typed notes or handwriting remain on the device.*";
    if (body.length > 8 * 1024 * 1024)
      throw new Error("Annotation note exceeds its limit.");
    const state: State = {
      version: 1,
      signature: snapshot.signature,
      bodyHash: await digest(body),
      assets,
    };
    const block = `${START}\n${body}\n${END}`;
    this.assertActive();
    if (note) {
      const expected = current!.block;
      await this.app.vault.process(note, (content) => {
        this.assertActive();
        return replaceManaged(
          content,
          expected,
          block,
          item.id,
          current!.state,
          state,
        );
      });
    } else {
      await this.folders(this.root);
      const props = {
        ...stateProperties(state),
        type: "source",
        title: `Annotations: ${String(properties.title || item.metadata.visibleName || "Untitled book")}`,
        "remarkable-uuid": item.id,
        source: `https://app.remarkable.com/document/${item.id}`,
        book: `[[${card.path.replace(/\.md$/, "")}]]`,
      };
      const fm = stringifyYaml(props);
      note = await this.app.vault.create(
        canonical,
        `---\n${fm}---\n\nImported from reMarkable. Your personal book notes stay in My notes.\n\n${block}\n`,
      );
    }
    await this.link(card, item.id, note.path, oldLink);
    return "updated";
  }
  private async section(
    id: string,
    page: AnnotatedPage,
    assets: Asset[],
  ): Promise<string> {
    const lines = [`### Page ${page.page}`];
    for (const quote of page.quotes) lines.push(quoteLines(quote));
    if (page.text) lines.push("**Typed note**", quoteLines(page.text));
    if (page.svg) {
      this.assertActive();
      const hash = await digest(page.svg);
      const path = `${this.root}/Ink/${id}-${page.id}-${hash}.svg`;
      await this.folders(`${this.root}/Ink`);
      const existing = this.app.vault.getAbstractFileByPath(path);
      if (existing) {
        if (
          !(existing instanceof TFile) ||
          (await this.app.vault.read(existing)) !== page.svg
        )
          throw new AnnotationConflict();
      } else await this.app.vault.create(path, page.svg);
      assets.push({ path, hash });
      lines.push(
        `![[${path}]]`,
        "*Handwritten strokes only. No book background or OCR.*",
      );
    }
    lines.push(`> [!info]- Source reference
> [Open source document](https://app.remarkable.com/document/${id})
> Page ID: \`${page.id}\``);
    return lines.join("\n\n");
  }
  private async link(
    card: TFile,
    id: string,
    notePath: string,
    expected: unknown,
  ): Promise<void> {
    const link = `[[${notePath.replace(/\.md$/, "")}]]`;
    const cached = this.app.metadataCache.getFileCache(card)?.frontmatter;
    if (cached?.["remarkable-annotations"] === link) return;
    await this.app.fileManager.processFrontMatter(card, (p) => {
      this.assertActive();
      if (
        p.type !== "book" ||
        p["remarkable-uuid"] !== id ||
        p["remarkable-annotations"] !== expected
      )
        throw new AnnotationConflict();
      p["remarkable-annotations"] = link;
      delete p["remarkable-annotation-empty-signature"];
    });
  }
}
