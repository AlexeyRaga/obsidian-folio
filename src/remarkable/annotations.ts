import { AnnotationFile, object } from "./cloud";
import { parseV5, RmLine, VERSION_PREFIX, HEADER_LENGTH } from "./parser/rm5";
import {
  parseRmScene,
  RmBlock,
  RmV6Line,
  SceneItem,
  CrdtId,
  RmV6TextValue,
  RmSceneItem,
  crdtKey,
} from "./parser/rm6";
export interface AnnotatedPage {
  id: string;
  page: number;
  quotes: string[];
  text: string;
  svg?: string;
}
type Stroke = RmLine | RmV6Line;
const MAX_ITEMS = 100000;
interface OrderedItem {
  itemId: CrdtId;
  leftId: CrdtId;
  rightId: CrdtId;
}
/** Strict ordering: malformed cycles fail instead of importing invented text order. */
function ordered<T extends OrderedItem>(items: T[]): T[] {
  if (items.length > MAX_ITEMS) throw new Error("Too many annotation items.");
  const byID = new Map(items.map((item) => [crdtKey(item.itemId), item]));
  if (byID.size !== items.length) throw new Error("Duplicate annotation item.");
  const edges = new Map<string, Set<string>>(
    items.map((item) => [crdtKey(item.itemId), new Set()]),
  );
  const degrees = new Map(items.map((item) => [crdtKey(item.itemId), 0]));
  const add = (from: string, to: string) => {
    if (!edges.has(from) || !edges.has(to)) return;
    if (from === to) throw new Error("Cyclic annotation sequence.");
    if (!edges.get(from)!.has(to)) {
      edges.get(from)!.add(to);
      degrees.set(to, degrees.get(to)! + 1);
    }
  };
  for (const item of items) {
    const key = crdtKey(item.itemId);
    add(crdtKey(item.leftId), key);
    add(key, crdtKey(item.rightId));
  }
  const heap: T[] = [];
  const before = (a: T, b: T) =>
    a.itemId.authorId > b.itemId.authorId ||
    (a.itemId.authorId === b.itemId.authorId &&
      a.itemId.counter < b.itemId.counter);
  const push = (value: T) => {
    heap.push(value);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!before(heap[i], heap[p])) break;
      [heap[i], heap[p]] = [heap[p], heap[i]];
      i = p;
    }
  };
  const pop = (): T => {
    const value = heap[0],
      last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      while (true) {
        let j = i;
        for (const child of [i * 2 + 1, i * 2 + 2])
          if (child < heap.length && before(heap[child], heap[j])) j = child;
        if (j === i) break;
        [heap[i], heap[j]] = [heap[j], heap[i]];
        i = j;
      }
    }
    return value;
  };
  for (const item of items)
    if (degrees.get(crdtKey(item.itemId)) === 0) push(item);
  const result: T[] = [];
  while (heap.length) {
    const item = pop();
    result.push(item);
    for (const next of edges.get(crdtKey(item.itemId))!) {
      const d = degrees.get(next)! - 1;
      degrees.set(next, d);
      if (!d) push(byID.get(next)!);
    }
  }
  if (result.length !== items.length)
    throw new Error("Cyclic annotation sequence.");
  return result;
}
export function typedText(items: SceneItem<RmV6TextValue>[]): string {
  const chars: (OrderedItem & { char: string })[] = [];
  for (const item of items) {
    const letters =
      typeof item.value === "string" ? Array.from(item.value) : [];
    const count = Math.max(letters.length, item.deletedLength, 1);
    if (count + chars.length > MAX_ITEMS)
      throw new Error("Typed annotation exceeds its limit.");
    for (let i = 0; i < count; i++)
      chars.push({
        itemId: {
          authorId: item.itemId.authorId,
          counter: item.itemId.counter + i,
        },
        leftId: i
          ? {
              authorId: item.itemId.authorId,
              counter: item.itemId.counter + i - 1,
            }
          : item.leftId,
        rightId:
          i < count - 1
            ? {
                authorId: item.itemId.authorId,
                counter: item.itemId.counter + i + 1,
              }
            : item.rightId,
        char: item.deletedLength ? "" : letters[i] || "",
      });
  }
  return ordered(chars)
    .map((c) => c.char)
    .join("")
    .trim();
}
function resolveScene(blocks: readonly RmBlock[]): {
  quotes: string[];
  text: string;
  strokes: Stroke[];
} {
  if (blocks.some((b) => b.type === "unknown"))
    throw new Error("Unsupported or malformed reMarkable annotation block.");
  type Child = OrderedItem & { deletedLength: number; value?: RmSceneItem };
  const groups = new Map<string, Map<string, Child>>();
  const visible = new Map<string, boolean>();
  const tombstones = new Map<string, Set<string>>();
  let text = "";
  let textBlocks = 0;
  for (const block of blocks) {
    if (block.type === "rootText") {
      if (++textBlocks > 1)
        throw new Error("Ambiguous typed annotation state.");
      text = typedText(block.text.items);
    }
    if (block.type === "treeNode") {
      const key = crdtKey(block.nodeId);
      if (visible.has(key) && visible.get(key) !== block.visible.value)
        throw new Error("Ambiguous layer visibility state.");
      visible.set(key, block.visible.value);
    }
    if (block.type === "sceneTombstone") {
      if (block.item.deletedLength > 1)
        throw new Error(
          "Unsupported multi-item erasure; annotations were preserved.",
        );
      const key = crdtKey(block.parentId);
      if (!tombstones.has(key)) tombstones.set(key, new Set());
      tombstones.get(key)!.add(crdtKey(block.item.itemId));
    }
    if (
      block.type !== "sceneLineItem" &&
      block.type !== "sceneGlyphItem" &&
      block.type !== "sceneGroupItem"
    )
      continue;
    const key = crdtKey(block.parentId);
    if (!groups.has(key)) groups.set(key, new Map());
    const item: Child = { ...block.item, value: undefined };
    if (block.item.value) {
      if (block.type === "sceneLineItem")
        item.value = { kind: "line", line: block.item.value! };
      else if (block.type === "sceneGlyphItem")
        item.value = { kind: "glyph", glyph: block.item.value! };
      else
        item.value = {
          kind: "layer",
          layer: { id: block.item.value!, items: [] },
        };
    }
    const id = crdtKey(item.itemId);
    if (groups.get(key)!.has(id))
      throw new Error("Duplicate scene item state.");
    groups.get(key)!.set(id, item);
  }
  const quotes: string[] = [],
    strokes: Stroke[] = [];
  const visiting = new Set<string>();
  const walk = (key: string, depth: number) => {
    if (depth > 32 || visiting.has(key))
      throw new Error("Invalid annotation layer hierarchy.");
    if (visible.get(key) === false) return;
    visiting.add(key);
    const children = ordered([...(groups.get(key)?.values() || [])]);
    for (const item of children) {
      if (
        item.deletedLength ||
        !item.value ||
        tombstones.get(key)?.has(crdtKey(item.itemId))
      )
        continue;
      const value = item.value;
      if (value.kind === "layer") walk(crdtKey(value.layer.id), depth + 1);
      else if (value.kind === "line") strokes.push(value.line);
      else if (value.glyph.text.trim()) quotes.push(value.glyph.text.trim());
    }
    visiting.delete(key);
  };
  walk("0:1", 0);
  return { quotes, text, strokes };
}
const colors: Record<number, string> = {
  0: "#151515",
  1: "#909090",
  2: "#ffffff",
  3: "#fbe728",
  4: "#4eaa44",
  5: "#ff99bb",
  6: "#4e69c9",
  7: "#b33e39",
  8: "#909090",
  10: "#4eaa44",
  11: "#00bcd4",
  12: "#d45ac9",
  13: "#fbe728",
};
export function inkSvg(strokes: Stroke[]): string | undefined {
  if (!strokes.length) return;
  // A residual eraser-only file contains no visible ink. Preserve strict handling
  // when an eraser coexists with drawn strokes: skipping it could revive erased ink.
  const totalPoints = strokes.reduce((count, s) => count + s.points.length, 0);
  if (totalPoints > 500000)
    throw new Error("Handwriting exceeds its point limit.");
  if (
    strokes.some((s) =>
      s.points.some(
        (p) =>
          !Number.isFinite(p.x) ||
          !Number.isFinite(p.y) ||
          Math.abs(p.x) > 1e6 ||
          Math.abs(p.y) > 1e6,
      ),
    )
  )
    throw new Error("Invalid handwriting coordinates.");
  const meaningful = strokes.filter((s) => s.points.length > 0);
  if (!meaningful.length) return;
  if (
    meaningful.length &&
    meaningful.every((s) => [6, 8].includes("tool" in s ? s.tool : s.brushType))
  )
    return;
  const lines: {
    points: { x: number; y: number }[];
    width: number;
    color: string;
    opacity: number;
  }[] = [];
  let pointsCount = 0;
  for (const s of strokes) {
    const tool = "tool" in s ? s.tool : s.brushType;
    // An unresolved eraser can hide previous strokes. Do not pretend skipping it is correct.
    if ([6, 8, 19].includes(tool))
      throw new Error("Unresolved eraser strokes; annotations were preserved.");
    const points = s.points;
    pointsCount += points.length;
    if (pointsCount > 500000)
      throw new Error("Handwriting exceeds its point limit.");
    if (
      points.some(
        (p) =>
          !Number.isFinite(p.x) ||
          !Number.isFinite(p.y) ||
          Math.abs(p.x) > 1e6 ||
          Math.abs(p.y) > 1e6,
      )
    )
      throw new Error("Invalid handwriting coordinates.");
    if (!points.length) continue;
    const highlighter = [5, 18].includes(tool);
    const rawWidth =
      "thicknessScale" in s
        ? points[0].width / 4 || s.thicknessScale * 2
        : s.brushBaseSize;
    if (!Number.isFinite(rawWidth))
      throw new Error("Invalid handwriting width.");
    let color = colors[s.color] || "#151515";
    let opacity = highlighter ? 0.4 : 1;
    if ("colorRgba" in s && s.colorRgba !== undefined) {
      if (!Number.isInteger(s.colorRgba))
        throw new Error("Invalid handwriting color.");
      color = "#" + (s.colorRgba & 0xffffff).toString(16).padStart(6, "0");
      opacity = (s.colorRgba >>> 24) / 255;
      if (opacity === 0) continue;
    }
    lines.push({
      points,
      width: Math.min(highlighter ? 90 : 24, Math.max(1, rawWidth)),
      color,
      opacity,
    });
  }
  if (!lines.length) return;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const line of lines)
    for (const p of line.points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX - 25} ${minY - 25} ${Math.max(50, maxX - minX + 50)} ${Math.max(50, maxY - minY + 50)}" role="img" aria-label="Handwritten annotations">${lines.map((line) => (line.points.length === 1 ? `<circle cx="${line.points[0].x}" cy="${line.points[0].y}" r="${line.width / 2}" fill="${line.color}" opacity="${line.opacity}"/>` : `<polyline points="${line.points.map((p) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="${line.color}" stroke-width="${line.width}" stroke-linecap="round" stroke-linejoin="round" opacity="${line.opacity}"/>`)).join("")}</svg>`;
  if (svg.length > 8 * 1024 * 1024)
    throw new Error("Rendered handwriting exceeds its limit.");
  return svg;
}
function highlights(bytes: Uint8Array): string[] {
  const value = object(
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
  );
  if (!Array.isArray(value.highlights) || value.highlights.length > 10000)
    throw new Error("Invalid highlights data.");
  return value.highlights
    .map((group) => {
      if (!Array.isArray(group)) throw new Error("Invalid highlight group.");
      return group
        .map((fragment) => {
          const item = object(fragment);
          if (typeof item.text !== "string" || item.text.length > MAX_ITEMS)
            throw new Error("Invalid highlight text.");
          return item.text;
        })
        .join(" ")
        .trim();
    })
    .filter(Boolean);
}
export function parseAnnotations(
  files: AnnotationFile[],
  pageIDs: string[],
): AnnotatedPage[] {
  const output: AnnotatedPage[] = [];
  const byPage = new Map<string, AnnotationFile[]>();
  for (const file of files)
    byPage.set(file.pageID, [...(byPage.get(file.pageID) || []), file]);
  for (let index = 0; index < pageIDs.length; index++) {
    const id = pageIDs[index];
    const pageFiles = byPage.get(id) || [];
    const quotes: string[] = [];
    let text = "";
    const strokes: Stroke[] = [];
    const metadata = pageFiles.find((f) => f.kind === "page-metadata");
    const layers = metadata
      ? object(
          JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(metadata.bytes),
          ),
        ).layers
      : undefined;
    for (const file of pageFiles) {
      if (file.kind === "highlights") quotes.push(...highlights(file.bytes));
      if (file.kind !== "rm") continue;
      if (
        file.bytes.length > 16 * 1024 * 1024 ||
        file.bytes.length < HEADER_LENGTH
      )
        throw new Error("Invalid annotation file size.");
      const header = new TextDecoder().decode(
        file.bytes.subarray(0, HEADER_LENGTH),
      );
      if (!header.startsWith(VERSION_PREFIX))
        throw new Error("Invalid reMarkable annotation header.");
      const version = header.charAt(VERSION_PREFIX.length);
      if (version === "6") {
        const data = resolveScene(parseRmScene(file.bytes).blocks);
        quotes.push(...data.quotes);
        text = data.text;
        strokes.push(...data.strokes);
      } else if (version === "3" || version === "5") {
        const page = parseV5(file.bytes, Number(version) as 3 | 5);
        page.layers.forEach((layer, i) => {
          const info = Array.isArray(layers) ? layers[i] : undefined;
          if (info && object(info).visible === false) return;
          strokes.push(...layer.lines);
        });
      } else throw new Error("Unsupported reMarkable annotation version.");
    }
    const svg = inkSvg(strokes);
    if (quotes.length || text || svg)
      output.push({
        id,
        page: index + 1,
        quotes: [...new Set(quotes)],
        text,
        ...(svg ? { svg } : {}),
      });
  }
  return output;
}
/** Imported text is literal: no Markdown images, HTML or embeds from source text. */
export const quoteLines = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\`*_[\]#!|]/g, "\\$&")
    .split(/\r?\n/)
    .map((line) => "> " + line)
    .join("\n");
