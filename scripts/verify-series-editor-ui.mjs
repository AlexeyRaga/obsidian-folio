/** Optional native test against the isolated vault; save adapter is in-memory only. */
import { execFileSync } from "node:child_process";
const code = `
if(!["/tmp/Folio-Test-Vault","/private/tmp/Folio-Test-Vault"].includes(app.vault.adapter.getBasePath()))throw Error('Wrong vault');
const p=app.plugins.plugins.jacket;if(p.remarkable.running||p.coverBatch?.busy||p.localCoverDialogs.size||p.seriesDialogs.size)throw Error('Busy');
await p.open();const v=app.workspace.getLeavesOfType('jacket-library')[0].view;
const previous=v.selected;const oldScroll=v.scroller?.scrollTop??0;const catalogCount=p.dialogs.size;const results=[];const check=(c,n)=>{if(!c)throw Error(n);results.push(n);};let saved;
try{
 v.selected=p.books()[0].path;v.render();
 check(!!v.contentEl.querySelector('[aria-label="Open note"]'),'Visible Open note retained');
 v.contentEl.querySelector('[aria-label="More actions"]').click();
 const items=[...document.querySelectorAll('.menu-item')];
 for(const title of ['Open note','Open note in new tab','Edit series…','Copy link'])check(items.some(e=>e.textContent.trim()===title),'Menu contains '+title);
 items.find(e=>e.textContent.trim()==='Edit series…').click();
 const m=[...p.seriesDialogs][0];check(!!m,'Series editor opens from menu');
 m.edit={save:async entries=>{saved=structuredClone(entries);}};
 m.names=['Synthetic cycle','Synthetic collection'];m.entries=[];m.onOpen();
 check(m.contentEl.textContent.includes('No series assigned.'),'Empty series state');
 const click=text=>[...m.contentEl.querySelectorAll('button')].find(e=>e.textContent===text).click();
 click('Add series');
 const fill=(label,value)=>{const e=m.contentEl.querySelector('[aria-label="'+label+'"]');e.value=value;e.dispatchEvent(new Event('input'));};
 fill('Series name 1','Synthetic cycle');fill('Book number 1','not-a-number');click('Save');
 check(!saved&&m.contentEl.textContent.includes('Book number must'),'Invalid number does not save');
 fill('Book number 1','4');click('Add series');fill('Series name 2','Synthetic collection');
 check(m.contentEl.querySelectorAll('datalist option').length===2,'Existing-series suggestions available');
 click('Remove');check(m.contentEl.querySelectorAll('.jacket-series-editor-row').length===1,'Remove series row');
 fill('Series name 1','Synthetic collection');fill('Book number 1','');
 click('Save');await Promise.resolve();await Promise.resolve();
 check(JSON.stringify(saved)===JSON.stringify([{name:'Synthetic collection'}]),'Optional number saves clean structured list through in-memory adapter');
 check(!p.seriesDialogs.size,'Editor closes after save');check(p.dialogs.size===catalogCount,'Existing catalog dialog preserved');
 return{version:p.manifest.version,checks:results,realNoteWrites:0};
}finally{for(const m of [...p.seriesDialogs])m.close();v.selected=previous;v.render();if(v.scroller)v.scroller.scrollTop=oldScroll;}
`;
const o = execFileSync(
  "obsidian",
  [
    "vault=Folio-Test-Vault",
    "eval",
    `code=JSON.stringify(await(async()=>{${code}})())`,
  ],
  { encoding: "utf8", timeout: 20000 },
).trim();
console.log(o);
if (!o.startsWith("=> ")) process.exit(1);
