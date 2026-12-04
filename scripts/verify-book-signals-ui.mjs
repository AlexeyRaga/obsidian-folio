/** Native UI acceptance, fixed isolated vault only; all books are synthetic and in memory. */
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
const cli = (...args) =>
  execFileSync("obsidian", ["vault=Folio-Test-Vault", ...args], {
    encoding: "utf8",
    timeout: 15000,
  }).trim();
assert.equal(
  cli("vault", "info=path").replace(/^\/private\/tmp\//, "/tmp/"),
  "/tmp/Folio-Test-Vault",
  "Only the isolated vault is permitted",
);
const evaluate = (code) => {
  const out = cli(
    "eval",
    `code=JSON.stringify((await (async()=>{${code}})())??null)`,
  );
  assert.ok(out.startsWith("=> "), out);
  return JSON.parse(out.slice(3));
};
cli("command", "id=folio:open-library");
evaluate(`
const p=app.plugins.plugins.folio;
if(p.settings.remarkable.rootFolder) throw new Error('Test vault must have no source account configured');
const v=app.workspace.getLeavesOfType('folio-library')[0].view;
if(p.__signalTest) throw new Error('An earlier signal test needs cleanup');
p.__signalTest={books:p.books,connected:p.readerConnected,healthy:p.readerSyncHealthy,selected:v.selected,query:structuredClone(v.query),layout:v.layout,group:v.groupSeries,scroll:v.scroller?.scrollTop??0};
p.books=()=>['present','absent','unknown'].map((state,i)=>({path:'Synthetic-'+state+'.md',title:'Signal '+state,author:['Synthetic Author'],genre:[],lists:[],status:'To read',rating:3.5,liked:true,properties:{type:'book',...(i<2?{'remarkable-uuid':'00000000-0000-4000-8000-00000000000'+i,'remarkable-present':i===0,'remarkable-presence-stale':false}:{}),'litres-edition-id':'119466','catalog-rating':{provider:'litres',id:'119466',scope:'edition',url:'https://www.litres.ru/book/sergey-lukyanenko/nochnoy-dozor-119466/',value:4.7,scale:5,count:2349}}}));
p.readerConnected=()=>true;p.readerSyncHealthy=()=>true;
v.selected=undefined;v.query={search:'',statuses:[],genres:[],lists:[],sort:'title',liked:false};v.layout='grid';v.groupSeries=false;v.render();return true;
`);
try {
  assert.deepEqual(
    evaluate(
      `return {cards:document.querySelectorAll('.folio-cell').length,badges:document.querySelectorAll('.folio-reader-presence[aria-label="On reader"]').length,ratings:document.querySelectorAll('.folio-cell-poster .folio-cover-rating.is-litres').length,personal:[...document.querySelectorAll('.folio-cover-rating.is-personal')].every(e=>e.textContent==='3.5')};`,
    ),
    { cards: 3, badges: 1, ratings: 3, personal: true },
  );
  const filter = evaluate(`
    document.querySelector('.folio-filter-btn').click();
    document.querySelector('[aria-label="Filter reader: Not on reader"]').click();
    const absent=document.querySelectorAll('.folio-cell').length;
    document.querySelector('[aria-label="Filter reader: On reader"]').click();
    const present=document.querySelectorAll('.folio-cell').length;
    [...document.querySelectorAll('.folio-filter-sheet button')].find(b=>b.textContent==='Clear filters').click();
    const all=document.querySelectorAll('.folio-cell').length;
    [...document.querySelectorAll('.folio-filter-sheet button')].find(b=>b.textContent==='Done').click();
    return {absent,present,all};`);
  assert.deepEqual(filter, { absent: 2, present: 1, all: 3 });
  for (const state of ["present", "absent", "unknown"]) {
    const label = {
      present: "On reader",
      absent: "Not on reader",
      unknown: "Not on reader",
    }[state];
    const facts = evaluate(
      `const v=app.workspace.getLeavesOfType('folio-library')[0].view;v.openBook('Synthetic-${state}.md');return document.querySelector('.folio-detail .folio-catalog-rating')?.parentElement.textContent;`,
    );
    assert.ok(facts.includes(label), facts);
    assert.ok(facts.includes("Your rating 3.5 / 5"), facts);
    assert.ok(facts.includes("Litres 4.7 / 5"), facts);
  }
  const stale = evaluate(
    `const p=app.plugins.plugins.folio;p.readerSyncHealthy=()=>false;const v=app.workspace.getLeavesOfType('folio-library')[0].view;v.openBook('Synthetic-present.md');return document.querySelector('.folio-reader-state')?.textContent;`,
  );
  assert.equal(stale, "On reader");
  evaluate(
    `const p=app.plugins.plugins.folio;p.readerSyncHealthy=()=>true;const v=app.workspace.getLeavesOfType('folio-library')[0].view;v.selected=undefined;v.render();return true;`,
  );
  const positions = evaluate(`
    const p=app.plugins.plugins.folio,base=p.books;
    p.books=()=>base().map((b,i)=>({...b,status:['Reading','Paused','Finished'][i],properties:{...b.properties,'remarkable-page':2,'remarkable-page-count':5,'remarkable-progress':25}}));
    const v=app.workspace.getLeavesOfType('folio-library')[0].view;v.selected=undefined;v.render();
    const result={positions:document.querySelectorAll('.folio-cell-position').length,bars:document.querySelectorAll('.folio-cell-progress').length,statusIcons:document.querySelectorAll('.folio-cell-status-icon').length};
    v.openBook('Synthetic-present.md');result.readingDetail=!!document.querySelector('.folio-reading-position');
    v.openBook('Synthetic-unknown.md');result.finishedDetail=!!document.querySelector('.folio-reading-position');
    p.books=base;v.selected=undefined;v.render();return result;`);
  assert.deepEqual(positions, {
    positions: 2,
    bars: 2,
    statusIcons: 3,
    readingDetail: true,
    finishedDetail: false,
  });
  const shot = JSON.parse(
    cli(
      "dev:cdp",
      "method=Page.captureScreenshot",
      'params={"format":"png","captureBeyondViewport":false}',
    ),
  );
  await writeFile(
    "/tmp/folio-book-signals-gallery.png",
    Buffer.from(shot.data, "base64"),
  );
  console.log(
    "PASS isolated gallery/detail: presence states, personal/provider ratings, last-known presence; screenshot /tmp/folio-book-signals-gallery.png",
  );
} finally {
  evaluate(
    `const p=app.plugins.plugins.folio;const saved=p.__signalTest;if(saved){p.books=saved.books;p.readerConnected=saved.connected;p.readerSyncHealthy=saved.healthy;const v=app.workspace.getLeavesOfType('folio-library')[0].view;v.filterSheet?.close();v.selected=saved.selected;v.query=saved.query;v.layout=saved.layout;v.groupSeries=saved.group;v.render();if(v.scroller)v.scroller.scrollTop=saved.scroll;delete p.__signalTest;}return true;`,
  );
}
