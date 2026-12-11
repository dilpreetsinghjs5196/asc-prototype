importScripts("ledger-cloud.js");
// One cancellation authority shared by every extraction and scan.
async function ascStopPending(){return (await chrome.storage.session.get("ascanalystStop")).ascanalystStop===true;}
async function ascCheckStop(){if(await ascStopPending())throw Error("Stopped by user");}
chrome.runtime.onMessage.addListener((request,sender,reply)=>{
 if(request.type!=="STOP_ALL")return false;
 (async()=>{
  cancelRequested=true; monthCancel=true;
  await chrome.storage.session.set({ascanalystStop:true});
  const m=(await chrome.storage.session.get("monthState")).monthState;
  const d=(await chrome.storage.session.get("batchState")).batchState;
  if(m?.running)await chrome.storage.session.set({monthState:{...m,stopRequested:true,current:"Stopping — cancellation requested"}});
  if(d?.running)await chrome.storage.session.set({batchState:{...d,stopRequested:true,current:"Stopping — cancellation requested"}});
  const item=(await chrome.storage.local.get("ascanalystBookingProgress")).ascanalystBookingProgress;
  reply({ok:true,message:"Stop requested for all active operations. Current browser command may finish first."});
 })().catch(e=>reply({ok:false,message:String(e.message||e)}));
 return true;
});
importScripts('pdf-ledger.js','batch.js');
chrome.runtime.onMessage.addListener((request,sender,reply)=>{
 if(request.type!=='RUN'||sender.id!==chrome.runtime.id||!sender.url?.startsWith(chrome.runtime.getURL('')))return;
 (async()=>{
  await chrome.storage.session.set({ascanalystStop:false});
  const tab=await unifiedTarget();
  if(!tab?.id||!/^https:\/\/[^/]*siscomplete\.cloud\//i.test(tab.url||''))throw Error('Open SIS on siscomplete.cloud first.');
  await unifiedVerify(tab.id);
  // Schedule Grid: the user must pick a case. Never choose a patient arbitrarily.
  if(!/\/Facesheet\//i.test(tab.url||'')){
   const selection=await chrome.scripting.executeScript({target:{tabId:tab.id},func:openSelectedCaseFacesheet});
   const phase=selection[0]?.result;
   if(!phase?.ok){reply(phase||{ok:false,step:'schedule',message:'Unable to locate the selected case.'});return;}
   // Facesheet is an Angular route; the execution context is destroyed when navigating.
   // Wait for the new route and DOM to become usable before continuing.
   let reached=false;
   for(let n=0;n<85;n++){
    await ascCheckStop();
    await new Promise(r=>setTimeout(r,300));
    try{
     const next=await chrome.tabs.get(tab.id);
     if(/\/Facesheet\//i.test(next.url||'')){
       const probe=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>!!document.body&&/Face Sheet/i.test(document.body.innerText||'')});
       if(probe[0]?.result){reached=true;break;}
     }
    }catch{}
   }
   if(!reached){reply({ok:false,step:'facesheet',message:'Facesheet label was clicked, but SIS did not navigate this tab within 25 seconds. Check whether a separate Facesheet tab appeared; otherwise the SIS click handler needs inspection.'});return;}
  }
  await unifiedOrigin(tab.id);
  const all=await chrome.scripting.executeScript({target:{tabId:tab.id},func:automation});
  let result=all[0]?.result;
  if(!result)throw Error('SIS did not return a result.');
  // SIS preview content is loaded asynchronously, sometimes in an iframe.
  // Treat initial invoice/parse errors as provisional and poll each accessible frame.
  if(result.step==='invoice'||result.step==='parse'||result.step==='preview-loading'){
   // PDF is rendered via a first-party SIS blob URL, not page HTML.
   // Prefer extracting its bytes and parsing locally; fall back to diagnostic HTML scan only on failure.
   try{
     const end=Date.now()+18000; let pdf=null, lastPdfError='';
     while(Date.now()<end){
       await ascCheckStop();
       try{pdf=await extractSISPdf(tab.id);break;}
       catch(e){lastPdfError=String(e.message||e);await new Promise(r=>setTimeout(r,450));}
     }
     if(pdf){result={ok:true,step:'complete',data:pdf,message:`Extracted ${pdf.transactions.length} invoice transactions from the SIS PDF. Review before exporting.`};}
     else {result.diagnostic={...result.diagnostic,pdfReader:lastPdfError};}
   }catch(e){result.diagnostic={...result.diagnostic,pdfReader:String(e.message||e)};}
   if(!result.ok){
   const until=Date.now()+12000;
   let attempts=0, frameErrors=[], invoicePresentSince=0;
   while(Date.now()<until){
    await ascCheckStop();
    attempts++;
    try{
     const frames=await chrome.scripting.executeScript({target:{tabId:tab.id,allFrames:true},func:parseSISInvoice});
     const candidates=frames.map(f=>f.result).filter(Boolean);
     const good=candidates.filter(x=>x.ok&&x.data?.transactions?.length).sort((a,b)=>b.data.transactions.length-a.data.transactions.length);
     if(good.length){result=good[0];result.message=`Invoice loaded and ${result.data.transactions.length} transaction(s) extracted. Review before export.`;break;}
     const incomplete=candidates.find(x=>x.step==='parse'&&x.partial?.patientName);
     if(incomplete){
       result=incomplete;
       if(!invoicePresentSince)invoicePresentSince=Date.now();
       if(Date.now()-invoicePresentSince>=3500)break; // Report unsupported structure promptly rather than polling for 45 seconds.
     }
    }catch(e){frameErrors.push(String(e.message||e));}
    await new Promise(r=>setTimeout(r,500));
   }
   if(!result.ok){result.message=`Invoice PDF could not be read. ${result.diagnostic?.pdfReader||'Check the PDF viewer and retry.'} No financial report generated.`;result.diagnostic={...result.diagnostic,frameErrors:[...new Set(frameErrors)].slice(0,3)};}
   }
  }
  if(result.ok)await chrome.storage.session.set({latest:result.data});
  reply(result);
 })().catch(e=>reply({ok:false,step:'error',message:e.message||String(e)}));
 return true;
});


