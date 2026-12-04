/** Optional native acceptance; refuses every vault except the synthetic test vault. */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const cli = (...args) =>
  execFileSync("obsidian", ["vault=Folio-Test-Vault", ...args], {
    encoding: "utf8",
    timeout: 15000,
  }).trim();
assert.equal(
  cli("vault", "info=path").replace(/^\/private\/tmp\//, "/tmp/"),
  "/tmp/Folio-Test-Vault",
);
const evaluate = (code) => {
  const output = cli(
    "eval",
    `code=JSON.stringify(await(async()=>{${code}})())`,
  );
  assert.ok(output.startsWith("=> "), output);
  return JSON.parse(output.slice(3));
};
const folder = "/tmp/Folio-Test-Vault/Series QA";
await mkdir(folder, { recursive: true });
for (const [name, fields] of [
  [
    "Volume ten",
    {
      series: "Fixture cycle",
      author: ["Fixture Author"],
      "position-in-series": 10,
    },
  ],
  [
    "Volume two",
    {
      series: "Fixture cycle",
      author: ["Fixture Author"],
      "position-in-series": 2,
    },
  ],
  ["Unknown volume", { series: "Fixture cycle", author: ["Fixture Author"] }],
  [
    "Other author",
    {
      series: "Fixture cycle",
      author: ["Another Author"],
      "position-in-series": 1,
    },
  ],
  ["Standalone", {}],
]) {
  const properties = {
    type: "book",
    title: name,
    status: "To read",
    ...fields,
  };
  await writeFile(
    `${folder}/${name}.md`,
    `---\n${Object.entries(properties)
      .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
      .join("\n")}\n---\n\nSynthetic series fixture.\n`,
  );
}
evaluate(
  'const p=app.plugins.plugins.folio;p.settings.libraryFolder="Series QA";p.settings.libraryGroupSeries=false;await p.open();return true;',
);
let indexed = false;
for (let i = 0; i < 30; i++) {
  if (evaluate("return app.plugins.plugins.folio.books().length;") === 5) {
    indexed = true;
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
}
assert.ok(indexed, "Synthetic notes indexed");
const checks = evaluate(`
const p=app.plugins.plugins.folio;
const view=app.workspace.getLeavesOfType('folio-library')[0].view;
view.render();
const root=view.contentEl;
view.groupSeries=false;view.collapsedSeries.clear();view.selected=undefined;view.layout="grid";view.query={search:"",statuses:[],genres:[],lists:[],liked:false,sort:"title"};view.render();
const results=[];
const check=(value,label)=>{if(!value)throw new Error(label);results.push(label);};
root.querySelector('.folio-group-series').click();
check(p.settings.libraryGroupSeries===true, 'Grouping preference enabled');
check(root.querySelectorAll('.folio-series-group').length===3, 'Same-name authors separate and No series exists');
const target=[...root.querySelectorAll('.folio-series-group')].find(s=>s.querySelector('.folio-series-author')?.textContent==='Fixture Author');
check([...target.querySelectorAll('.folio-cell-title')].map(e=>e.textContent).join('|')==='Volume two|Volume ten|Unknown volume', 'Numeric volume order and unknown last');
const toggle=target.querySelector('.folio-series-toggle');
toggle.click();check(target.querySelector('.folio-series-books').hidden && toggle.getAttribute('aria-expanded')==='false','Collapse accessible');
view.paintResults();
const collapsed=[...root.querySelectorAll('.folio-series-group')].find(s=>s.querySelector('.folio-series-author')?.textContent==='Fixture Author');
check(collapsed.querySelector('.folio-series-books').hidden,'Collapse survives redraw');
collapsed.querySelector('.folio-series-toggle').click();
check(collapsed.querySelectorAll('.folio-cell').length===3,'Expand renders cards once');
for(const layout of ['dense','list','grid']){view.layout=layout;view.paintResults();check(root.querySelectorAll('.folio-cell').length===5,'Cards retained in '+layout);}
view.query.search='Volume two';view.paintResults();check(root.querySelectorAll('.folio-cell').length===1 && root.querySelectorAll('.folio-series-group').length===1,'Search narrows groups');
view.query.search='';view.paintResults();
root.querySelector('.folio-cell').click();check(!!root.querySelector('.folio-detail') && !!root.querySelector('[aria-label="Open note"]'),'Detail and Open note retained');
root.querySelector('.folio-back').click();check(root.querySelectorAll('.folio-series-group').length===3,'Library return retains grouping');
root.querySelector('.folio-group-series').click();check(!root.querySelector('.folio-series-group') && root.querySelectorAll('.folio-cell').length===5,'Ungroup restores flat library');
return results;
`);
console.log(checks.map((x) => `PASS ${x}`).join("\n"));
