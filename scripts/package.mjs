import { cp, mkdir, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
const { version } = JSON.parse(await readFile("manifest.json", "utf8"));
await mkdir("dist/folio", { recursive: true });
for (const file of [
  "main.js",
  "styles.css",
  "manifest.json",
  "LICENSE",
  "NOTICE",
])
  await cp(file, `dist/folio/${file}`);
execFileSync("zip", ["-q", "-r", `folio-${version}.zip`, "folio"], {
  cwd: "dist",
});
console.log(`dist/folio-${version}.zip`);
