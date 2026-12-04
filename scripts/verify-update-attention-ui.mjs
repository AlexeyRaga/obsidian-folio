/** Optional isolated native check. Requires a prepared vault with a cover image and a created update queue. */
import { execFileSync } from "node:child_process";
const code = `
const p=app.plugins.plugins.jacket;if(!["/tmp/Folio-Test-Vault","/private/tmp/Folio-Test-Vault"].includes(app.vault.adapter.getBasePath()))throw Error('Wrong vault');if(p.remarkable.running||p.coverBatch?.busy||p.dialogs.size||p.localCoverDialogs.size)throw Error('Busy');
const image=app.vault.getFiles().find(f=>/\\.(png|jpg|webp)$/i.test(f.path)&&f.stat.size>0);if(!image)throw Error('Image fixture unavailable');
const books=[0,1].map(i=>({path:'Synthetic/attention-'+i+'.md',title:'Synthetic attention '+i,author:['Synthetic Author'],genre:[],lists:[],liked:false,properties:{type:'book',title:'Synthetic attention '+i,author:['Synthetic Author'],published:'2020',description:'Complete',cover:image.path,'litres-edition-id':String(i+1),'metadata-url':'https://www.litres.ru/book/example/book-'+(i+1)+'/',...(i?{series:'Cycle A','position-in-series':4}:{})}}));
const results=[];const check=(c,n)=>{if(!c)throw Error(n);results.push(n);};let calls=0,writes=0,reviewCandidate;
const client={details:async c=>{calls++;return {...c,fields:c.id==='2'?{series:[{name:'Cycle A',position:4},{name:'Collection'}]}:{}};}};
const m=new p.coverBatch.constructor(app,books,client,{apply:async()=>{writes++;throw Error('Unexpected write');}},()=>books,(book,done,candidate)=>{reviewCandidate=candidate;p.catalogDialog(undefined,false,done,candidate);},()=>{});
try{
 m.open();check(m.filter==='needs-attention','Attention is default');check(m.filteredRows().length===1,'Complete cards hidden, legacy series visible');
 check(![...m.contentEl.querySelectorAll('button')].find(b=>b.textContent==='Update all').disabled,'Update all remains enabled');
 await m.search(books.length,true);check(calls===2,'Update all checks hidden complete cards too');check(writes===0,'Protected metadata never automatically replaced');check(m.filter==='needs-attention'&&m.page===0,'Completion returns to first attention page');
 check(m.filteredRows().length===1&&m.rows[1].metadataReview,'Series replacement retained for review');check(m.contentEl.textContent.includes('Available changes: Series and book numbers'),'Specific changes explained');
 [...m.contentEl.querySelectorAll('button')].find(b=>b.textContent==='Review').click();check(Array.isArray(reviewCandidate?.fields.series),'Review receives fetched edition');
 const dialog=[...p.dialogs][0];check(dialog.contentEl.textContent.includes('Cycle A · Book 4')&&dialog.contentEl.textContent.includes('Collection')&&!dialog.contentEl.textContent.includes('Find books'),'Review opens preview directly');dialog.close();
 return{version:p.manifest.version,checks:results,noteWrites:writes};
}finally{m.close();for(const dialog of [...p.dialogs])dialog.close();}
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
