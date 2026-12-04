/** Synthetic in-memory native UI acceptance; requires the isolated Folio-Test-Vault. */
import { execFileSync } from "node:child_process";
const code = `
if(!["/tmp/Folio-Test-Vault","/private/tmp/Folio-Test-Vault"].includes(app.vault.adapter.getBasePath()))throw Error("Wrong vault");
const p=app.plugins.plugins.jacket;
if(p.remarkable.running||p.coverBatch?.busy||p.dialogs.size||p.localCoverDialogs.size)throw Error("Busy");
const v=app.workspace.getLeavesOfType('jacket-library')[0].view;
const fields=['plugin','query','selected','layout','groupSeries','collapsedSeries','scroll','sortFlip'];
const saved=Object.fromEntries(fields.map(k=>[k,v[k]]));
const results=[];const check=(c,n)=>{if(!c)throw Error(n);results.push(n);};
const fixtures=[['A',2,1],['B',1,2]].map(([title,a,b])=>({path:'Synthetic/'+title+'.md',title,author:['Synthetic Author'],genre:[],lists:[],liked:false,status:'To read',properties:{type:'book',title,series:[{name:'Cycle A',position:a},{name:'Cycle B',position:b}]}}));
let opened;
try {
 v.plugin={settings:{libraryFolder:'Synthetic'},books:()=>fixtures,cover:(el)=>el.createDiv({text:'Synthetic cover'}),openNote:async(path)=>{opened=path;},update:async()=>{},catalogDialog:()=>{},chooseLocalCover:()=>{},batchCovers:()=>{},saveViewPreferences:async()=>{}};
 v.query={search:'',statuses:[],genres:[],lists:[],liked:false,sort:'title'};v.selected=undefined;v.layout='grid';v.groupSeries=true;v.collapsedSeries=new Set();v.render();
 const root=v.contentEl;
 check(root.querySelectorAll('.jacket-series-group').length===2,'Two independent shelves');
 const groups=[...root.querySelectorAll('.jacket-series-group')];
 check([...groups[0].querySelectorAll('.jacket-cell-title')].map(e=>e.textContent).join()==='B,A','Cycle A position order');
 check([...groups[1].querySelectorAll('.jacket-cell-title')].map(e=>e.textContent).join()==='A,B','Cycle B position order');
 check(root.querySelector('.jacket-summary').textContent.includes('2 books'),'Unique library count');
 for(const layout of ['list','dense','grid']){v.layout=layout;v.paintResults();check(root.querySelectorAll('.jacket-cell').length===4,'Multiple memberships in '+layout);}
 v.query.search='Cycle B';v.paintResults();check(root.querySelectorAll('.jacket-cell').length===4,'Search includes secondary series');
 v.query.statuses=['Finished'];v.paintResults();check(root.querySelectorAll('.jacket-cell').length===0,'Status filter retains no hidden matches');
 v.query.statuses=[];v.query.search='';v.paintResults();root.querySelector('.jacket-cell').click();
 check(root.querySelector('.jacket-hero-sub').textContent.includes('Cycle A · Book 1') && root.querySelector('.jacket-hero-sub').textContent.includes('Cycle B · Book 2'),'Detail shows independent series positions');
 root.querySelector('[aria-label="Open note"]').click();check(opened==='Synthetic/B.md','Open note targets exact local note');
} finally {for(const[k,value] of Object.entries(saved))v[k]=value;v.render();}
p.catalogDialog();const m=[...p.dialogs][0];
try {m.preview({provider:'litres',id:'119466',url:'https://www.litres.ru/book/sergey-lukyanenko/nochnoy-dozor-119466/',title:'Synthetic book',authors:['Synthetic Author'],scope:'edition',format:'EBook',coverUrls:[],fields:{title:'Synthetic book',series:[{name:'Cycle A',position:4},{name:'Collection'}]}});const body=m.contentEl.textContent;check(body.includes('Cycle A · Book 4')&&body.includes('Collection')&&!body.includes('[object Object]'),'Readable structured metadata preview');}finally{m.close();}
return {version:p.manifest.version,checks:results,noteWrites:0};
`;
const output = execFileSync(
  "obsidian",
  [
    "vault=Folio-Test-Vault",
    "eval",
    `code=JSON.stringify(await(async()=>{${code}})())`,
  ],
  { encoding: "utf8", timeout: 20000 },
).trim();
console.log(output);
if (!output.startsWith("=> ")) process.exit(1);
