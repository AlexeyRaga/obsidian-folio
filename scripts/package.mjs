import { cp, mkdir, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
const { id, version } = JSON.parse(await readFile("manifest.json", "utf8"));
await mkdir(`dist/${id}`, { recursive: true });
for (const file of [
  "main.js",
  "styles.css",
  "manifest.json",
  "LICENSE",
  "NOTICE",
])
  await cp(file, `dist/${id}/${file}`);
execFileSync("zip", ["-q", "-r", `${id}-${version}.zip`, id], {
  cwd: "dist",
});
console.log(`dist/${id}-${version}.zip`);
