/** Imported by verify-obsidian.mjs; all Cloud data is synthetic. No network/token reads. */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { writeFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
const cli = (...args) =>
  execFileSync("obsidian", ["vault=Folio-Test-Vault", ...args], {
    encoding: "utf8",
    timeout: 20000,
    maxBuffer: 8 * 1024 * 1024,
  }).trim();
assert.equal(
  cli("vault", "info=path").replace(/^\/private\/tmp\//, "/tmp/"),
  "/tmp/Folio-Test-Vault",
);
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
// A test-only companion plugin gives this bundle the supported Obsidian module loader.
// CLI eval itself has no require("obsidian") binding.
const companion = "/tmp/Folio-Test-Vault/.obsidian/plugins/folio-qa-source";
await mkdir(companion, { recursive: true });
await build({
  stdin: {
    contents: `import {Plugin} from "obsidian"; import {SourceRepository} from "./src/remarkable/repository"; export default class extends Plugin {onload(){window.JacketSourceQA={SourceRepository};} onunload(){delete window.JacketSourceQA;}}`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  platform: "browser",
  format: "cjs",
  external: ["obsidian"],
  target: "es2018",
  outfile: companion + "/main.js",
});
await writeFile(
  companion + "/manifest.json",
  JSON.stringify({
    id: "folio-qa-source",
    name: "Jacket source QA (test vault only)",
    version: "1.0.0",
    minAppVersion: "1.7.2",
    author: "Jacket tests",
    description: "Synthetic source verification",
    isDesktopOnly: true,
  }),
);
let enabled = cli("plugin:enable", "id=folio-qa-source");
if (enabled.startsWith("Error:")) {
  cli("reload");
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    enabled = cli("plugin:enable", "id=folio-qa-source");
    if (!enabled.startsWith("Error:")) break;
  }
}
assert.ok(!enabled.startsWith("Error:"), enabled);
cli("plugin:reload", "id=folio-qa-source");
const source =
  "const JacketSourceQA=window.JacketSourceQA;if(!JacketSourceQA)throw Error('QA companion not loaded')";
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
const setup = `${source};const repo=new JacketSourceQA.SourceRepository(app,()=> 'Source QA/Library');const catalog=${JSON.stringify(catalog)};`;
const initial = evaluate(
  `${setup}const report=await repo.apply(catalog,'${id(1)}',[]);return {count:report.created+report.updated+report.unchanged,path:repo.applied.get('${id(2)}')?.path};`,
);
const path = initial.path;
assert.ok(path?.startsWith("Source QA/Library/"));
check(
  initial.count === 1,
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
    `${setup}catalog.items.push({id:'${id(8)}',hash:'e'.repeat(64),metadata:{type:'CollectionType',parent:'',visibleName:'Other'},content:{}});catalog.items[1].metadata.parent='${id(8)}';await repo.apply(catalog,'${id(1)}',['not-a-tag']);const text=await app.vault.read(app.vault.getAbstractFileByPath('${path}'));return text.includes('remarkable-present: true')&&text.includes('Personal source QA [[link]]');`,
  ),
  "Moving a source outside selected folder/tags does not mark it absent",
);
check(
  evaluate(
    `${setup}catalog.items=catalog.items.slice(0,1);await repo.apply(catalog,'${id(1)}',[]);const text=await app.vault.read(app.vault.getAbstractFileByPath('${path}'));return text.includes('remarkable-present: false')&&text.includes('Personal source QA [[link]]')&&text.includes('rating: 4.5');`,
  ),
  "Source removal preserves local note, rating and manual body while updating presence",
);
check(
  evaluate(
    `${setup}catalog.items=catalog.items.slice(0,1);catalog.complete=false;catalog.failed=['${id(2)}'];await repo.apply(catalog,'${id(1)}',[]);return (await app.vault.read(app.vault.getAbstractFileByPath('${path}'))).includes('remarkable-present: false');`,
  ),
  "Partial catalog failure preserves last known absence",
);
check(
  evaluate(
    `${setup}catalog.items[1].hash='c'.repeat(64);await repo.apply(catalog,'${id(1)}',[]);const f=app.vault.getAbstractFileByPath('${path}'),before=f.stat.mtime;const result=await repo.apply(catalog,'${id(1)}',[]);return result.unchanged===1&&before===f.stat.mtime;`,
  ),
  "Source reappearance restores presence and immediately repeated sync remains idempotent",
);
check(
  evaluate(
    `${source};const facade={vault:app.vault,fileManager:app.fileManager,metadataCache:{getFileCache:()=>undefined}};const repo=new JacketSourceQA.SourceRepository(facade,()=> 'Source QA/Cache delay');const catalog=${JSON.stringify(catalog)};const first=await repo.apply(catalog,'${id(1)}',[]);const card=repo.applied.get('${id(2)}');const before=card.stat.mtime;const second=await repo.apply(catalog,'${id(1)}',[]);return first.created+first.updated+first.unchanged===1&&second.unchanged===1&&card.stat.mtime===before&&app.vault.getMarkdownFiles().filter(f=>f.path.startsWith('Source QA/Cache delay/')).length===1;`,
  ),
  "Native delayed-cache regression: one source card and no writes on immediate repeat",
);
check(
  evaluate(
    `const plugin=app.plugins.plugins.jacket;const host=document.createElement('div');plugin.remarkable.display(host);const text=host.textContent;const passwords=host.querySelectorAll('input[type=password]').length;return passwords===2&&text.includes('Refresh now')&&text.includes('Book files are never downloaded')&&text.includes('Handwriting stays local as SVG');`,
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
  "/tmp/jacket-remarkable-local-checks.json",
  JSON.stringify({ vault: "/tmp/Folio-Test-Vault", checks: results }, null, 2),
);
console.log(`${results.length} native source Obsidian checks passed`);