// Stage 0: works from the user's selected case in SIS Schedule Grid.
// We do not click arbitrary appointments or move to other patient records.
function openSelectedCaseFacesheet(){
 // Exact SIS Case Details control supplied from the live page DOM.
 const visible = e => !!e && !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
 const icons = [...document.querySelectorAll('i#iconFacesheet[data-test-id="iconFacesheet"]')].filter(visible);
 const panel = icons.filter(e => {
   const item=e.closest('li.case-details-div');
   if(!item) return false;
   let n=item.parentElement;
   for(let i=0;i<7&&n;i++,n=n.parentElement){
     const t=n.innerText||'';
     if(/Case Details/i.test(t)&&/Patient Name/i.test(t)) return true;
   }
   return false;
 });
 if(panel.length!==1){
   return {ok:false,step:'schedule',message:panel.length>1?'Multiple open Case Details controls found; close other case popups and choose one case.':'Open Schedule Grid and click ONE surgery to display Case Details. The Facesheet control was not detected in that popup.',diagnostic:{visibleFacesheetIcons:icons.length,matchingCasePanels:panel.length}};
 }
 const icon=panel[0];
 const li=icon.closest('li.case-details-div');
 if(!li||!visible(li)) return {ok:false,step:'facesheet',message:'Facesheet list control is not visible.'};
 // SIS nests iconFacesheet in a label. Target its label first; the old code
 // clicked the li and did not navigate in the user's SIS build.
 const label=icon.closest('label.icon-label')||icon.closest('label');
 const target=label||icon;
 target.scrollIntoView({block:'nearest'});
 target.click();
 return {ok:true,step:'facesheet',message:'Clicked SIS Facesheet label/icon.',diagnostic:{target:target.tagName,selector:'#iconFacesheet'}};
}

