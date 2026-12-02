/** Imported by verify-obsidian.mjs; all Cloud data is synthetic. No network/token reads. */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const cli = (...args) =>
  execFileSync("obsidian", ["vault=Folio-Test-Vault", ...args], {
    encoding: "utf8",
    timeout: 20000,
    maxBuffer: 8 * 1024 * 1024,
  }).trim();
assert.equal(cli("vault", "info=path"), "/tmp/Folio-Test-Vault");
const evaluate = (code) => {
  const out = cli("eval", `code=JSON.stringify(await (async()=>{${code}})())`);
  assert.ok(out.startsWith("=> "), out);
  return JSON.parse(out.slice(3));
};
const results = [];
const check = (value, label) => {
  assert.ok(value, label);
  results.push(label);
  console.log("PASS " + label);
};
const bundle = await build({
  entryPoints: ["src/remarkable/repository.ts"],
  bundle: true,
  write: false,
  format: "iife",
  globalName: "FolioSourceQA",
  alias: {obsidian: "./tests/remarkable-stub.ts"},
  target: "es2018",
  minify: true,
});
// CLI expands backslash-n. Avoid embedding bundled text in a quoted string.
const source = bundle.outputFiles[0].text.replace(/\\n/g, "\\x0a");
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const catalog = {
  items: [
    {
      id: id(1),
      hash: "a".repeat(64),
      metadata: {
        type: "CollectionType",
        parent: "",
        visibleName: "Synthetic Books",
      },
      content: {},
    },
    {
      id: id(2),
      hash: "b".repeat(64),
      metadata: {
        type: "DocumentType",
        parent: id(1),
        visibleName: "Synthetic Cloud Book",
        lastOpenedPage: 1,
      },
      content: { fileType: "epub", pages: ["a", "b"] },
    },
  ],
  failed: [],
  complete: true,
};
const setup = `${source};const repo=new FolioSourceQA.SourceRepository(app,()=> 'Source QA/Library');const catalog=${JSON.stringify(catalog)};`;
const path = `Source QA/Library/reMarkable ${id(2)}.md`;
check(
  evaluate(
    `${setup}const report=await repo.apply(catalog,'${id(1)}',[]);return report.created+report.updated+report.unchanged===1;`,
  ),
  "Native source repository creates an ordinary Markdown card in isolated vault",
);
await new Promise((r) => setTimeout(r, 350));
check(
  evaluate(
    `const f=app.vault.getAbstractFileByPath('${path}');await app.fileManager.processFrontMatter(f,p=>{p.status='Finished';p.rating=4.5;p.custom='keep';});await app.vault.append(f,String.fromCharCode(10)+'Personal source QA [[link]]');return true;`,
  ),
  "User can edit personal fields and body independently",
);
await new Promise((r) => setTimeout(r, 350));
check(
  evaluate(
    `${setup}catalog.items[1].hash='c'.repeat(64);const report=await repo.apply(catalog,'${id(1)}',[]);const f=app.vault.getAbstractFileByPath('${path}');const body=await app.vault.read(f);return report.updated===1&&body.includes('Personal source QA [[link]]')&&body.includes('Finished')&&body.includes('custom: keep');`,
  ),
  "Actual processFrontMatter preserves personal body, Finished and unknown properties",
);
await new Promise((r) => setTimeout(r, 350));
check(
  evaluate(
    `${setup}catalog.items[1].hash='c'.repeat(64);const f=app.vault.getAbstractFileByPath('${path}');const before=f.stat.mtime;const report=await repo.apply(catalog,'${id(1)}',[]);return report.unchanged===1&&f.stat.mtime===before;`,
  ),
  "Unchanged source refresh preserves actual file modification time",
);
check(
  evaluate(
    `const plugin=app.plugins.plugins.folio;const host=document.createElement('div');plugin.remarkable.display(host);const text=host.textContent;const passwords=host.querySelectorAll('input[type=password]').length;return passwords===2&&text.includes('Refresh now')&&text.includes('Book files are never downloaded')&&text.includes('Highlights and handwriting are not imported');`,
  ),
  "Connection settings clearly expose token/code/folder/refresh and preview limits",
);
check(
  evaluate(
    `return typeof app.secretStorage?.getSecret==='function'&&typeof app.secretStorage?.setSecret==='function';`,
  ),
  "Installed Obsidian exposes the supported SecretStorage API (no secrets read)",
);
await writeFile(
  "/tmp/folio-remarkable-local-checks.json",
  JSON.stringify({ vault: "/tmp/Folio-Test-Vault", checks: results }, null, 2),
);
console.log(`${results.length} native source Obsidian checks passed`);
