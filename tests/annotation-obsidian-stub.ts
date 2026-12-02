export class TFile {
  constructor(public path: string) {}
}
export const normalizePath = (path: string): string => path;
export function getFrontMatterInfo(content: string): {
  exists: boolean;
  frontmatter: string;
  contentStart: number;
} {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(content);
  return match
    ? { exists: true, frontmatter: match[1], contentStart: match[0].length }
    : { exists: false, frontmatter: "", contentStart: 0 };
}
export function parseYaml(text: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const line of text.split("\n")) {
    const at = line.indexOf(":");
    if (at < 0) continue;
    const key = line.slice(0, at),
      value = line.slice(at + 1).trim();
    try {
      result[key] = JSON.parse(value);
    } catch {
      result[key] = value;
    }
  }
  return result;
}

export function stringifyYaml(value: Record<string, unknown>): string {
  return (
    Object.entries(value)
      .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
      .join("\n") + "\n"
  );
}
