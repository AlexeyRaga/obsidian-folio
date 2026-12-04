/** Explicit live-provider acceptance check. Unit tests use fixtures instead. Fixed synthetic vault only. */
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const cli = (...a) =>
  execFileSync("obsidian", ["vault=Folio-Test-Vault", ...a], {
    encoding: "utf8",
    timeout: 15000,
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
const poll = async (code, pred) => {
  for (let i = 0; i < 90; i++) {
    const v = evaluate(code);
    if (pred(v)) return v;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(
    "Timed out: " +
      code +
      "\n" +
      cli("dev:dom", "selector=.jacket-catalog-modal", "text"),
  );
};
const click = (label) =>
  evaluate(
    `const b=[...document.querySelectorAll('.jacket-catalog-modal button')].find(b=>b.textContent===${JSON.stringify(label)});if(!b||b.disabled)throw new Error('Missing/enabled button: '+${JSON.stringify(label)});b.click();return true;`,
  );
const close = () =>
  evaluate(
    `[...document.querySelectorAll('.jacket-catalog-modal .modal-header-button')].forEach(e=>e.click());return true;`,
  );
const start = () => {
  close();
  cli("command", "id=jacket:add-book");
};
const search = (query, provider) =>
  evaluate(
    `const p=document.querySelector('select[aria-label="Book catalog"]');p.value=${JSON.stringify(provider)};p.dispatchEvent(new Event('change'));const q=document.querySelector('input[aria-label="Catalog query"]');q.value=${JSON.stringify(query)};q.dispatchEvent(new Event('input'));document.querySelector('.jacket-catalog-search').dispatchEvent(new Event('submit',{cancelable:true}));return true;`,
  );
const screenshot = async (path) => {
  await evaluate(
    "await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return true;",
  );
  const result = JSON.parse(
    cli(
      "dev:cdp",
      "method=Page.captureScreenshot",
      'params={"format":"png","captureBeyondViewport":false}',
    ),
  );
  await writeFile(path, Buffer.from(result.data, "base64"));
};
const results = [];
const check = (condition, label) => {
  assert.ok(condition, label);
  results.push(label);
  console.log("PASS " + label);
};
close();
if (
  evaluate(
    'return !!app.vault.getAbstractFileByPath("Books/Library/Pride and Prejudice - openlibrary-OL50444320M.md");',
  )
)
  cli(
    "delete",
    "path=Books/Library/Pride and Prejudice - openlibrary-OL50444320M.md",
  );
cli("dev:errors", "clear");
cli("plugin:reload", "id=jacket");
cli("dev:debug", "on");
start();
search("Pride and Prejudice Jane Austen", "openlibrary");
await poll(
  'return document.querySelectorAll(".jacket-catalog-result").length;',
  (n) => n > 0,
);
evaluate(
  'const row=[...document.querySelectorAll(".jacket-catalog-result")].find(e=>e.textContent.includes("OL66554W"));row.querySelector("button").click();return true;',
);
await poll(
  'return [...document.querySelectorAll(".jacket-catalog-result")].some(e=>e.textContent.includes("OL50444320M"));',
  Boolean,
);
check(true, "Real English work exposes selectable editions");
evaluate(
  'const row=[...document.querySelectorAll(".jacket-catalog-result")].find(e=>e.textContent.includes("OL50444320M"));row.querySelector("button").click();return true;',
);
await poll(
  'return !!document.querySelector(".jacket-metadata-preview");',
  Boolean,
);
await poll(
  'return [...document.querySelectorAll(".jacket-catalog-modal button")].some(e=>e.textContent==="Add book"&&!e.disabled);',
  Boolean,
);
check(
  evaluate('return !!document.querySelector(".jacket-preview-poster img");'),
  "Real edition cover preview loads",
);
await screenshot("/tmp/jacket-metadata-preview.png");
click("Add book");
await poll('return !document.querySelector(".jacket-catalog-modal");', Boolean);
const notePath = await poll(
  'return app.vault.getMarkdownFiles().find(f=>app.metadataCache.getFileCache(f)?.frontmatter?.["openlibrary-edition-id"]==="OL50444320M")?.path;',
  Boolean,
);
const countBefore = evaluate(
  'return app.vault.getMarkdownFiles().filter(f=>f.path.startsWith("Books/Library/")).length;',
);
const cover = evaluate(
  `return app.metadataCache.getCache(${JSON.stringify(notePath)}).frontmatter.cover;`,
);
check(
  typeof cover === "string" && cover.startsWith("[[Books/Covers/folio-"),
  "Cover saved as a local image wikilink",
);
const localCover = await readFile(
  "/tmp/Folio-Test-Vault/" + cover.slice(2, -2),
);
check(
  localCover.length > 1000,
  "Downloaded cover exists independently of catalog connection",
);
// Existing card update must retain manual title, body, unknown values and source position.
evaluate(
  `const f=app.vault.getAbstractFileByPath(${JSON.stringify(notePath)});await app.fileManager.processFrontMatter(f,p=>{p.title='My manual title';p.language='ru';p.status='Finished';p.rating=4.5;p['remarkable-progress']=100;p['remarkable-page-count']=21;p['custom-field']='Keep';});await app.vault.append(f,'Personal note: preserve this and [[A Map of Rain]].'+String.fromCharCode(10));return true;`,
);
await poll(
  `return app.metadataCache.getCache(${JSON.stringify(notePath)}).frontmatter.title;`,
  (s) => s === "My manual title",
);
const before = await readFile("/tmp/Folio-Test-Vault/" + notePath, "utf8");
cli("command", "id=jacket:open-library");
evaluate(
  'const c=[...document.querySelectorAll(".jacket-cell")].find(e=>e.textContent.includes("My manual title"));c.click();return true;',
);
await poll(
  'return document.querySelector(".jacket-my-notes")?.textContent.includes("Personal note: preserve");',
  Boolean,
);
check(true, "My notes renders personal Markdown in detail");
evaluate(
  'const b=[...document.querySelectorAll(".jacket-detail button")].find(e=>e.textContent==="Update metadata");b.click();return true;',
);
search("Ночной Дозор Сергей Лукьяненко", "litres");
await poll(
  'return document.querySelectorAll(".jacket-catalog-result").length;',
  (n) => n > 0,
);
evaluate(
  'const row=[...document.querySelectorAll(".jacket-catalog-result")].find(e=>e.textContent.includes("119466"));row.querySelector("button").click();return true;',
);
await poll(
  'return document.querySelector(".jacket-metadata-preview")?.textContent.includes("Дозоры");',
  Boolean,
);
check(
  evaluate(
    'return ![...document.querySelectorAll("input")].find(e=>e.getAttribute("aria-label")==="Use Title").checked;',
  ),
  "Manual title replacement defaults off",
);
check(
  evaluate(
    'return ![...document.querySelectorAll("input")].find(e=>e.getAttribute("aria-label")==="Use selected catalog cover").checked;',
  ),
  "Manual/existing cover replacement defaults off",
);
check(
  evaluate(
    'return document.querySelector(".jacket-metadata-preview").textContent.includes("Volume / position in series");',
  ),
  "Real Russian series exposes its volume separately",
);
await screenshot("/tmp/jacket-metadata-update.png");
cli(
  "dev:cdp",
  "method=Emulation.setDeviceMetricsOverride",
  'params={"width":390,"height":844,"deviceScaleFactor":1,"mobile":true}',
);
try {
  await evaluate(
    "await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return true;",
  );
  check(
    evaluate(
      'const m=document.querySelector(".jacket-catalog-modal");return m.scrollWidth<=m.clientWidth+1;',
    ),
    "Metadata preview fits a 390 px viewport",
  );
  await screenshot("/tmp/jacket-catalog-mobile-preview.png");
} finally {
  cli("dev:cdp", "method=Emulation.clearDeviceMetricsOverride");
}

click("Apply selected changes");
await poll('return !document.querySelector(".jacket-catalog-modal");', Boolean);
await poll(
  `return app.metadataCache.getCache(${JSON.stringify(notePath)}).frontmatter.series;`,
  (s) => s === "Дозоры",
);
const fm = evaluate(
  `return app.metadataCache.getCache(${JSON.stringify(notePath)}).frontmatter;`,
);
check(
  fm.title === "My manual title" &&
    fm.language === "ru" &&
    fm.status === "Finished" &&
    fm.rating === 4.5 &&
    fm["custom-field"] === "Keep" &&
    fm["remarkable-page-count"] === 21 &&
    fm.cover === cover,
  "Existing-card update preserves manual and device fields",
);
check(
  evaluate(
    'return app.vault.getMarkdownFiles().filter(f=>f.path.startsWith("Books/Library/")).length;',
  ) === countBefore,
  "Update metadata creates no duplicate book note",
);
const after = await readFile("/tmp/Folio-Test-Vault/" + notePath, "utf8");
const body = (s) => s.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
check(
  body(before) === body(after),
  "Metadata enrichment preserves personal body byte for byte",
);
// Test retry guard without a second network request, using the same already-verified edition.
const duplicate = evaluate(
  `const p=app.plugins.plugins.jacket;const found=await p.catalog.search('openlibrary','9780141439518');const work=found.find(c=>c.id==='OL66554W');const page=await p.catalog.editions(work);const c=page.items.find(c=>c.id==='OL50444320M');try{await p.metadata.apply(c,[],{});return false;}catch(e){return e.message.includes('already');}`,
);
check(duplicate, "Repeat add of selected edition is rejected");
check(
  cli("dev:errors").includes("No errors captured"),
  "No captured runtime errors",
);
await writeFile(
  "/tmp/jacket-catalog-ui-results.json",
  JSON.stringify({ checks: results, notePath }, null, 2),
);
console.log(`${results.length} live-provider integration checks passed`);
