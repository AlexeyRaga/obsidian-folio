/** Native autosave/concurrency acceptance: fixed isolated vault and one marked synthetic note. */
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const cli = (...args) =>
  execFileSync("obsidian", ["vault=Folio-Test-Vault", ...args], {
    encoding: "utf8",
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024,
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
const poll = async (code, valid) => {
  for (let i = 0; i < 40; i++) {
    const value = evaluate(code);
    if (valid(value)) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Timed out waiting for inline notes");
};
const literal = (s) =>
  `String.fromCharCode(${Array.from(s)
    .map((c) => c.charCodeAt(0))
    .join(",")})`;
const folder = "Inline Notes QA";
const path = `${folder}/Inline notes QA.md`;
const original =
  "---\ntype: book\ntitle: Inline notes QA\nauthor: [Synthetic Author]\nstatus: Reading\nrating: 3\nliked: false\nfolio-qa: true\ncustom: keep\n---\n\n## My notes\n\nOriginal [[link]]\n\n## Other section\nKeep this.\n";
cli("plugin:reload", "id=jacket");
evaluate(
  `const p=app.plugins.plugins.jacket;if(!p.noteDrafts)throw Error('Inline-notes build not loaded');if(p.settings.remarkable.rootFolder)throw Error('Test vault must have no source account');const folder=${JSON.stringify(folder)};if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);await p.open();const v=app.workspace.getLeavesOfType('jacket-library')[0].view;window.__inlineQA={selected:v.selected,query:structuredClone(v.query),scroll:v.scroller?.scrollTop??0,folder:p.settings.libraryFolder};p.settings.libraryFolder=folder;const file=app.vault.getAbstractFileByPath(${JSON.stringify(path)});if(file){if(app.metadataCache.getFileCache(file)?.frontmatter?.['folio-qa']!==true)throw Error('Not a marked test note');await app.vault.modify(file,${literal(original)});}else await app.vault.create(${JSON.stringify(path)},${literal(original)});return true;`,
);
const results = [];
const check = (value, label) => {
  assert.ok(value, label);
  results.push(label);
  console.log("PASS " + label);
};
try {
  await poll(
    `return app.plugins.plugins.jacket.books().some(b=>b.path===${JSON.stringify(path)});`,
    Boolean,
  );
  evaluate(
    `app.workspace.getLeavesOfType('jacket-library')[0].view.openBook(${JSON.stringify(path)});return true;`,
  );
  await poll(
    `return !!document.querySelector('.jacket-notes-header [aria-label="Edit personal notes"]');`,
    Boolean,
  );
  check(
    evaluate(
      `const h=document.querySelector('.jacket-notes-header');const a=h.querySelector('.jacket-notes-toolbar');const t=h.querySelector('[role="tab"]');const b=a.querySelector('button');const x=t.getBoundingClientRect(),y=b.getBoundingClientRect();const aligned=Math.abs((x.top+x.bottom-y.top-y.bottom)/2)<3;h.querySelectorAll('[role="tab"]')[1].click();const hidden=a.hidden; t.click();return aligned&&hidden&&!a.hidden;`,
    ),
    "Notes actions align with tabs and hide on Annotations",
  );
  evaluate(
    `document.querySelector('[aria-label="Edit personal notes"]').click();return true;`,
  );
  await poll(
    `return !!document.querySelector('.jacket-notes-editor .cm-content');`,
    Boolean,
  );
  check(
    evaluate(
      `return ![...document.querySelectorAll('.jacket-my-notes button')].some(b=>b.textContent==='Save');`,
    ),
    "Inline editor uses autosave without a Save button",
  );
  const draft =
    "\n## My notes\n\nA new thought [[link]]\n\n## Other section\nKeep this.\n";
  evaluate(
    `const e=document.querySelector('.jacket-notes-editor .cm-content');e.focus();document.execCommand('selectAll');document.execCommand('insertText',false,${literal(draft)});return true;`,
  );
  // Simulate status/like/rating/series/metadata/progress mutations through the actual frontmatter API.
  evaluate(
    `const f=app.vault.getAbstractFileByPath(${JSON.stringify(path)});await app.fileManager.processFrontMatter(f,p=>{p.rating=4.5;p.status='Paused';p.liked=true;p.series=[{name:'QA cycle',position:2}];p.cover='[[Manual.png]]';p['remarkable-progress']=40;p['litres-edition-id']='123';p.custom='latest';});return true;`,
  );
  await poll(
    `const f=app.vault.getAbstractFileByPath(${JSON.stringify(path)});return (await app.vault.read(f)).includes('A new thought');`,
    Boolean,
  );
  check(
    evaluate(
      `const f=app.vault.getAbstractFileByPath(${JSON.stringify(path)}),text=await app.vault.read(f),p=app.metadataCache.getFileCache(f)?.frontmatter;return p?.rating===4.5&&p.status==='Paused'&&p.liked===true&&p.custom==='latest'&&p['litres-edition-id']==='123'&&p['remarkable-progress']===40&&text.includes('Keep this.')&&text.includes('A new thought [[link]]');`,
    ),
    "Autosaved body preserves concurrent rating, status, like, series, cover, catalog ID and progress",
  );
  check(
    evaluate(
      `const e=document.querySelector('.jacket-notes-editor .cm-content');return document.activeElement===e&&e.textContent.includes('A new thought')&&window.getSelection()?.isCollapsed;`,
    ),
    "Metadata repaints preserve editor focus, cursor and text",
  );
  check(
    evaluate(
      `const done=document.querySelector('[aria-label="Finish editing notes"]'),bar=done.parentElement;window.__inlineQA.doneWidth=done.getBoundingClientRect().width;return document.querySelector('.jacket-notes-status').hidden&&!/Saved|Unsaved|Saving/.test(bar.textContent)&&Math.abs(bar.getBoundingClientRect().right-done.getBoundingClientRect().right)<1;`,
    ),
    "Routine autosave is silent and Done stays at the toolbar right edge",
  );
  // Real rating action while editor remains open.
  evaluate(
    `const p=app.plugins.plugins.jacket;await p.update(${JSON.stringify(path)},{rating:5,liked:false,status:'Finished'});return true;`,
  );
  await poll(
    `return document.querySelector('.jacket-notes-editor .cm-content')?.textContent.includes('A new thought');`,
    Boolean,
  );
  check(
    evaluate(
      `const p=app.plugins.plugins.jacket,f=app.vault.getAbstractFileByPath(${JSON.stringify(path)});return p.noteDrafts.get(f).text===${literal(draft)};`,
    ),
    "Normal Jacket rating/status/like actions keep the inline draft intact",
  );
  const themed = evaluate(`
 const editor=document.querySelector('.jacket-notes-editor'),scroller=editor.querySelector('.cm-scroller');
 const probe=document.createElement('span');probe.style.cssText='color:var(--text-normal);font-family:var(--font-text);font-size:var(--font-text-size)';document.body.appendChild(probe);
 const old=document.body.className;
 try{document.body.removeClass('theme-light');document.body.addClass('theme-dark');const dark=getComputedStyle(editor.querySelector('.cm-editor')).color,expectedDark=getComputedStyle(probe).color;
 document.body.removeClass('theme-dark');document.body.addClass('theme-light');const light=getComputedStyle(editor.querySelector('.cm-editor')).color,expectedLight=getComputedStyle(probe).color;
 return {darkMatches:dark===expectedDark,lightMatches:light===expectedLight,changes:dark!==light,fontMatches:getComputedStyle(scroller).fontFamily===getComputedStyle(probe).fontFamily,syntax:!!editor.querySelector('.cm-header-2')};
 }finally{document.body.className=old;probe.remove();}`);
  check(
    themed.darkMatches &&
      themed.lightMatches &&
      themed.changes &&
      themed.fontMatches &&
      themed.syntax,
    "CodeMirror follows dark/light theme and note font, with Markdown highlighting",
  );
  const key = (key, code, number, modifiers) => {
    cli(
      "dev:cdp",
      "method=Input.dispatchKeyEvent",
      `params=${JSON.stringify({ type: "keyDown", key, code, windowsVirtualKeyCode: number, modifiers })}`,
    );
    cli(
      "dev:cdp",
      "method=Input.dispatchKeyEvent",
      `params=${JSON.stringify({ type: "keyUp", key, code, windowsVirtualKeyCode: number, modifiers: 0 })}`,
    );
  };
  evaluate(
    `document.querySelector('.jacket-notes-editor .cm-content').focus();return true;`,
  );
  key("z", "KeyZ", 90, 4);
  await poll(
    `const f=app.vault.getAbstractFileByPath(${JSON.stringify(path)});return app.plugins.plugins.jacket.noteDrafts.get(f)?.text.includes('Original [[link]]');`,
    Boolean,
  );
  key("z", "KeyZ", 90, 12);
  await poll(
    `const f=app.vault.getAbstractFileByPath(${JSON.stringify(path)});return app.plugins.plugins.jacket.noteDrafts.get(f)?.text.includes('A new thought');`,
    Boolean,
  );
  check(
    true,
    "Undo/redo history survives autosave and property-triggered detail redraw",
  );
  evaluate(
    `document.querySelector('[aria-label="Finish editing notes"]').click();return true;`,
  );
  await poll(
    `return !!document.querySelector('[aria-label="Edit personal notes"]');`,
    Boolean,
  );
  check(
    evaluate(
      `return document.querySelector('.jacket-notes-preview')?.textContent.includes('A new thought');`,
    ),
    "Done returns to rendered Markdown in the same detail page",
  );
  // Open a fresh session and change the body outside the inline editor before its timer fires.
  evaluate(
    `document.querySelector('[aria-label="Edit personal notes"]').click();return true;`,
  );
  await poll(
    `return !!document.querySelector('.jacket-notes-editor .cm-content');`,
    Boolean,
  );
  evaluate(
    `const p=app.plugins.plugins.jacket,f=app.vault.getAbstractFileByPath(${JSON.stringify(path)}),e=document.querySelector('.jacket-notes-editor .cm-content');e.focus();document.execCommand('selectAll');document.execCommand('insertText',false,${literal(draft + "My unsaved draft")});await new Promise(r=>setTimeout(r,20));await app.vault.process(f,text=>text.replace('A new thought','External body edit'));await p.noteDrafts.get(f).flush();return true;`,
  );
  await poll(
    `return document.querySelector('.jacket-notes-status')?.textContent.includes('changed elsewhere');`,
    Boolean,
  );
  check(
    evaluate(
      `const f=app.vault.getAbstractFileByPath(${JSON.stringify(path)}),text=await app.vault.read(f);return text.includes('External body edit')&&!text.includes('My unsaved draft')&&document.querySelector('.jacket-notes-editor .cm-content').textContent.includes('My unsaved draft');`,
    ),
    "Concurrent body editing preserves the external note and the unsaved local draft",
  );
  check(
    evaluate(
      `const done=document.querySelector('[aria-label="Finish editing notes"]'),bar=done.parentElement;return !document.querySelector('.jacket-notes-status').hidden&&Math.abs(done.getBoundingClientRect().width-window.__inlineQA.doneWidth)<1&&Math.abs(bar.getBoundingClientRect().right-done.getBoundingClientRect().right)<1;`,
    ),
    "Even a conflict/Retry does not move or resize Done",
  );
  const screenshot = JSON.parse(
    cli(
      "dev:cdp",
      "method=Page.captureScreenshot",
      'params={"format":"png","captureBeyondViewport":false}',
    ),
  );
  await writeFile(
    "/tmp/jacket-inline-notes-conflict.png",
    Buffer.from(screenshot.data, "base64"),
  );
  evaluate(
    `const f=app.vault.getAbstractFileByPath(${JSON.stringify(path)});await app.vault.process(f,text=>text.replace('External body edit','Merged external edit and local draft'));const b=document.querySelector('.jacket-notes-discard');if(!b||b.hidden)throw Error('Missing conflict recovery action');b.click();return true;`,
  );
  await poll(
    `return document.querySelector('.jacket-notes-preview')?.textContent.includes('Merged external edit and local draft');`,
    Boolean,
  );
  check(
    evaluate(
      `const p=app.plugins.plugins.jacket,f=app.vault.getAbstractFileByPath(${JSON.stringify(path)});return !p.noteDrafts.has(f)&&!document.querySelector('.jacket-notes-editor');`,
    ),
    "Discard draft reloads the merged file and leaves preview ready to edit again",
  );
  console.log(`${results.length} inline notes native checks passed`);
} finally {
  evaluate(
    `const p=app.plugins.plugins.jacket,f=app.vault.getAbstractFileByPath(${JSON.stringify(path)});const session=f&&p.noteDrafts?.get(f);if(session)await session.flush();if(f)p.noteDrafts?.delete(f);const v=app.workspace.getLeavesOfType('jacket-library')[0].view,s=window.__inlineQA;if(s)p.settings.libraryFolder=s.folder;v.selected=s?.selected;v.query=s?.query??v.query;v.render();if(v.scroller)v.scroller.scrollTop=s?.scroll??0;delete window.__inlineQA;return true;`,
  );
}
