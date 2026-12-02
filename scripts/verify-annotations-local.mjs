/** Native importer + actual Obsidian storage/rendering. Fixed synthetic vault only. */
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
  const out = cli("eval", `code=JSON.stringify(await(async()=>{${code}})())`);
  assert.ok(out.startsWith("=> "), out);
  return JSON.parse(out.slice(3));
};
const results = [];
const check = (value, label) => {
  assert.ok(value, label);
  results.push(label);
  console.log("PASS " + label);
};
await build({
  entryPoints: ["tests/annotation-fixtures.ts"],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: "/tmp/folio-annotation-fixtures.mjs",
});
const fixtures = await import("file:///tmp/folio-annotation-fixtures.mjs");
const { qaID } = fixtures;
const file = await fixtures.annotationFile(fixtures.v6());
const item = {
  id: qaID(2),
  hash: "a".repeat(64),
  metadata: { visibleName: "Annotation preview", type: "DocumentType" },
  content: { fileType: "epub", pages: [qaID(3)] },
};
const cardPath = "Annotation QA/Library/Annotation preview.md",
  notePath = `Books/Annotations/${qaID(2)}.md`;
const body = `---\ntype: book\ntitle: Annotation preview\nremarkable-uuid: ${qaID(2)}\nstatus: Finished\nrating: 4.5\nremarkable-page: 2\nremarkable-page-count: 2\nremarkable-progress: 100\ncustom: keep\nfolio-qa: true\n---\n\nMy personal reading notes stay here.\n`;
// CLI unescapes backslash-n inside JS; reconstruct strings from character codes.
const literal = (value) =>
  `String.fromCharCode(${Array.from(value)
    .map((c) => c.charCodeAt(0))
    .join(",")})`;
