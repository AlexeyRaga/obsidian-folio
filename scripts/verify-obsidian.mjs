/** Integration verification against the real Obsidian APIs and DOM, synthetic vault only. */
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const vault = "/tmp/Folio-Test-Vault";
const cli = (...args) =>
  execFileSync("obsidian", ["vault=Folio-Test-Vault", ...args], {
    encoding: "utf8",
    timeout: 15000,
  }).trim();
assert.equal(
  cli("vault", "info=path").replace(/^\/private\/tmp\//, "/tmp/"),
  vault,
  "Refuse to run against any other vault",
);
const evaluate = (code) => {
  const output = cli(
    "eval",
    `code=JSON.stringify((await (async()=>{${code}})())??null)`,
  );
  assert.ok(output.startsWith("=> "), output);
  return JSON.parse(output.slice(3));
};
const check = (condition, label) => {
  assert.ok(condition, label);
  results.push(label);
  console.log("PASS " + label);
};
const results = [];
const poll = async (code, predicate) => {
  for (let i = 0; i < 50; i++) {
    const value = evaluate(code);
    if (predicate(value)) return value;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error("Timed out: " + code);
};
const click = (label) =>
  evaluate(
    `const b=[...document.querySelectorAll('.jacket-view button')].find(b=>b.textContent===${JSON.stringify(label)});if(!b)throw new Error('Button missing');b.click();return true;`,
  );
const search = (value) =>
  evaluate(
    `const e=document.querySelector('.jacket-search-input');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input'));return document.querySelectorAll('.jacket-cell').length;`,
  );
const select = (label, value) =>
  evaluate(`
 if(${JSON.stringify(label)}==='Sort books'){
 document.querySelector('.jacket-sort-btn').click();await Promise.race([new Promise(r=>requestAnimationFrame(r)),new Promise(r=>setTimeout(r,250))]);
 [...document.querySelectorAll('.menu-item-title')].find(e=>e.textContent===${JSON.stringify({ title: "Title", author: "Author", rating: "Highest rated" }[value] ?? value)}).closest('.menu-item').click();
 }else if(document.querySelector('.jacket-detail-controls')){
 [...document.querySelectorAll('.jacket-detail-controls button')].find(e=>e.textContent===${JSON.stringify(value)}).click();
 }else{
 document.querySelector('.jacket-filter-btn').click();
 const group=${JSON.stringify(label === "Reading status" ? "status" : label)};
 const text=${JSON.stringify(value || (label === "Reading status" ? "All statuses" : `All ${label}`))};
 [...document.querySelectorAll('.jacket-filter-sheet button')].find(e=>e.getAttribute('aria-label')==='Filter '+group+': '+text).click();
 [...document.querySelectorAll('.jacket-filter-sheet button')].find(e=>e.textContent==='Done').click();
 }return true;
`);
evaluate(
  'const p=app.plugins.plugins.jacket;p.settings.libraryFolder="Books/Library";p.settings.libraryLayout="grid";p.settings.librarySort="title";p.settings.librarySortFlip=false;await p.saveData(p.settings);return true;',
);
cli("plugin:reload", "id=jacket");
cli("command", "id=jacket:open-library");
await poll(
  'return document.querySelectorAll(".jacket-cell").length;',
  (n) => n >= 6,
);
const libraryCount = evaluate(
  'return document.querySelectorAll(".jacket-cell").length;',
);
check(search("ПРИМЕРОВА") === 1, "Cyrillic author search");
check(search("North Coast") === 1, "Series search");
search("");
select("Reading status", "Paused");
check(
  evaluate('return document.querySelectorAll(".jacket-cell").length;') === 1,
  "Status filter",
);
select("Reading status", "");
select("genres", "Essays");
check(
  evaluate('return document.querySelectorAll(".jacket-cell").length;') === 2,
  "Genre filter",
);
select("genres", "");
click("Liked");
check(
  evaluate('return document.querySelectorAll(".jacket-cell").length;') === 1,
  "Liked filter",
);
click("Liked");
select("Sort books", "rating");
check(
  evaluate(
    'return document.querySelector(".jacket-cell-title").textContent;',
  ) === "Северный архив",
  "Highest rated sort",
);
select("Sort books", "title");
cli("dev:screenshot", "path=/tmp/jacket-gallery.png");
const notePath = "Books/Library/The Glass Orchard.md";
const fullPath = vault + "/" + notePath;
const before = await readFile(fullPath, "utf8");
const body = (s) => s.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
evaluate(
  'Array.from(document.querySelectorAll(".jacket-cell")).find(e=>e.textContent.includes("The Glass Orchard")).click();return true;',
);
check(
  evaluate(
    'return document.querySelector(".jacket-detail-controls button[aria-pressed=true]").textContent;',
  ) === "Reading",
  "100% position does not finish a book",
);
await poll(
  'return document.querySelector(".jacket-my-notes")?.textContent.includes("Synthetic test note");',
  Boolean,
);
check(true, "My notes renders the card body");
await poll(
  'return document.querySelector(".jacket-annotations")?.textContent.includes("navigation fixture");',
  Boolean,
);
check(true, "Annotations render from the separate linked note");
select("Reading status", "Finished");
await poll(
  'return app.metadataCache.getCache("Books/Library/The Glass Orchard.md")?.frontmatter?.status;',
  (s) => s === "Finished",
);
check(
  evaluate(
    'return document.querySelector(".jacket-detail-controls button[aria-pressed=true]").textContent;',
  ) === "Finished",
  "Finished persists and detail confirms current status",
);
evaluate(
  'const star=document.querySelectorAll(".jacket-star")[3];const r=star.getBoundingClientRect();star.dispatchEvent(new MouseEvent("click",{clientX:r.left+r.width*0.25,bubbles:true}));return true;',
);
await poll(
  'return app.metadataCache.getCache("Books/Library/The Glass Orchard.md")?.frontmatter?.rating;',
  (s) => s === 3.5,
);
check(true, "Left half of fourth star persists 3.5 rating");
const after = await readFile(fullPath, "utf8");
check(
  body(before) === body(after),
  "Real frontmatter API preserves note body byte for byte",
);
check(
  evaluate(
    'const p=app.metadataCache.getCache("Books/Library/The Glass Orchard.md").frontmatter;return p["custom-field"]==="Keep me"&&p["remarkable-progress"]===100&&p["catalog-pages"]===320&&p.lists[0]==="Test collection";',
  ),
  "Unknown fields, lists and snapshot survive writes",
);
cli("dev:screenshot", "path=/tmp/jacket-detail.png");
click("Open note");
await poll(
  "return app.workspace.getActiveFile()?.path;",
  (p) => p === notePath,
);
check(true, "Open note opens the exact Markdown file");
// Simulate a normal note-property edit through Obsidian's own frontmatter API.
evaluate(
  'const f=app.vault.getAbstractFileByPath("Books/Library/The Glass Orchard.md");await app.fileManager.processFrontMatter(f,p=>{p.status="Paused";});return true;',
);
await poll(
  'return app.metadataCache.getCache("Books/Library/The Glass Orchard.md")?.frontmatter?.status;',
  (s) => s === "Paused",
);
cli("command", "id=jacket:open-library");
await poll(
  'return document.querySelector(".jacket-detail-controls button[aria-pressed=true]")?.textContent;',
  (s) => s === "Paused",
);
check(true, "Return from edited note refreshes detail");
click("Open annotations");
await poll(
  "return app.workspace.getActiveFile()?.path;",
  (p) => p === "Books/Annotations/Synthetic source.md",
);
check(true, "Open annotations resolves the linked source note");
cli("command", "id=jacket:open-library");
click("Library");
await poll(
  'return document.querySelectorAll(".jacket-cell").length;',
  (n) => n === libraryCount,
);
// Re-run after a restart: ratings and status come from Markdown, not plugin memory.
cli("plugin:reload", "id=jacket");
cli("command", "id=jacket:open-library");
check(
  evaluate(
    'return [...document.querySelectorAll(".jacket-cell")].find(e=>e.textContent.includes("The Glass Orchard")).textContent.includes("Paused");',
  ),
  "Status survives plugin reload",
);
check(
  cli("dev:errors").includes("No errors captured"),
  "No captured runtime errors",
);
await writeFile(
  "/tmp/jacket-ui-results.json",
  JSON.stringify({ vault, checks: results }, null, 2),
);
console.log(`${results.length} real Obsidian integration checks passed`);

if (process.argv.includes("--remarkable"))
  await import("./verify-remarkable-local.mjs");

if (process.argv.includes("--annotations"))
  await import("./verify-annotations-local.mjs");

if (process.argv.includes("--folder-settings")) {
  const { verifyFolderSettings } = await import("./verify-folder-settings.mjs");
  await verifyFolderSettings(evaluate);
}