async function automation(){
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const norm=s=>String(s||'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
 const visible=e=>{try{return !!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'}catch{return false}};
 const own=e=>norm(e.innerText||e.textContent||e.getAttribute?.('aria-label')||e.title);
 const short=e=>norm(e.innerText||e.textContent).slice(0,120);
 const activeModal=()=>[...document.querySelectorAll('.modal.show,.modal.in,[role="dialog"],.ui-dialog')].filter(visible).at(-1);
 const roots=()=>[activeModal()||document];
 const controls=(root)=>[...root.querySelectorAll('button,a,input,label,[role="button"],[role="radio"],li,span,div')].filter(visible);
 const choose=(root,re)=>controls(root).filter(e=>re.test(short(e))&&short(e).length<70).sort((a,b)=>short(a).length-short(b).length);
 const clickable=e=>e?.closest('label,button,a,[role="button"],[role="radio"],li')||e;
 const tap=e=>{if(!e)return false;clickable(e).click();return true};
 const waitFor=async(fn,ms=5500)=>{for(let i=0;i<ms/250;i++){const v=fn();if(v)return v;await sleep(250)}return null};
 const invoiceVisible=()=>/\bINVOICE\b/i.test((activeModal()||document.body)?.innerText||'')&&/\bAdjustments\b/i.test((activeModal()||document.body)?.innerText||'');
 if(!invoiceVisible()){
  // Find the actual print icon in the SIS site header; never click the browser's print control.
  if(!choose(activeModal()||document,/^Patient Ledger$/i).length){
   const nodes=[...document.querySelectorAll('button,a,[role="button"],i,span,svg')].filter(visible);
   const exact=nodes.filter(e=>/\b(print|printer)\b/i.test([e.title,e.getAttribute('aria-label'),typeof e.className==='string'?e.className:'',e.getAttribute('data-original-title')].join(' ')));
   let print=exact.find(e=>e.closest('button,a,[role="button"]'))||exact[0];
   if(!print)print=nodes.find(e=>/^Print$/i.test(short(e)));
   if(!print)return {ok:false,step:'print',message:'Print icon could not be identified. Need SIS print button HTML selector. No data exported.'};
   tap(print);
  }
  // Allow Angular to mount and initialize the Print dialog before selecting.
  await sleep(2500);
  // SIS print dialog uses a selectable list row, not necessarily a native radio input.
  // Click the exact Patient Ledger row and verify Preview is enabled afterward.
  // Confirmed from SIS DOM supplied by an authorized user.
  const ledgerSelector = '[id="3_Patient Ledger"][data-test-id="3_Patient Ledger"].report-row';
  const findLedgerRow=()=>document.querySelector(ledgerSelector);
  const previewButton=()=>document.querySelector('button#rptChooserPreview[data-test-id="rptChooserPreview"]');
  const enabledPreview=()=>{
   const b=previewButton();
   if(!b||!visible(b)||b.disabled||b.hasAttribute('disabled')||b.getAttribute('aria-disabled')==='true'||b.classList.contains('p-disabled')||b.classList.contains('disabled'))return null;
   return b;
  };
  const row=await waitFor(findLedgerRow,6000);
  if(!row){
   // Only an explicit SIS message establishes that an invoice has not been generated.
   // Absence of a report selector alone is NOT sufficient evidence.
   const visibleText=(activeModal()||document.body)?.innerText||'';
   const provenMissing=/\b(?:patient ledger|invoice)\s*(?:has\s*)?(?:not\s*(?:yet\s*)?been\s*)?(?:generated|created|available)\s*[:.-]?\s*(?:no|not)?\b/i.test(visibleText) || /\bno\s+(?:patient ledger|invoice)\s+(?:has been |was )?(?:generated|created|available)\b/i.test(visibleText);
   if(provenMissing)return {ok:false,step:'invoice-not-generated',message:'SIS explicitly indicates that the invoice has not been generated.'};
   return {ok:false,step:'ledger',message:'Patient Ledger selector not found; invoice availability unverified. Review SIS rather than marking an invoice pending.'};
  }
  // Angular sets its check-mark and enables the button after a row is selected.
  // Checking Preview prevents the old flow from repeatedly toggling the same row.
  const isSelected=()=>{
   const cls=String(row.className||'');
   const mark=row.querySelector('.check-mark');
   const markShown=!!mark&&visible(mark)&&getComputedStyle(mark).display!=='none'&&getComputedStyle(mark).opacity!=='0';
   const cssSelected=/\b(selected|active|checked|highlighted)\b/i.test(cls)||row.getAttribute('aria-selected')==='true';
   return !!enabledPreview()&&(cssSelected||markShown);
  };
  if(!isSelected()){
   row.scrollIntoView({block:'nearest'});
   row.click();
   await sleep(350);
  }
  // Do not click the row again merely because a blue style is not detectable:
  // doing so can DESELECT the ledger on some SIS versions.
  let preview=await waitFor(enabledPreview,4000);
  if(!preview){
    return {ok:false,step:'ledger',message:'Clicked exact Patient Ledger row, but Preview is still disabled. No report generated.',diagnostic:{rowClass:String(row.className),markClass:row.querySelector('.check-mark')?.className||'',previewDisabled:previewButton()?.disabled??null}};
  }
  // Preview enabled is the final functional proof that SIS accepted selection.
  // When available, verify visual selection as an additional signal.
  if(!isSelected()){
    return {ok:false,step:'ledger',message:'Preview enabled, but the Patient Ledger checkmark/selected state could not be verified. Stopped to avoid exporting the wrong report.',diagnostic:{rowClass:String(row.className),markClass:row.querySelector('.check-mark')?.className||''}};
  }
  const btn=await waitFor(enabledPreview,4500);
  if(!btn)return {ok:false,step:'preview',message:'Patient Ledger is selected but Preview did not become enabled. No report generated.'};
  await sleep(250);
  btn.click();

 }
 // SIS asynchronously loads the preview. Wait for evidence of actual invoice
 // content, then give the view 5 additional seconds to finish rendering.
 const ready=await waitFor(()=>invoiceVisible(),6500);
 if(ready)await sleep(750); // DOM is ready; avoid a fixed extra five-second delay.
 if(!ready)return {ok:false,step:'preview-loading',message:'Preview clicked; waiting for SIS invoice content to finish loading in the page or frame.'};
 const doc=activeModal()||document;
 const iframe=doc.querySelector('iframe');
 let ledgerRoot=doc;
 if(iframe){try{const nested=iframe.contentDocument;if(nested?.body&&/INVOICE/i.test(nested.body.innerText||''))ledgerRoot=nested}catch{}}
 const bodyText=ledgerRoot.body?.innerText||ledgerRoot.innerText||'';
 const field=(label)=>norm(bodyText.match(new RegExp(label+'\\s*:\\s*([^\\n]+)','i'))?.[1]);
 const data={patientName:field('Patient Name'),mrn:field('MRN'),invoiceDate:field('Invoice Date'),statementsReceived:field('Statements Received'),transactions:[],extractedAt:new Date().toISOString(),source:location.origin+location.pathname,notes:[],totals:{}};
 // Collect an actual grid, not amounts inferred from visual appearance.
 const tables=[...ledgerRoot.querySelectorAll('table')];
 for(const table of tables){
  const trs=[...table.querySelectorAll('tr')];
  let header=-1;
  for(let i=0;i<trs.length;i++){const t=norm(trs[i].innerText).toLowerCase();if(t.includes('date')&&t.includes('description')&&t.includes('charges')&&t.includes('adjustments')){header=i;break}}
  if(header<0)continue;
  const names=[...trs[header].querySelectorAll('th,td')].map(e=>norm(e.innerText).toLowerCase());
  const getIndex=t=>names.findIndex(n=>n.includes(t));
  const pos={date:getIndex('date'),description:getIndex('description'),dxCode:getIndex('dx code'),charges:getIndex('charges'),adjustments:getIndex('adjustments'),balances:getIndex('balances')};
  for(const tr of trs.slice(header+1)){
   const cells=[...tr.children].filter(e=>/^(TD|TH)$/i.test(e.tagName));
   const read=k=>pos[k]>=0?norm(cells[pos[k]]?.innerText):'';
   const r=Object.fromEntries(Object.keys(pos).map(k=>[k,read(k)]));
   if(!r.date||!/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(r.date))continue;
   if(!r.description&&!r.charges&&!r.adjustments)continue;
   data.transactions.push(r);
  }
 }
 // Invoice totals appear after the table, and can be missing from the visible scroll area.
 for(const [k,label] of Object.entries({current:'Current',days31:'31 Days',days61:'61 Days',days91:'91 Days',days121:'121+ Days',insuranceDue:'Insurance Due',patientDue:'Patient Due',totalBalance:'Total Balance'})){
  const m=bodyText.match(new RegExp(label.replace('+','\\+')+'\\s*[:\\n]\\s*(\\-?\\$?[\\d,]+\\.\\d{2})','i'));
  data.totals[k]=m?.[1]||'';
 }
 if(!data.mrn)data.notes.push('MRN not detected. Do not automatically match case.');
 if(!data.transactions.length)data.notes.push('No structured ledger table found. Financial extraction incomplete.');
 if(String(data.totals.totalBalance??'').trim()==='')data.notes.push('Final invoice balance not found; cross-check facesheet totals.');
 if(!data.patientName)data.notes.push('Patient name not found in invoice header.');
 if(!data.transactions.length)return {ok:false,step:'parse',message:'Invoice preview opened, but a readable table was not detected. DOM structure inspection needed; no fabricated report.',partial:data};
 return {ok:true,step:'done',message:`Extracted ${data.transactions.length} transactions. Review the report before using it.`,data};
}

// Executed independently in every frame accessible to this extension.
// No API calls, no navigation, no logging or transmission of patient content.
function parseSISInvoice(){
 const norm=s=>String(s||'').replace(/\u00a0/g,' ').replace(/[ \t]+/g,' ').trim();
 const body=document.body;
 if(!body)return {ok:false,step:'loading'};
 const text=body.innerText||'';
 const detected=/\bINVOICE\b/i.test(text)&&/Adjustments/i.test(text);
 if(!detected)return {ok:false,step:'loading',diagnostic:{invoiceHeading:/\bINVOICE\b/i.test(text),adjustmentsHeading:/Adjustments/i.test(text),frameCount:document.querySelectorAll('iframe').length}};
 const get=name=>norm(text.match(new RegExp(name+'\\s*:\\s*([^\\n\\r]+)','i'))?.[1]);
 const data={patientName:get('Patient Name'),mrn:get('MRN'),invoiceDate:get('Invoice Date'),statementsReceived:get('Statements Received'),transactions:[],totals:{},notes:[],source:location.origin+location.pathname,extractedAt:new Date().toISOString()};
 const date=/^\d{1,2}\/\d{1,2}\/\d{4}$/;
 const add=r=>{
  if(!date.test(r.date)||(!r.description&&!r.charges&&!r.adjustments))return;
  const signature=[r.date,r.description,r.dxCode,r.charges,r.adjustments,r.balances].join('|');
  if(!data.transactions.some(t=>[t.date,t.description,t.dxCode,t.charges,t.adjustments,t.balances].join('|')===signature))data.transactions.push(r);
 };
 // Native HTML tables: preserve the provider's actual column positions.
 for(const table of document.querySelectorAll('table')){
  const rows=[...table.querySelectorAll('tr')];
  const h=rows.findIndex(r=>/Date/i.test(r.innerText)&&/Description/i.test(r.innerText)&&/Charges/i.test(r.innerText)&&/Adjustments/i.test(r.innerText));
  if(h<0)continue;
  const head=[...rows[h].querySelectorAll('th,td')].map(e=>norm(e.innerText).toLowerCase());
  const idx=label=>head.findIndex(x=>x.includes(label));
  const cols={date:idx('date'),description:idx('description'),dxCode:idx('dx code'),charges:idx('charges'),adjustments:idx('adjustments'),balances:idx('balances')};
  if(cols.date<0||cols.description<0||cols.charges<0||cols.adjustments<0)continue;
  for(const tr of rows.slice(h+1)){
   const cells=[...tr.children].filter(e=>/^(TD|TH)$/i.test(e.tagName));
   const record=Object.fromEntries(Object.entries(cols).map(([name,index])=>[name,index>=0?norm(cells[index]?.innerText):'']));
   add(record);
  }
 }
 // Report viewers may render rows as CSS grids/divs with individual cell children.
 // Accept only rows with six actual cells and a date in the first cell.
 for(const row of document.querySelectorAll('[role="row"], .table-row, .report-row, .grid-row, .invoice-row')){
  const cells=[...row.children].filter(x=>x.getClientRects().length).map(x=>norm(x.innerText));
  if(cells.length!==6||!date.test(cells[0]))continue;
  add(Object.fromEntries(['date','description','dxCode','charges','adjustments','balances'].map((k,i)=>[k,cells[i]])));
 }
 // Text-viewer fallback: tab-separated rows, with all 6 cells present.
 // No positional guessing from a string of unlabelled dollar values.
 for(const line of text.split(/\r?\n/)){
  const cells=line.split(/\t| {3,}/).map(norm).filter(Boolean);
  if(cells.length!==6||!date.test(cells[0]))continue;
  add(Object.fromEntries(['date','description','dxCode','charges','adjustments','balances'].map((k,i)=>[k,cells[i]])));
 }
 for(const [key,label] of Object.entries({insuranceDue:'Insurance Due',patientDue:'Patient Due',totalBalance:'Total Balance'})){
  const match=text.match(new RegExp(label+'\\s*[:\\n]\\s*(-?\\$?[\\d,]+\\.\\d{2})','i'));
  data.totals[key]=match?.[1]||'';
 }
 if(!data.mrn)data.notes.push('MRN missing: do not match to another patient automatically.');
 if(!data.transactions.length)data.notes.push('Invoice visible, but transaction columns are not exposed as a supported structured row.');
 if(String(data.totals.totalBalance??'').trim()==='')data.notes.push('Total balance not detected; verify against SIS.');
 if(!data.patientName)data.notes.push('Patient name not detected.');
 const diagnostic={nativeTables:document.querySelectorAll('table').length,reportRows:document.querySelectorAll('[role="row"], .table-row, .report-row, .grid-row, .invoice-row').length,iframes:document.querySelectorAll('iframe').length,canvases:document.querySelectorAll('canvas').length,svgs:document.querySelectorAll('svg').length,pdfs:document.querySelectorAll('embed[type="application/pdf"],object[type="application/pdf"]').length,bodyTextLength:text.length,hasInvoiceHeading:/\bINVOICE\b/i.test(text),hasColumnHeadings:/Date[\s\S]{0,150}Description[\s\S]{0,150}(?:Charges|Adjustments)/i.test(text)};
 if(!data.transactions.length)return {ok:false,step:'parse',partial:data,diagnostic};
 return {ok:true,step:'done',data,diagnostic};
}
