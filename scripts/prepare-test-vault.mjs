import { cp, mkdir, writeFile, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
const root = resolve("/tmp/Folio-Test-Vault");
// Fixed isolated destination: this script cannot install into a supplied live vault.
await mkdir(root, { recursive: true });
await cp("test-vault", root, { recursive: true });
const plugin = join(root, ".obsidian/plugins/folio");
await mkdir(plugin, { recursive: true });
for (const file of ["main.js", "styles.css", "manifest.json", "LICENSE"])
  await cp(file, join(plugin, file));
await writeFile(
  join(root, ".obsidian/community-plugins.json"),
  JSON.stringify(["folio"]),
);
await writeFile(
  join(root, ".obsidian/core-plugins.json"),
  JSON.stringify([
    "file-explorer",
    "switcher",
    "command-palette",
    "properties",
  ]),
);
await writeFile(
  join(root, ".obsidian/app.json"),
  JSON.stringify({ showInlineTitle: true }),
);
await writeFile(
  join(root, "Folio test.md"),
  "# Folio isolated test vault\n\nSynthetic fixtures only. Use the Folio ribbon or Open book library command.\n",
);
console.log(root);
