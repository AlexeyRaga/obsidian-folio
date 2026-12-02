import {
  HEADER_LENGTH,
  VERSION_PREFIX,
  parseV5,
  serializeRm as serializeV5,
  RmPageV5,
} from "../src/remarkable/parser/rm5";
import {
  parseRmScene,
  serializeRmScene,
  RmScene,
} from "../src/remarkable/parser/rm6";
export type RmPage = RmPageV5 | RmScene;
export function parseRm(bytes: Uint8Array): RmPage {
  if (bytes.length < HEADER_LENGTH) throw new Error("data too short");
  const header = new TextDecoder().decode(bytes.subarray(0, HEADER_LENGTH));
  if (!header.startsWith(VERSION_PREFIX))
    throw new Error("unrecognized header");
  const version = header.charAt(VERSION_PREFIX.length);
  if (version === "6") return parseRmScene(bytes);
  if (version === "3" || version === "5")
    return parseV5(bytes, Number(version) as 3 | 5);
  throw new Error("unsupported .lines version");
}
export const serializeRm = (page: RmPage): Uint8Array =>
  page.version === 6 ? serializeRmScene(page) : serializeV5(page);
