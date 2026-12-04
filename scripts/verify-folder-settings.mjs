/** Regression exercised through the current plugin's UI, with a synthetic provider only. */
export async function verifyFolderSettings(evaluate) {
  const result = evaluate(`
    const C=app.plugins.plugins.jacket.remarkable.constructor;
    let resolve,report;
    const pending=new Promise(r=>resolve=r);
    const integration=new C(app,{rootFolder:'',includeTags:[]},async()=>{},()=>'Synthetic/Library',async(_signal,progress)=>{report=progress;return pending;});
    const first=document.body.createDiv();
    integration.display(first);
    [...first.querySelectorAll('button')].find(b=>b.textContent==='Load folders').click();
    const second=document.body.createDiv();first.remove();integration.display(second);
    report(2,3);
    const progress=second.textContent.includes('2 of 3');
    resolve({items:[{id:'00000000-0000-4000-8000-000000000001',hash:'a'.repeat(64),metadata:{type:'CollectionType',parent:'',visibleName:'Synthetic folder'},content:{}}],failed:[],complete:true});
    await new Promise(r=>setTimeout(r,20));
    const result={progressOnNewContainer:progress,folderDropdownOnNewContainer:second.querySelector('select')?.options.length===2,finishedStatus:second.textContent.includes('Loaded 1 folders.'),namedFolderDropdown:second.querySelector('select[aria-label="Source folder"]')?.options[1]?.textContent==='Synthetic folder',noUUIDInput:!second.querySelector('input[placeholder="Folder UUID"]'),loadEnabled:![...second.querySelectorAll('button')].find(b=>b.textContent==='Load folders')?.disabled,cancelDisabled:[...second.querySelectorAll('button')].find(b=>b.textContent==='Cancel')?.disabled};
    integration.dispose();second.remove();return result;
  `);
  if (!Object.values(result).every((value) => value === true))
    throw new Error("Folder settings rerender regression");
  console.log(
    "PASS Folder request rerender: progress, results and button state follow the current settings container",
  );
  return result;
}
