/** Invented annotation content, serialized with the pinned upstream schema. No book bytes. */
import {
  RmBlock,
  RmScene,
  serializeRmScene,
} from "../src/remarkable/parser/rm6";
import { serializeRm, RmPageV5 } from "../src/remarkable/parser/rm5";
import { AnnotationFile, digest } from "../src/remarkable/cloud";
export const qaID = (n: number): string =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const crdt = (n: number) => ({ authorId: 1, counter: n });
const zero = { authorId: 0, counter: 0 };
export const block = (value: Record<string, unknown>): RmBlock =>
  ({
    reserved: 0,
    minVersion: 1,
    currentVersion: 2,
    extraData: new Uint8Array(),
    ...value,
  }) as unknown as RmBlock;
export const envelope = <T>(counter: number, value: T) => ({
  itemId: crdt(counter),
  leftId: zero,
  rightId: zero,
  deletedLength: 0,
  value,
});
export const stroke = {
  tool: 17,
  color: 0,
  thicknessScale: 1,
  startingLength: 0,
  points: [
    { x: 10, y: 15, speed: 0, width: 8, direction: 0, pressure: 100 },
    { x: 55, y: 38, speed: 0, width: 8, direction: 0, pressure: 100 },
    { x: 100, y: 20, speed: 0, width: 8, direction: 0, pressure: 100 },
  ],
};
export function sceneBlocks(): RmBlock[] {
  return [
    block({
      type: "sceneGroupItem",
      parentId: { authorId: 0, counter: 1 },
      item: envelope(1, crdt(2)),
    }),
    block({
      type: "treeNode",
      nodeId: crdt(2),
      label: { timestamp: crdt(1), value: "Layer 1" },
      visible: { timestamp: crdt(1), value: true },
    }),
    block({
      type: "sceneLineItem",
      parentId: crdt(2),
      item: envelope(3, stroke),
    }),
    block({
      type: "sceneGlyphItem",
      parentId: crdt(2),
      item: envelope(4, {
        start: 0,
        length: 24,
        color: 3,
        text: "A synthetic highlighted idea.",
        rectangles: [{ x: 0, y: 0, w: 100, h: 20 }],
      }),
    }),
    block({
      type: "rootText",
      blockId: zero,
      text: {
        items: [envelope(10, "My typed reflection.")],
        styles: new Map(),
        posX: 0,
        posY: 0,
        width: 500,
      },
    }),
  ];
}
export const v6 = (blocks = sceneBlocks()): Uint8Array =>
  serializeRmScene(new RmScene(blocks));
export const v5 = (lines = true): Uint8Array =>
  serializeRm({
    version: 5,
    layers: [
      {
        lines: lines
          ? [
              {
                brushType: 17,
                color: 0,
                brushBaseSize: 2,
                points: [
                  {
                    x: 10,
                    y: 15,
                    speed: 0,
                    direction: 0,
                    width: 2,
                    pressure: 1,
                  },
                  {
                    x: 50,
                    y: 30,
                    speed: 0,
                    direction: 0,
                    width: 2,
                    pressure: 1,
                  },
                ],
              },
            ]
          : [],
      },
    ],
  } as RmPageV5);
export async function annotationFile(
  bytes: Uint8Array,
  kind: AnnotationFile["kind"] = "rm",
  pageID = qaID(3),
): Promise<AnnotationFile> {
  const id =
    kind === "rm"
      ? `${qaID(2)}/${pageID}.rm`
      : kind === "highlights"
        ? `${qaID(2)}.highlights/${pageID}.json`
        : `${qaID(2)}/${pageID}-metadata.json`;
  return {
    id,
    hash: await digest(bytes),
    pageID,
    kind,
    size: bytes.length,
    subfiles: 0,
    bytes,
  };
}
