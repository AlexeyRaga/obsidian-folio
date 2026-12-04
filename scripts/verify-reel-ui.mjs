/** Real Obsidian visual/interaction QA of Reel-derived Jacket components. Fixed test vault only. */
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const cli = (...args) =>
  execFileSync("obsidian", ["vault=Folio-Test-Vault", ...args], {
    encoding: "utf8",
    timeout: 15000,
    maxBuffer: 8 * 1024 * 1024,
  }).trim();
assert.equal(
  cli("vault", "info=path").replace(/^\/private\/tmp\//, "/tmp/"),
  "/tmp/Folio-Test-Vault",
);
const evaluate = (code) => {
  const out = cli(
    "eval",
    `code=JSON.stringify((await(async()=>{${code}})())??null)`,
  );
  assert.ok(out.startsWith("=> "), out);
  return JSON.parse(out.slice(3));
};
const settle = () =>
  evaluate(
    "await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return true;",
  );
const screenshot = async (name) => {
  settle();
  const result = JSON.parse(
    cli(
      "dev:cdp",
      "method=Page.captureScreenshot",
      'params={"format":"png","captureBeyondViewport":false}',
    ),
  );
  await writeFile(
    `/tmp/jacket-0.3-${name}.png`,
    Buffer.from(result.data, "base64"),
  );
};
const click = (label) =>
  evaluate(
    `const b=[...document.querySelectorAll('button')].find(e=>e.getAttribute('aria-label')===${JSON.stringify(label)}||e.textContent===${JSON.stringify(label)});if(!b)throw new Error('Missing control '+${JSON.stringify(label)});b.click();return true;`,
  );
const poll = async (code, pred = Boolean) => {
  for (let i = 0; i < 50; i++) {
    const v = evaluate(code);
    if (pred(v)) return v;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error("Timed out: " + code);
};
const results = [];
const check = (pass, label) => {
  assert.ok(pass, label);
  results.push(label);
  console.log("PASS " + label);
};
evaluate(
  'const p=app.plugins.plugins.jacket;p.settings.libraryFolder="Visual/Library";p.settings.libraryLayout="grid";p.settings.librarySort="title";p.settings.librarySortFlip=false;await p.saveData(p.settings);return true;',
);
cli("plugin:reload", "id=jacket");
cli("command", "id=jacket:open-library");
cli("dev:debug", "on");
cli("dev:errors", "clear");
cli(
  "dev:cdp",
  "method=Emulation.setDeviceMetricsOverride",
  'params={"width":1440,"height":960,"deviceScaleFactor":1,"mobile":false}',
);
settle();
await poll(
  'return document.querySelectorAll(".jacket-cell").length;',
  (n) => n >= 10,
);
const total = evaluate(
  'return document.querySelectorAll(".jacket-cell").length;',
);
check(
  evaluate(
    'const s=document.querySelector(".jacket-side");return getComputedStyle(s).display==="flex"&&Math.abs(s.getBoundingClientRect().width-212)<2;',
  ),
  "Reel desktop sidebar is 212 px and visible",
);
check(
  evaluate(
    'return [...document.querySelectorAll(".jacket-tabs button")].map(e=>e.textContent).join("|")==="Library|Reading|To read|Finished|Paused|Abandoned";',
  ),
  "Sidebar contains functional book sections, without dormant film features",
);
check(
  evaluate(
    'return [...document.querySelectorAll(".jacket-cell-poster img")].every(i=>i.complete&&i.naturalWidth>0);',
  ),
  "All public catalog covers render locally",
);
const toolbarAligned = () =>
  evaluate(
    'const bar=document.querySelector(".jacket-filterbar");const controls=[...bar.children].filter(e=>e.getBoundingClientRect().width);const centers=controls.map(e=>{const r=e.getBoundingClientRect();return r.y+r.height/2});return Math.max(...centers)-Math.min(...centers)<0.5&&controls.every(e=>Math.abs(e.getBoundingClientRect().height-30)<0.5);',
  );
check(toolbarAligned(), "Toolbar chips and layout buttons share one 30 px row");
await screenshot("gallery");
click("Reading");
check(
  evaluate(
    'return [...document.querySelectorAll(".jacket-cell")].every(c=>c.textContent.includes("Reading"));',
  ),
  "Sidebar Reading scopes the library",
);
click("Library");
click("Filters");
click("Filter status: Reading");
click("Filter status: Finished");
click("Done");
check(
  evaluate(
    'return [...document.querySelectorAll(".jacket-cell")].every(c=>c.textContent.includes("Reading")||c.textContent.includes("Finished"));',
  ),
  "Filter sheet supports multiple statuses",
);
check(
  evaluate(
    'return document.querySelectorAll(".jacket-filterbar .jacket-chip.is-active").length===2;',
  ),
  "Only active filters appear as removable toolbar chips",
);
check(toolbarAligned(), "Toolbar stays aligned with active filters");
click("Filters");
await screenshot("filters");
click("Clear filters");
click("Done");
check(
  evaluate('return document.querySelectorAll(".jacket-cell").length;') === total,
  "Clear filters restores the full library",
);
click("Dense");
check(toolbarAligned(), "Toolbar stays aligned after changing layout");
check(
  evaluate(
    'return document.querySelector(".jacket-gridwrap").classList.contains("is-dense")&&getComputedStyle(document.querySelector(".jacket-cell-caption")).display==="none";',
  ),
  "Dense mode uses the original compact cover treatment",
);
await screenshot("dense");
click("List");
check(
  evaluate(
    'return document.querySelectorAll(".jacket-list .jacket-row").length;',
  ) === total,
  "List mode renders every book as a cover row",
);
await screenshot("list");
evaluate('document.querySelector(".jacket-sort-btn").click();return true;');
settle();
evaluate(
  '[...document.querySelectorAll(".menu-item-title")].find(e=>e.textContent==="Highest rated").closest(".menu-item").click();return true;',
);
check(
  evaluate("return app.plugins.plugins.jacket.settings.librarySort;") ===
    "rating",
  "Sort menu remembers the selected sort",
);
cli("plugin:reload", "id=jacket");
cli("command", "id=jacket:open-library");
check(
  evaluate(
    'return !!document.querySelector(".jacket-list")&&document.querySelector(".jacket-sort-btn").textContent.includes("Highest rated");',
  ),
  "Layout and sort survive plugin reload",
);
settle();
evaluate(
  'document.querySelector(".jacket-view-body").scrollTop=100;[...document.querySelectorAll(".jacket-cell")].find(e=>e.textContent.includes("Dune")).click();return true;',
);
settle();
check(
  evaluate(
    'return getComputedStyle(document.querySelector(".jacket-hero")).flexDirection==="row"&&document.querySelector(".jacket-hero-poster img").complete;',
  ),
  "Detail uses the Reel desktop hero with a local cover",
);
await poll(
  'return document.querySelector(".jacket-my-notes")?.textContent.includes("invented commentary");',
);
check(
  evaluate(
    'return [...document.querySelectorAll(".jacket-detail-controls button")].length===5;',
  ),
  "Your entry offers five direct reading statuses",
);
await screenshot("detail");
click("Annotations");
check(
  evaluate(
    'return document.querySelector(".jacket-my-notes").hidden&&!document.querySelector(".jacket-annotations").hidden;',
  ),
  "Content tabs switch between personal notes and annotations",
);
click("My notes");
evaluate(
  'document.querySelector(".jacket-back").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));return true;',
);
settle();
check(
  evaluate(
    'return !document.querySelector(".jacket-detail")&&document.querySelector(".jacket-view-body").scrollTop===100;',
  ),
  "Escape restores the library and its scroll position",
);
click("Covers");
cli(
  "dev:cdp",
  "method=Emulation.setDeviceMetricsOverride",
  'params={"width":390,"height":844,"deviceScaleFactor":1,"mobile":true}',
);
settle();
check(
  evaluate(
    'const v=document.querySelector(".jacket-view");return getComputedStyle(document.querySelector(".jacket-side")).display==="none"&&v.scrollWidth<=v.clientWidth+1;',
  ),
  "Narrow layout hides the sidebar without horizontal overflow",
);
check(
  evaluate(
    'const e=document.querySelector(".jacket-search-input");return e.getBoundingClientRect().height>0&&getComputedStyle(e).visibility==="visible";',
  ),
  "Library search remains visible and usable on a narrow pane",
);
check(
  evaluate(
    'const e=document.querySelector(".jacket-search-input");e.value="Bram Stoker";e.dispatchEvent(new Event("input"));return document.querySelectorAll(".jacket-cell").length===1;',
  ),
  "Narrow library search filters books",
);
click("Clear search");
check(
  evaluate(
    'const controls=[...document.querySelector(".jacket-filterbar").children];const r=controls.map(e=>e.getBoundingClientRect());return Math.max(...r.map(x=>x.y+x.height/2))-Math.min(...r.map(x=>x.y+x.height/2))<0.5&&r.every(x=>Math.abs(x.height-44)<0.5);',
  ),
  "Mobile toolbar retains a common center and 44 px targets",
);
await screenshot("mobile-gallery");
evaluate(
  '[...document.querySelectorAll(".jacket-cell")].find(e=>e.textContent.includes("Dune")).click();return true;',
);
settle();
check(
  evaluate(
    'const v=document.querySelector(".jacket-view");const m=document.querySelector(".jacket-view-body");return v.scrollWidth<=v.clientWidth+1&&m.scrollWidth<=m.clientWidth+1;',
  ),
  "Narrow detail has no horizontal overflow",
);
await screenshot("mobile-detail");
cli("dev:cdp", "method=Emulation.clearDeviceMetricsOverride");
cli(
  "dev:cdp",
  "method=Emulation.setDeviceMetricsOverride",
  'params={"width":1440,"height":960,"deviceScaleFactor":1,"mobile":false}',
);
settle();
const dark = evaluate('return document.body.classList.contains("theme-dark");');
cli("command", "id=theme:toggle-light-dark");
settle();
check(
  evaluate('return document.body.classList.contains("theme-dark");') !== dark,
  "Reel-derived components inherit the host light/dark theme",
);
await screenshot("light-detail");
cli("command", "id=theme:toggle-light-dark");
settle();
click("Add book");
await screenshot("add");
evaluate(
  'document.querySelector(".jacket-catalog-modal .modal-header-button")?.click();return true;',
);
check(
  cli("dev:errors").includes("No errors captured"),
  "No captured runtime errors in visual interaction checks",
);
evaluate(
  'const p=app.plugins.plugins.jacket;p.settings.libraryLayout="grid";p.settings.librarySort="title";p.settings.librarySortFlip=false;await p.saveData(p.settings);return true;',
);
cli("plugin:reload", "id=jacket");
cli("command", "id=jacket:open-library");
settle();
await screenshot("gallery");
await writeFile(
  "/tmp/jacket-0.3-ui-results.json",
  JSON.stringify({ checks: results, total }, null, 2),
);
console.log(`${results.length} Reel UI checks passed`);
