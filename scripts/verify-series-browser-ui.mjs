/** Native acceptance harness: isolated synthetic vault only, no network or note writes. */
import { execFileSync } from "node:child_process";
const code = `
if(app.vault.adapter.getBasePath()!=="/tmp/Folio-Test-Vault")throw Error('Wrong vault');
const p=app.plugins.plugins.folio;
if(p.remarkable.running||p.dialogs.size||p.seriesBrowsers.size)throw Error('Busy');
const original={books:p.books,seriesBooks:p.catalog.seriesBooks,catalogDialog:p.catalogDialog};
const results=[];const check=(c,n)=>{if(!c)throw Error(n);results.push(n);};
const book={path:'Synthetic/one.md',title:'Synthetic book',author:['Writer'],genre:[],lists:[],liked:false,properties:{'litres-edition-id':'1',series:[{name:'Synthetic cycle',position:1}]}};
const candidate=id=>({provider:'litres',id,url:'https://www.litres.ru/book/writer/title-'+id+'/',title:'Book '+id,authors:['Writer'],scope:'edition',coverUrls:[],fields:{series:[{name:'Synthetic cycle',position:Number(id)}]}});
let chosen,hydrated;
try{
 p.books=()=>[book];
 p.catalog.seriesBooks=async id=>{check(id==='42','Saved series identity used');return{series:{name:'Synthetic cycle'},items:[candidate('1'),candidate('2')],more:false};};
 p.catalogDialog=(_existing,_cover,closed,candidate,loaded)=>{chosen=candidate;hydrated=loaded;closed();};
 p.browseSeries(book,'Synthetic cycle','litres:42');
 await new Promise(r=>setTimeout(r,30));
 const m=[...p.seriesBrowsers][0];
 check(!!m,'Series browser opens');
 check(!m.contentEl.textContent.includes('In library')&&!m.contentEl.textContent.includes('Book 1'),'Owned catalog identity hidden');
 check([...m.contentEl.querySelectorAll('button')].filter(b=>b.textContent==='Add book').length===1,'Only missing catalog edition has Add book');
 const add=[...m.contentEl.querySelectorAll('button')].find(b=>b.textContent==='Add book');add.click();
 check(chosen.id==='2'&&hydrated===false,'Add opens existing catalog flow with detail hydration required');
 p.books=()=>[book,{...book,path:'Synthetic/two.md',properties:{'litres-edition-id':'2'}}];
 check(!!m.metadataChange,'Metadata-cache listener registered');
 for(const refresh of m.refreshRows)refresh();
 check(!m.contentEl.querySelector('.folio-series-result'),'Newly owned book disappears after delayed metadata-cache publication');
 await m.load('42');
 check(!m.contentEl.querySelector('.folio-series-result'),'All-owned series has no book rows');
 check(m.contentEl.textContent.includes('No more books in this series'),'All-owned series explains empty result');
 check(m.contentEl.querySelector('input[aria-label="Series name"]'),'Manual series search available');
 check(m.contentEl.querySelector('select[aria-label="Series catalog"]'),'Provider choice available');
 m.close();check(!p.seriesBrowsers.size&&!m.metadataChange&&!m.refreshRows.size,'Dialog lifecycle and metadata listener cleaned up');
 return{checks:results,realNoteWrites:0};
}finally{for(const m of [...p.seriesBrowsers])m.close();p.books=original.books;p.catalog.seriesBooks=original.seriesBooks;p.catalogDialog=original.catalogDialog;}
`;
const out = execFileSync(
  "obsidian",
  [
    "vault=Folio-Test-Vault",
    "eval",
    `code=JSON.stringify(await(async()=>{${code}})())`,
  ],
  { encoding: "utf8", timeout: 20000 },
).trim();
console.log(out);
if (!out.startsWith("=> ")) process.exitCode = 1;
