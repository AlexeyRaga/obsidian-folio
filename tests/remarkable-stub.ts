export const normalizePath = (path: string): string =>
  path.replace(/\\/g, "/").replace(/\/{2,}/g, "/");

export {
  getFrontMatterInfo,
  parseYaml,
  stringifyYaml,
} from "./annotation-obsidian-stub";
