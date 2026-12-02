const {Plugin, Notice, parseYaml, PluginSettingTab, Setting} = require('obsidian');
const LIBRARY='Books/Library', COVERS='Books/Covers', SOURCE='remarkable-tagged-sync';
const ROOT='3d906987-6611-4471-ac9c-111ee746fbf0';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function fmOf(text){const m=/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);return m ? parseYaml(m[1])||{} : {};}
function ancestry(item,byId){
  const parents=[],seen=new Set([item.id]);let id=item.parent;
  while(id){if(id==='trash'||seen.has(id))return null;seen.add(id);const p=byId.get(id);if(!p)return null;parents.unshift(p);id=p.parent;}
  return parents;
}
function selectBooks(items,root){
  const byId=new Map(items.map(i=>[i.id,i]));
  if(!byId.has(root))throw new Error('Папка Books не найдена; существующие карточки сохранены.');
  return items.filter(i=>i.type==='DocumentType'&&['epub','pdf'].includes(i.fileType))
    .map(item=>({item,parents:ancestry(item,byId)})).filter(x=>x.parents&&x.parents.some(p=>p.id===root));
}
function fieldsFor(item,content,parents){
  const meta=content.documentMetadata||{};
  const tags=[...new Set([...parents.flatMap(p=>p.tags||[]),...(item.tags||[]),...(content.tags||[])]
    .map(t=>typeof t==='string'?t:t?.name).filter(Boolean))].sort();
  return {
    title:typeof meta.title==='string'&&meta.title.trim()?meta.title.trim():item.visibleName,
    author:Array.isArray(meta.authors)?meta.authors.filter(a=>typeof a==='string'&&a.trim()):[],
    'remarkable-uuid':item.id,'remarkable-name':item.visibleName,
    'remarkable-folder':parents.map(p=>p.visibleName).join('/'),'remarkable-tags':tags,'remarkable-format':item.fileType
  };
}
function xml(t){return String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));}
function coverSvg(title,authors,seed){
  let hue=0;for(const c of seed)hue=(hue*31+c.charCodeAt(0))>>>0;
  const lines=[];let line='';
  for(const word of title.split(/\s+/)){if((line+' '+word).trim().length>22&&line){lines.push(line);line=word;}else line=(line+' '+word).trim();}
  if(line)lines.push(line);const visible=lines.slice(0,8);if(lines.length>8)visible[7]+='...';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="hsl(${hue%360},30%,24%)"/><rect x="24" y="24" width="352" height="552" fill="none" stroke="#e9dcc1" opacity="0.5"/><text x="48" y="76" fill="#e9dcc1" font-family="sans-serif" font-size="12">КНИЖНАЯ БИБЛИОТЕКА</text><g fill="#fff7e8" font-family="serif" font-size="29">${visible.map((v,i)=>`<text x="48" y="${150+i*39}">${xml(v)}</text>`).join('')}</g><text x="48" y="530" fill="#e9dcc1" font-family="sans-serif" font-size="15">${xml(authors.join(', ').slice(0,38))}</text><text x="48" y="556" fill="#e9dcc1" opacity="0.6" font-family="sans-serif" font-size="10">ТЕКСТОВАЯ ОБЛОЖКА</text></svg>`;
}
function newCard(fields){
  const d=new Date(),date=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const fm={type:'book',date,tags:['book'],'ai-first':true,...fields,cover:'',rating:null,lists:[],sources:[]};
  return `---\n${Object.entries(fm).map(([k,v])=>`${k}: ${JSON.stringify(v)}`).join('\n')}\n---\n> [!info]- For future agent\n> Book catalog entry from reMarkable metadata. Document UUID is the stable identity; the full book is not stored in this vault. Reading history and personal ratings are maintained by the owner.\n\n## Мои впечатления\n\n## Reading Journey\n\n## Заметки и цитаты\n`;
}
const PROGRESS_START='<!-- remarkable-progress:start -->',PROGRESS_END='<!-- remarkable-progress:end -->';
const ANNOTATIONS_START='<!-- remarkable-notes:start -->',ANNOTATIONS_END='<!-- remarkable-notes:end -->';
function dayOf(value){
  const date=typeof value==='string'&&/^\d+$/.test(value)?new Date(Number(value)):new Date(value);
  const d=Number.isFinite(date.getTime())&&date.getFullYear()>=2000&&date.getTime()<=Date.now()+86400000?date:new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function pageOrder(content){return content.cPages?.pages?content.cPages.pages.filter(p=>p.deleted===undefined).map(p=>p.id):content.pages||[];}
function progressFor(content,metadata){
  const pages=pageOrder(content),total=pages.length||content.pageCount;
  let index=content.cPages?.lastOpened?.value?pages.indexOf(content.cPages.lastOpened.value):-1;
  if(index<0)index=Number.isInteger(metadata.lastOpenedPage)?metadata.lastOpenedPage:content.lastOpenedPage;
  if(!Number.isInteger(total)||total<1||!Number.isInteger(index)||index<0||index>=total)return null;
  return {index,page:index+1,total,percent:total===1?0:Math.round(index/(total-1)*1000)/10,date:dayOf(metadata.lastOpened),lastOpened:metadata.lastOpened||null};
}
function replaceManaged(text,start,end,body,heading){
  const a=text.indexOf(start),b=text.indexOf(end);
  if(a>=0||b>=0){
    if(a<0||b<a||text.indexOf(start,a+start.length)>=0||text.indexOf(end,b+end.length)>=0)throw new Error('Повреждены маркеры автоматического блока; запись сохранена без изменений.');
    return text.slice(0,a)+start+'\n'+body+'\n'+end+text.slice(b+end.length);
  }
  const block=start+'\n'+body+'\n'+end;
  const escaped=heading.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const match=new RegExp(`^## ${escaped}\\s*$`,'m').exec(text);
  if(!match)return text.trimEnd()+`\n\n## ${heading}\n\n${block}\n`;
  const rest=text.slice(match.index+match[0].length),next=/^#{1,2} /m.exec(rest);
  const pos=next?match.index+match[0].length+next.index:text.length;
  return text.slice(0,pos).trimEnd()+'\n\n'+block+'\n\n'+text.slice(pos);
}
function manualTerminal(text){
  const a=text.indexOf(PROGRESS_START),b=text.indexOf(PROGRESS_END);
  const own=a>=0&&b>a?text.slice(0,a)+text.slice(b+PROGRESS_END.length):text;
  const entries=[...own.matchAll(/^\s*(?:-\s*)?(\d{4}-\d{2}-\d{2}):\s*(Started|Finished|Abandoned)\s*$/gm)]
    .map((m,i)=>({date:m[1],action:m[2],i})).sort((x,y)=>x.date.localeCompare(y.date)||x.i-y.i);
  return ['Finished','Abandoned'].includes(entries.at(-1)?.action);
}
function progressBody(progress,text){
  if(manualTerminal(text))return '> [!info]- Прогресс reMarkable\n> Позиция доступна в свойствах карточки. Статус, отмеченный вручную, сохранён.';
  if(!progress||progress.index===0)return '> [!info]- Прогресс reMarkable\n> На reMarkable пока нет позиции дальше первой страницы.';
  // Bookshelf 0.21.3 accepts integer percentages; keep precise value in frontmatter.
  return `> [!info]- Прогресс reMarkable\n> - ${progress.date}: ${Math.floor(progress.percent)}%\n>\n> Страница ${progress.page} из ${progress.total}.`;
}
function typedText(scene){
  const text=typeof scene.text==='function'?scene.text():null;
  if(!text?.items)return '';
  // Expand text runs, then order characters by their CRDT left/right constraints.
  const chars=[];const key=id=>`${id?.authorId||0}:${id?.counter||0}`;
  for(const item of text.items){
    const value=typeof item.value==='string'?item.value:'';
    const letters=[...value];
    if(!letters.length){chars.push({...item,char:''});continue;}
    letters.forEach((char,i)=>chars.push({itemId:{authorId:item.itemId.authorId,counter:item.itemId.counter+i},leftId:i?{authorId:item.itemId.authorId,counter:item.itemId.counter+i-1}:item.leftId,rightId:i<letters.length-1?{authorId:item.itemId.authorId,counter:item.itemId.counter+i+1}:item.rightId,char:item.deletedLength?'':char}));
  }
  const byId=new Map(chars.map(c=>[key(c.itemId),c])),edges=new Map(chars.map(c=>[key(c.itemId),new Set()])),degree=new Map(chars.map(c=>[key(c.itemId),0]));
  const edge=(a,b)=>{if(a===b||!edges.has(a)||!edges.has(b)||edges.get(a).has(b))return;edges.get(a).add(b);degree.set(b,degree.get(b)+1);};
  for(const c of chars){edge(key(c.leftId),key(c.itemId));edge(key(c.itemId),key(c.rightId));}
  const ready=[...degree].filter(([,v])=>!v).map(([k])=>k),out=[];
  while(ready.length){ready.sort((a,b)=>byId.get(b).itemId.authorId-byId.get(a).itemId.authorId||byId.get(a).itemId.counter-byId.get(b).itemId.counter);const id=ready.shift();out.push(byId.get(id).char);for(const next of edges.get(id)){degree.set(next,degree.get(next)-1);if(!degree.get(next))ready.push(next);}}
  if(out.length!==chars.length)throw new Error('Не удалось надежно упорядочить печатный текст аннотации.');
  return out.join('').trim();
}
function annotationPage(scene,legacy){
  const quotes=[],strokes=[];
  for(const group of legacy||[]){const text=group.map(h=>h.text||'').join(' ').trim();if(text)quotes.push(text);}
  const layers=typeof scene?.layers==='function'?scene.layers():scene?.layers||[];
  function walk(layer){if(layer.visible===false)return;for(const item of layer.items||[]){if(item.kind==='glyph'&&item.glyph?.text?.trim())quotes.push(item.glyph.text.trim());else if(item.kind==='line')strokes.push(item.line);else if(item.kind==='layer')walk(item.layer);}strokes.push(...layer.strokes||[],...layer.lines||[]);}
  layers.forEach(walk);
  return {quotes:[...new Set(quotes)],text:scene?typedText(scene):'',strokes};
}
function inkSvg(strokes){
  const lines=strokes.filter(s=>![6,8,19].includes(s.tool??s.pen??s.brushType)).map(s=>({s,points:(s.points||[]).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))})).filter(x=>x.points.length);
  if(!lines.length)return null;
  const bounds=lines.reduce((b,line)=>line.points.reduce((b,p)=>({minX:Math.min(b.minX,p.x),maxX:Math.max(b.maxX,p.x),minY:Math.min(b.minY,p.y),maxY:Math.max(b.maxY,p.y)}),b),{minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity});
  const minX=bounds.minX-25,minY=bounds.minY-25,width=bounds.maxX-minX+25,height=bounds.maxY-minY+25;
  const palette={0:'#151515',1:'#909090',2:'#ffffff',3:'#fbe728',4:'#4eaa44',5:'#ff99bb',6:'#4e69c9',7:'#b33e39'};
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${Math.max(width,50)} ${Math.max(height,50)}"><rect x="${minX}" y="${minY}" width="${Math.max(width,50)}" height="${Math.max(height,50)}" fill="#fbfbf7"/>${lines.map(({s,points})=>{const tool=s.tool??s.pen??s.brushType,highlight=[5,18,23].includes(tool),w=Math.min(highlight?90:24,Math.max(1,s.width||s.thicknessScale*2||points[0].width/(sceneVersion(s)===6?4:1)||2));return `<polyline points="${points.map(p=>`${p.x},${p.y}`).join(' ')}" fill="none" stroke="${palette[s.color]||'#151515'}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${highlight?0.4:1}"/>`;}).join('')}</svg>`;
}
function sceneVersion(stroke){return 'thicknessScale' in stroke?6:5;}
function quoteLines(text){return text.replace(/</g,'&lt;').split(/\r?\n/).map(line=>'> '+line).join('\n');}
module.exports=class RemarkableBookCatalog extends Plugin{
  async onload(){
    this.settings=Object.assign({rootFolderId:ROOT,includeTags:[],autoSync:false,intervalHours:6,lastSync:null,managed:{},syncProgress:true,syncAnnotations:true,annotationState:{}},await this.loadData());
    this.running=false;
    this.app.workspace.onLayoutReady(()=>{this.installCalloutReader();this.installProgressLabels();});
    this.registerInterval(window.setInterval(()=>this.installCalloutReader(),5000));
    this.addCommand({id:'sync-catalog',name:'Обновить библиотеку из reMarkable (без файлов книг)',callback:()=>this.syncCatalog(true)});
    this.addSettingTab(new CatalogSettings(this.app,this));
    this.registerInterval(window.setInterval(()=>{
      if(this.settings.autoSync&&(!this.settings.lastSync||Date.now()-Date.parse(this.settings.lastSync)>this.settings.intervalHours*3600000))void this.syncCatalog(false);
    },60000));
  }
  installProgressLabels(){
    const original=new Map(),hints=new Set();
    const setText=(element,text)=>{
      if(!element||element.textContent===text)return;
      if(!original.has(element))original.set(element,element.textContent);
      element.textContent=text;
    };
    const update=()=>{
      for(const form of document.querySelectorAll('[class*="bookshelf--reading-journey-form-module--readingJourneyForm--"]')){
        setText(form.querySelector('[class*="--add--"] button'),'Add');
        const start=form.querySelector('label[class*="--startLabel--"]');
        const end=form.querySelector('label[class*="--endLabel--"]');
        if(start&&end){
          setText(start,'From');setText(end,'To');
          if(!form.querySelector('[data-remarkable-position-hint]')){
            const hint=document.createElement('small');hint.dataset.remarkablePositionHint='true';
            hint.textContent='Enter a page number (e.g. 120) or a percentage (e.g. 45%).';
            hint.style.cssText='grid-column:1 / -1;color:var(--text-muted);';
            form.append(hint);hints.add(hint);
          }
        }else form.querySelector('[data-remarkable-position-hint]')?.remove();
      }
    };
    const observer=new MutationObserver(update);
    observer.observe(document.body,{childList:true,subtree:true,characterData:true});update();
    this.register(()=>{observer.disconnect();for(const hint of hints)hint.remove();for(const [element,text]of original)if(element.isConnected)element.textContent=text;});
  }
  installCalloutReader(){
    // Bookshelf 0.21.3 leaves blockquote prefixes on list items. Normalize only
    // our own generated progress entries; do not modify Bookshelf's files.
    const engine=this.app.plugins.plugins.bookshelf?.bookshelf?.bookshelf;
    const note=engine?.books?.find(book=>book.note)?.note;
    if(!note)return;
    const proto=Object.getPrototypeOf(note),original=proto.listItems;
    if(typeof original!=='function'||original.__remarkableCallout)return;
    const wrapped=async function(heading){
      const items=await original.call(this,heading);
      const text=await this.content();
      const a=text.indexOf(PROGRESS_START),b=text.indexOf(PROGRESS_END);
      if(a<0||b<=a)return items;
      const managed=text.slice(a,b);
      const progress=[...managed.matchAll(/^>\s*-\s*(\d{4}-\d{2}-\d{2}: \d+%)\s*$/gm)].map(m=>m[1]);
      const configuredHeading=note.app.plugins.plugins.bookshelf?.settings?.bookNote?.heading||'Reading Journey';
      if(heading!==configuredHeading)return items;
      return [...new Set([...items,...progress])];
    };
    wrapped.__remarkableCallout=true;proto.listItems=wrapped;
    this.register(()=>{if(proto.listItems===wrapped)proto.listItems=original;});
    for(const book of engine.books.filter(book=>book.note.file.path.startsWith(`${LIBRARY}/`)))
      void engine.process(book.note).catch(e=>console.error('Bookshelf callout refresh:',e));
  }
  // Read metadata and separate .rm/.highlights annotation files only. Never PDF/EPUB.
  async withReader(callback){
    const config=JSON.parse(await this.app.vault.adapter.read(`${this.app.vault.configDir}/plugins/${SOURCE}/data.json`));
    if(config.autoSync?.enabled||Object.keys(config.tagFolderMap||{}).length)throw new Error('Отключи автосинхронизацию и маршруты тегов в Tagged Sync.');
    const alreadyLoaded=!!this.app.plugins.plugins[SOURCE];let session;
    try{
      if(!alreadyLoaded)await this.app.plugins.loadPlugin(SOURCE);
      const p=this.app.plugins.plugins[SOURCE];
      if(!p?.cloudTransport?.open||p.data.autoSync?.enabled||Object.keys(p.data.tagFolderMap||{}).length)throw new Error('Облачный клиент изменился или включен импорт файлов.');
      session=await p.cloudTransport.open();
      return await callback(Object.freeze({
        list:()=>session.api.listItems(true),content:item=>session.api.getContent({id:item.id,hash:item.hash}),metadata:item=>session.api.getMetadata(item),
        annotations:async(item,previous)=>{
          const entries=(await session.api.raw.getEntries(item)).entries.filter(e=>e.id.endsWith('.rm')||e.id.includes('.highlights/'));
          const signature=JSON.stringify(entries.map(e=>[e.id,e.hash]).sort((a,b)=>a[0].localeCompare(b[0])));
          if(previous===signature)return {unchanged:true,signature};
          if(entries.some(e=>e.size>16*1024*1024)||entries.reduce((n,e)=>n+e.size,0)>64*1024*1024)throw new Error('Слишком большой объем аннотаций; документ пропущен.');
          return {signature,scenes:entries.some(e=>e.id.endsWith('.rm'))?await session.api.getRmPages(item):new Map(),highlights:entries.some(e=>e.id.includes('.highlights/'))?await session.api.getHighlightPages(item):new Map()};
        }
      }));
    }finally{await session?.close();if(!alreadyLoaded&&this.app.plugins.plugins[SOURCE])await this.app.plugins.unloadPlugin(SOURCE);}
  }
  async syncCatalog(notify=true){
    if(this.running){if(notify)new Notice('Обновление каталога уже идет.');return;}
    this.running=true;
    try{
      if(notify)new Notice('Читаю каталог reMarkable. Файлы книг в vault не сохраняются.');
      const result=await this.withReader(async r=>this.importItems(await r.list(),r.content,r.metadata,r.annotations));
      this.lastResult=result;this.settings.lastSync=new Date().toISOString();await this.saveData(this.settings);
      if(notify||result.created||result.errors.length)new Notice(`Библиотека: ${result.total} книг, новых ${result.created}, ошибок ${result.errors.length}. Без файлов книг в vault.`);
      return result;
    }catch(e){console.error('reMarkable Book Catalog:',e.message);new Notice(`Каталог reMarkable: ${e.message}`);return this.lastResult={error:e.message};}
    finally{this.running=false;}
  }
  async importItems(items,getContent,getMetadata=async()=>({}),getAnnotations=null){
    const books=selectBooks(items,this.settings.rootFolderId);
    for(const path of ['Books',LIBRARY,COVERS])if(!this.app.vault.getAbstractFileByPath(path))await this.app.vault.createFolder(path);
    const cards=new Map();
    for(const file of this.app.vault.getMarkdownFiles().filter(f=>f.path.startsWith(`${LIBRARY}/`))){
      const id=fmOf(await this.app.vault.read(file))['remarkable-uuid'];if(typeof id!=='string')continue;
      if(cards.has(id))throw new Error(`Две карточки с UUID ${id}; автоматическое сопоставление остановлено.`);cards.set(id,file);
    }
    let created=0,updated=0,total=0,progressUpdated=0,annotationBooks=0;const errors=[];
    for(const {item,parents} of books){try{
      const content=await getContent(item),fields=fieldsFor(item,content,parents);
      const filter=this.settings.includeTags||[];
      if(filter.length&&!filter.some(tag=>fields['remarkable-tags'].includes(tag)))continue;
      total++;let file=cards.get(item.id);
      if(!file){
        const name=fields.title.replace(/[\\/:*?"<>|#\[\]^]/g,'-').replace(/\.+$/,'').trim().slice(0,130)||'Книга';
        let path=`${LIBRARY}/${name}.md`;if(this.app.vault.getAbstractFileByPath(path))path=`${LIBRARY}/${name} (${item.id}).md`;
        if(this.app.vault.getAbstractFileByPath(path))throw new Error(`Путь уже занят: ${path}`);
        file=await this.app.vault.create(path,newCard(fields));cards.set(item.id,file);created++;
      }
      const fm=fmOf(await this.app.vault.read(file)),previous=this.settings.managed[item.id]||{},changes={};
      for(const [key,value] of Object.entries(fields)){
        const empty=fm[key]==null||fm[key]===''||Array.isArray(fm[key])&&!fm[key].length;
        // Bibliography belongs to the catalog/user; tablet metadata fills only empty values.
        if((key.startsWith('remarkable-')||empty)&&!same(fm[key],value))changes[key]=value;
      }
      if(!fm.cover){
        const path=`${COVERS}/${item.id}.svg`;
        if(!this.app.vault.getFileByPath(path))await this.app.vault.create(path,coverSvg(fields.title,fields.author,item.id));
        changes.cover=`[[${path}]]`;changes['cover-source']='generated-text';
      }
      if(Object.keys(changes).length){await this.app.fileManager.processFrontMatter(file,data=>Object.assign(data,changes));updated++;}
      if(this.settings.syncProgress){
        try{
          const progress=progressFor(content,await getMetadata(item));
          if(progress){
            const values={'remarkable-page':progress.page,'remarkable-page-count':progress.total,'remarkable-progress':progress.percent,'remarkable-last-opened':progress.lastOpened};
            const current=fmOf(await this.app.vault.read(file));
            if(Object.entries(values).some(([k,v])=>!same(current[k],v)))await this.app.fileManager.processFrontMatter(file,data=>Object.assign(data,values));
            const before=await this.app.vault.read(file),body=progressBody(progress,before);
            // The first page alone is not treated as reading activity.
            if(progress.index>0||before.includes(PROGRESS_START)){
              const after=replaceManaged(before,PROGRESS_START,PROGRESS_END,body,'Reading Journey');
              if(after!==before){await this.app.vault.process(file,text=>replaceManaged(text,PROGRESS_START,PROGRESS_END,progressBody(progress,text),'Reading Journey'));progressUpdated++;}
            }
          }
        }catch(e){errors.push({id:item.id,area:'progress',error:e.message});}
      }
      if(this.settings.syncAnnotations&&getAnnotations){
        try{
          const state=this.settings.annotationState[item.id],path=`Books/Annotations/${item.id}.md`;
          const existing=this.app.vault.getFileByPath(path);
          const snapshot=await getAnnotations(item,existing||state?.empty?state?.signature:undefined);
          if(!snapshot.unchanged){
            const count=await this.writeAnnotations(file,item,content,snapshot,state);
            if(count)annotationBooks++;
          }
        }catch(e){errors.push({id:item.id,area:'annotations',error:e.message});}
      }
      this.settings.managed[item.id]=fields;
    }catch(e){errors.push({id:item.id,error:e.message});}}
    // Cards are never deleted if a document is removed from the tablet.
    return {total,examined:books.length,created,updated,progressUpdated,annotationBooks,errors};
  }
  async writeAnnotations(card,item,content,snapshot,previous){
    const sections=[],order=pageOrder(content);let meaningful=0;
    for(const pageId of new Set([...snapshot.scenes.keys(),...snapshot.highlights.keys()])){
      const pageIndex=order.indexOf(pageId);if(pageIndex<0)continue;
      const data=annotationPage(snapshot.scenes.get(pageId),snapshot.highlights.get(pageId));
      if(!data.quotes.length&&!data.text&&!data.strokes.length)continue;
      const svg=inkSvg(data.strokes);
      if(!data.quotes.length&&!data.text&&!svg)continue;
      meaningful++;
      const lines=[`### Страница ${pageIndex+1}`];
      for(const quote of data.quotes)lines.push(quoteLines(quote));
      if(data.text)lines.push('**Печатная заметка**\n\n'+quoteLines(data.text));
      if(svg){
        for(const folder of ['Books/Annotations','Books/Annotations/Ink'])if(!this.app.vault.getAbstractFileByPath(folder))await this.app.vault.createFolder(folder);
        const path=`Books/Annotations/Ink/${item.id}-${pageId}.svg`,old=this.app.vault.getFileByPath(path);
        if(!old)await this.app.vault.create(path,svg);else if(await this.app.vault.read(old)!==svg)await this.app.vault.modify(old,svg);
        lines.push(`![[${path}]]`,'*Рукописные штрихи без фона книги. Изображение не является распознанным текстом.*');
      }
      sections.push({index:pageIndex,text:lines.join('\n\n')});
    }
    const path=`Books/Annotations/${item.id}.md`;let note=this.app.vault.getFileByPath(path);
    if(!meaningful&&!note){this.settings.annotationState[item.id]={signature:snapshot.signature,empty:true};return 0;}
    if(!this.app.vault.getAbstractFileByPath('Books/Annotations'))await this.app.vault.createFolder('Books/Annotations');
    const body=sections.sort((a,b)=>a.index-b.index).map(x=>x.text).join('\n\n')||'*На устройстве больше нет текстовых выделений или пометок.*';
    const title=fmOf(await this.app.vault.read(card)).title||item.visibleName;
    if(!note){
      const values={type:'source',date:dayOf(Date.now()),tags:['source','remarkable-annotations'],'ai-first':true,title:`Аннотации: ${title}`,'remarkable-uuid':item.id,source:`https://app.remarkable.com/document/${item.id}`};
      note=await this.app.vault.create(path,`---\n${Object.entries(values).map(([k,v])=>`${k}: ${JSON.stringify(v)}`).join('\n')}\n---\n> [!info]- For future agent\n> Annotations synced from a reMarkable document, without the book file. Quoted text is extracted from text highlights; handwritten marks are SVG drawings, not OCR. Only the marked block is managed by the plugin.\n\n${ANNOTATIONS_START}\n${body}\n${ANNOTATIONS_END}\n`);
    }else{
      const text=await this.app.vault.read(note);
      if(fmOf(text)['remarkable-uuid']!==item.id)throw new Error('Занят путь аннотаций; чужая заметка не изменена.');
      const a=text.indexOf(ANNOTATIONS_START),b=text.indexOf(ANNOTATIONS_END);
      const current=a>=0&&b>a?text.slice(a+ANNOTATIONS_START.length,b).trim():null;
      if(current===null||previous?.body!==undefined&&current!==previous.body)throw new Error('Блок аннотаций изменен вручную; автоматическая перезапись пропущена.');
      if(current!==body)await this.app.vault.process(note,text=>replaceManaged(text,ANNOTATIONS_START,ANNOTATIONS_END,body,'Аннотации'));
    }
    const link=`[[Books/Annotations/${item.id}]]`;
    const values=fmOf(await this.app.vault.read(card));
    if(values['remarkable-annotations']!==link)await this.app.fileManager.processFrontMatter(card,data=>{
      data['remarkable-annotations']=link;
      const links=Array.isArray(data.links)?data.links:(data.links?[data.links]:[]);data.links=[...new Set([...links,link])];
    });
    const text=await this.app.vault.read(card),block='!'+link;
    if(replaceManaged(text,ANNOTATIONS_START,ANNOTATIONS_END,block,'Заметки и цитаты')!==text)await this.app.vault.process(card,text=>replaceManaged(text,ANNOTATIONS_START,ANNOTATIONS_END,block,'Заметки и цитаты'));
    this.settings.annotationState[item.id]={signature:snapshot.signature,body,empty:!meaningful};
    return meaningful;
  }
};

class CatalogSettings extends PluginSettingTab{
  constructor(app,plugin){super(app,plugin);this.plugin=plugin;}
  display(){
    const {containerEl}=this;containerEl.empty();
    containerEl.createEl('h2',{text:'Каталог reMarkable для Bookshelf'});
    containerEl.createEl('p',{text:'Из reMarkable приходят наличие книги, позиция чтения и отдельные аннотации. PDF/EPUB не загружаются. Для поиска книг и обложек используй Book Search + Covers. Tagged Sync должен оставаться установленным с отключенной автосинхронизацией и без маршрутов тегов.'});
    new Setting(containerEl).setName('Теги для включения').setDesc('Через запятую. Достаточно одного совпадения; учитываются теги родительских папок. Пустое поле включает все книги из Books. Существующие карточки не удаляются при смене фильтра.')
      .addText(text=>text.setPlaceholder('reading, finished, wishlist').setValue((this.plugin.settings.includeTags||[]).join(', ')).onChange(async value=>{
        this.plugin.settings.includeTags=[...new Set(value.split(',').map(s=>s.trim().replace(/^#/, '')).filter(Boolean))];await this.plugin.saveData(this.plugin.settings);
      }));
    new Setting(containerEl).setName('Автоматическое обновление').setDesc('При открытом Obsidian, раз в 6 часов. Файлы книг в vault не сохраняются.')
      .addToggle(toggle=>toggle.setValue(this.plugin.settings.autoSync).onChange(async value=>{this.plugin.settings.autoSync=value;await this.plugin.saveData(this.plugin.settings);}));
    new Setting(containerEl).setName('Обновить сейчас').addButton(button=>button.setButtonText('Обновить каталог').onClick(()=>this.plugin.syncCatalog(true)));
    new Setting(containerEl).setName('Прогресс чтения').setDesc('Обновлять текущую позицию в Reading Journey. Завершение и отказ от книги отмечаются вручную и сохраняются.').addToggle(t=>t.setValue(this.plugin.settings.syncProgress).onChange(async value=>{this.plugin.settings.syncProgress=value;await this.plugin.saveData(this.plugin.settings);}));
    new Setting(containerEl).setName('Аннотации').setDesc('Текстовые выделения, печатные заметки и рисунки штрихов без фона книги. Распознавание рукописи не выполняется.').addToggle(t=>t.setValue(this.plugin.settings.syncAnnotations).onChange(async value=>{this.plugin.settings.syncAnnotations=value;await this.plugin.saveData(this.plugin.settings);}));
  }
}