evaluate(
  `app.setting.close();for(const path of ['Annotation QA','Annotation QA/Library'])if(!app.vault.getAbstractFileByPath(path))await app.vault.createFolder(path);const path=${JSON.stringify(cardPath)},old=app.vault.getAbstractFileByPath(path);if(old){if(app.metadataCache.getFileCache(old)?.frontmatter?.['folio-qa']!==true)throw new Error('Refuse non-QA file');await app.vault.modify(old,${literal(body)});}else await app.vault.create(path,${literal(body)});return true;`,
);
// Remove only this harness's obsolete, unreleased JSON-comment fixture from the test vault.
evaluate(
  `const note=app.vault.getAbstractFileByPath(${JSON.stringify(notePath)});if(note){const text=await app.vault.read(note);if(text.includes('<!-- folio-state ')&&app.metadataCache.getFileCache(note)?.frontmatter?.['remarkable-uuid']===${JSON.stringify(qaID(2))})await app.vault.trash(note,true);}return true;`,
);
await new Promise((r) => setTimeout(r, 350));
const snapshot = {
  signature: "d".repeat(64),
  unchanged: false,
  files: [{ ...file, bytes: Array.from(file.bytes) }],
};
const setup = `const p=app.plugins.plugins.folio;const item=${JSON.stringify(item)};const snapshot=${JSON.stringify(snapshot)};snapshot.files.forEach(f=>f.bytes=new Uint8Array(f.bytes));const card=app.vault.getAbstractFileByPath(${JSON.stringify(cardPath)});`;
check(
  evaluate(
    `${setup}const result=await p.remarkable.annotations.sync(item,card,async()=>snapshot);return result==='updated';`,
  ),
  "Actual native importer writes highlights, typed text and handwriting SVG",
);
await new Promise((r) => setTimeout(r, 350));
check(
  evaluate(
    `const f=app.vault.getAbstractFileByPath(${JSON.stringify(cardPath)});const text=await app.vault.read(f);const props=app.metadataCache.getFileCache(f).frontmatter;return text.slice(text.indexOf('My personal'))==='My personal reading notes stay here.'+String.fromCharCode(10)&&props.status==='Finished'&&props.rating===4.5&&props.custom==='keep'&&props['remarkable-annotations'].includes(${JSON.stringify(qaID(2))});`,
  ),
  "Personal body, Finished, rating, custom property and 100% snapshot survive import",
);
check(
  evaluate(
    `const f=app.vault.getAbstractFileByPath(${JSON.stringify(notePath)});const text=await app.vault.read(f);const p=app.metadataCache.getFileCache(f).frontmatter;const body=text.slice(text.indexOf('Imported from'));return p['folio-annotation-version']===1&&typeof p['folio-annotation-signature']==='string'&&typeof p['folio-annotation-body-hash']==='string'&&Array.isArray(p['folio-annotation-assets'])&&!body.includes('folio-state')&&!body.includes('bodyHash');`,
  ),
  "Annotation sync fields are separate properties with no JSON service payload in the body",
);
check(
  evaluate(
    `${setup}const f=app.vault.getAbstractFileByPath(${JSON.stringify(notePath)});await app.fileManager.processFrontMatter(f,p=>{p['my-source-field']='keep';});snapshot.signature='e'.repeat(64);await p.remarkable.annotations.sync(item,card,async()=>snapshot);return (await app.vault.read(f)).includes('my-source-field: keep');`,
  ),
  "Atomic source body/properties update preserves user-defined source properties",
);
check(
  evaluate(
    `${setup}const f=app.vault.getAbstractFileByPath(${JSON.stringify(notePath)});const before=f.stat.mtime;const result=await p.remarkable.annotations.sync(item,card,async(_pages,signature)=>({signature,unchanged:true,files:[]}));return result==='unchanged'&&f.stat.mtime===before;`,
  ),
  "Unchanged annotation refresh preserves actual source-note mtime",
);
check(
  evaluate(
    `${setup}const f=app.vault.getAbstractFileByPath(${JSON.stringify(notePath)});const original=await app.vault.read(f);await app.vault.modify(f,original.replace('### Page 1','### Edited by owner'));let rejected=false;try{await p.remarkable.annotations.sync(item,card,async()=>snapshot);}catch{rejected=true;}const kept=(await app.vault.read(f)).includes('Edited by owner');await app.vault.modify(f,original);return rejected&&kept;`,
  ),
  "Actual local imported-block edit is reported as conflict and stays untouched",
);
evaluate(
  `const p=app.plugins.plugins.folio;p.settings.libraryFolder='Annotation QA/Library';await p.saveData(p.settings);return true;`,
);
cli("plugin:reload", "id=folio");
cli("command", "id=folio:open-library");
await new Promise((r) => setTimeout(r, 350));
check(
  evaluate(
    `const cell=[...document.querySelectorAll('.folio-cell')].find(e=>e.textContent.includes('Annotation preview'));const bar=cell.querySelector('[role=progressbar]');const good=bar?.getAttribute('aria-valuenow')==='100'&&cell.textContent.includes('Finished')&&cell.textContent.includes('Position · 100%');cell.click();return good;`,
  ),
  "Gallery shows device progress in Reel bar while retaining Finished status",
);
await new Promise((r) => setTimeout(r, 350));
check(
  evaluate(
    `return document.querySelector('.folio-reading-position')?.textContent.includes('page 2 of 2')&&document.querySelector('.folio-reading-position [role=progressbar]')?.getAttribute('aria-valuenow')==='100';`,
  ),
  "Detail shows exact source page/count and independent percentage",
);
evaluate(
  `[...document.querySelectorAll('.folio-facet-tab')].find(e=>e.textContent==='Annotations').click();return true;`,
);
await new Promise((r) => setTimeout(r, 500));
check(
  evaluate(
    `const panel=document.querySelector('.folio-annotations');return panel.textContent.includes('A synthetic highlighted idea.')&&panel.textContent.includes('My typed reflection.')&&!!panel.querySelector('img');`,
  ),
  "Annotations tab renders imported quotes, typed note and local SVG",
);
check(
  evaluate(
    `const panel=document.querySelector('.folio-annotations');return !panel.textContent.includes('folio-state')&&panel.textContent.includes(${JSON.stringify(qaID(3))});`,
  ),
  "Source page identity is visible and internal checksum comment stays hidden",
);
const screenshot = JSON.parse(
  cli(
    "dev:cdp",
    "method=Page.captureScreenshot",
    'params={"format":"png","captureBeyondViewport":false}',
  ),
);
await writeFile(
  "/tmp/folio-0.5-annotations.png",
  Buffer.from(screenshot.data, "base64"),
);
evaluate(
  `document.querySelector('.folio-annotations img').scrollIntoView({block:'center'});return true;`,
);
await new Promise((r) => setTimeout(r, 250));
const inkScreenshot = JSON.parse(
  cli(
    "dev:cdp",
    "method=Page.captureScreenshot",
    'params={"format":"png","captureBeyondViewport":false}',
  ),
);
await writeFile(
  "/tmp/folio-0.5-ink.png",
  Buffer.from(inkScreenshot.data, "base64"),
);
cli(
  "dev:cdp",
  "method=Emulation.setDeviceMetricsOverride",
  'params={"width":390,"height":844,"deviceScaleFactor":1,"mobile":false}',
);
await new Promise((r) => setTimeout(r, 300));
evaluate(
  `document.querySelector('.folio-annotations').scrollIntoView({block:'start'});return true;`,
);
await new Promise((r) => setTimeout(r, 250));
check(
  evaluate(
    `const panel=document.querySelector('.folio-annotations');return !!panel.querySelector('img')&&document.documentElement.scrollWidth<=innerWidth+1&&panel.getBoundingClientRect().width<=innerWidth;`,
  ),
  "Narrow annotation view keeps local ink and text within the viewport",
);
const mobileScreenshot = JSON.parse(
  cli(
    "dev:cdp",
    "method=Page.captureScreenshot",
    'params={"format":"png","captureBeyondViewport":false}',
  ),
);
await writeFile(
  "/tmp/folio-0.5-mobile-annotations.png",
  Buffer.from(mobileScreenshot.data, "base64"),
);
cli(
  "dev:cdp",
  "method=Emulation.setDeviceMetricsOverride",
  'params={"width":1440,"height":960,"deviceScaleFactor":1,"mobile":false}',
);
await new Promise((r) => setTimeout(r, 200));
evaluate(
  `[...document.querySelectorAll('.folio-detail button')].find(e=>e.textContent==='Open annotations').click();return true;`,
);
check(
  evaluate(
    `return app.workspace.getActiveFile()?.path===${JSON.stringify(notePath)};`,
  ),
  "Open annotations navigates to the exact generated source note",
);
await writeFile(
  "/tmp/folio-annotations-local-checks.json",
  JSON.stringify({ vault: "/tmp/Folio-Test-Vault", checks: results }, null, 2),
);
console.log(
  `${results.length} native annotation/progress Obsidian checks passed`,
);
