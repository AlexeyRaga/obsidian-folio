/** Targeted real-vault tests for cover-only identity and concurrent edits; fixed synthetic target. */
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const cli = (...args) =>
  execFileSync("obsidian", ["vault=Folio-Test-Vault", ...args], {
    encoding: "utf8",
    timeout: 20000,
  }).trim();
assert.equal(
  cli("vault", "info=path").replace(/^\/private\/tmp\//, "/tmp/"),
  "/tmp/Folio-Test-Vault",
);
const evaluate = (code) => {
  const out = cli(
    "eval",
    `code=JSON.stringify((await (async()=>{${code}})())??null)`,
  );
  assert.ok(out.startsWith("=> "), out);
  return JSON.parse(out.slice(3));
};
cli("plugin:reload", "id=jacket");
evaluate(
  `app.plugins.plugins.jacket.settings.libraryFolder="Books/Library";return true;`,
);
const path = "Books/Library/The Glass Orchard.md";
const before = await readFile("/tmp/Folio-Test-Vault/" + path, "utf8");
const candidate = {
  provider: "litres",
  id: "119466",
  url: "https://www.litres.ru/book/sergey-lukyanenko/nochnoy-dozor-119466/",
  title: "Ночной Дозор",
  authors: ["Сергей Лукьяненко"],
  scope: "edition",
  format: "EBook",
  coverUrls: ["https://cdn.litres.ru/pub/c/cover/119466.jpg"],
  fields: {},
};
const result = evaluate(
  `const p=app.plugins.plugins.jacket;const b=p.books().find(b=>b.path===${JSON.stringify(path)});const snapshot=JSON.parse(JSON.stringify(b.properties));await p.metadata.apply(${JSON.stringify(candidate)},[],snapshot,b,${JSON.stringify(candidate.coverUrls[0])});const f=app.vault.getAbstractFileByPath(b.path);let state;await app.fileManager.processFrontMatter(f,v=>{state=JSON.parse(JSON.stringify(v));});return {before:snapshot,after:state};`,
);
for (const key of [
  "title",
  "author",
  "status",
  "rating",
  "remarkable-uuid",
  "remarkable-progress",
  "metadata-provider",
  "metadata-url",
  "litres-edition-id",
])
  assert.deepEqual(result.after[key], result.before[key], key);
assert.equal(result.after["cover-source"], "litres");
assert.equal(result.after["cover-edition"], "119466");
assert.ok(result.after.cover.startsWith("[[Books/Covers/folio-"));
const after = await readFile("/tmp/Folio-Test-Vault/" + path, "utf8");
const body = (s) => s.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
assert.equal(body(before), body(after));
console.log(
  "PASS Cover-only apply preserves book identity, manual fields and note body",
);
const conflict = evaluate(
  `const p=app.plugins.plugins.jacket;const b=p.books().find(b=>b.path===${JSON.stringify(path)});const snapshot=JSON.parse(JSON.stringify(b.properties));const f=app.vault.getAbstractFileByPath(b.path);await app.fileManager.processFrontMatter(f,v=>{v.title='Concurrent manual edit';});let rejected=false;try{await p.metadata.apply(${JSON.stringify(candidate)},[{key:'title',before:snapshot.title,after:'Provider title',selected:true},{key:'series',before:snapshot.series,after:'Provider series',selected:true}],snapshot,b);}catch(e){rejected=e.message.includes('changed after preview');}let state;await app.fileManager.processFrontMatter(f,v=>{state={title:v.title,series:v.series};v.title=snapshot.title;});return {rejected,state,before:snapshot};`,
);
assert.ok(conflict.rejected);
assert.equal(conflict.state.title, "Concurrent manual edit");
assert.deepEqual(conflict.state.series, conflict.before.series);
console.log(
  "PASS Concurrent edit aborts the whole metadata write before any field is replaced",
);
console.log("2 targeted real Obsidian metadata write checks passed");
