// One date, one explicit user run. No scraping off other sites, no external transmission.
let cancelRequested=false;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function cancellationPending(){
 if(cancelRequested||monthCancel)return true;
 const flag=(await chrome.storage.session.get('ascanalystStop')).ascanalystStop;
 return flag===true;
}
async function throwIfStopped(){if(await cancellationPending())throw Error('Stopped by user');}

const batchRead=()=>chrome.storage.session.get('batchState').then(r=>r.batchState||{});
async function batchSave(changes){const before=await batchRead();const next={...before,...changes,updatedAt:new Date().toISOString()};await chrome.storage.session.set({batchState:next});return next}
const script=async(tabId,func,args=[])=>{await unifiedOrigin(tabId);const r=await chrome.scripting.executeScript({target:{tabId},func,args});return r[0]?.result};
async function waitUntil(check,timeout=12000){let elapsed=0;while(elapsed<timeout){await throwIfStopped();const x=await check().catch(()=>null);if(x)return x;await pause(300);elapsed+=300;}return null}
function extractTileMrn(lines,rawText=''){
 const list=(Array.isArray(lines)&&lines.length?lines:String(rawText||'').split(/\r?\n/)).map(x=>String(x||'').trim()).filter(Boolean);
 const hasGenderLine=list.some(x=>/^(?:male|female|m|f)$/i.test(x));
 for(let li=0;li<list.length;li++){
  const lm=list[li].match(/\bMRN\s*[:#]?\s*(\d{2,12})\b/i);
  if(lm)return lm[1];
  if(/^MRN\s*:?$/i.test(list[li])&&li+1<list.length&&/^\d{2,12}$/.test(list[li+1]))return list[li+1];
 }
 if(rawText){
  const rm=String(rawText).match(/\bMRN\s*[:#]?\s*(\d{2,12})\b/i);
  if(rm)return rm[1];
 }
 const digitCands=[];
 for(let li=0;li<list.length;li++){
  if(!/^\d{2,12}$/.test(list[li]))continue;
  const prev=li>0?list[li-1]:'';
  const next=li+1<list.length?list[li+1]:'';
  if(/\b(?:age|room|or|suite|count|cases?|qty|bed|bay|dur(?:ation)?)\s*:?$/i.test(prev))continue;
  if(/^(?:yrs?|y\/o|yo|years?|mins?|minutes?|hrs?|hours?|cases?)\b/i.test(next))continue;
  digitCands.push({val:list[li],len:list[li].length});
 }
 const longCands=digitCands.filter(c=>c.len>=4);
 if(longCands.length)return (longCands.find(c=>!/^(?:19|20)\d{2}$/.test(c.val))||longCands[0]).val;
 if(digitCands.length===1){
  const only=digitCands[0];
  if(!(hasGenderLine&&Number(only.val)>0&&Number(only.val)<=120)&&only.len>=3)return only.val;
 }
 return '';
}
function gridCases(){
 // Keep MRN parsing in sync with extractTileMrn() (self-contained for executeScript).
 const extractMrn=(lines,rawText='')=>{
  const list=(Array.isArray(lines)&&lines.length?lines:String(rawText||'').split(/\r?\n/)).map(x=>String(x||'').trim()).filter(Boolean);
  const hasGenderLine=list.some(x=>/^(?:male|female|m|f)$/i.test(x));
  for(let li=0;li<list.length;li++){
   const lm=list[li].match(/\bMRN\s*[:#]?\s*(\d{2,12})\b/i);
   if(lm)return lm[1];
   if(/^MRN\s*:?$/i.test(list[li])&&li+1<list.length&&/^\d{2,12}$/.test(list[li+1]))return list[li+1];
  }
  if(rawText){
   const rm=String(rawText).match(/\bMRN\s*[:#]?\s*(\d{2,12})\b/i);
   if(rm)return rm[1];
  }
  const digitCands=[];
  for(let li=0;li<list.length;li++){
   if(!/^\d{2,12}$/.test(list[li]))continue;
   const prev=li>0?list[li-1]:'';
   const next=li+1<list.length?list[li+1]:'';
   if(/\b(?:age|room|or|suite|count|cases?|qty|bed|bay|dur(?:ation)?)\s*:?$/i.test(prev))continue;
   if(/^(?:yrs?|y\/o|yo|years?|mins?|minutes?|hrs?|hours?|cases?)\b/i.test(next))continue;
   digitCands.push({val:list[li],len:list[li].length});
  }
  const longCands=digitCands.filter(c=>c.len>=4);
  if(longCands.length)return (longCands.find(c=>!/^(?:19|20)\d{2}$/.test(c.val))||longCands[0]).val;
  if(digitCands.length===1){
   const only=digitCands[0];
   if(!(hasGenderLine&&Number(only.val)>0&&Number(only.val)<=120)&&only.len>=3)return only.val;
  }
  return '';
 };
 const entries=[...document.querySelectorAll('.fc-timegrid-event.case-event')].filter(x=>x.getClientRects().length&&!x.classList.contains('block-event')&&!x.closest('.block-event'));
 const cases=entries.map((el,index)=>{
  const rawEl=el.querySelector('#schedule-event-title')||el;
  const rawText=rawEl.innerText||'';
  const lines=rawText.split('\n').map(x=>x.trim()).filter(Boolean);
  const mrn=extractMrn(lines,rawText);
  const appointmentId=el.getAttribute('data-event-id')||el.getAttribute('data-id')||el.getAttribute('data-appointment-id')||el.dataset?.appointmentId||null;
  return {index,appointmentId,mrn,title:lines.slice(0,3).join(' | '),raw:lines.join(' | ')};
 });
 const fullMonths=['January','February','March','April','May','June','July','August','September','October','November','December'];
 const abbrMonths=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
 const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
 const parseDateText=(raw)=>{
  const text=String(raw||'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
  if(!text||text.length>200)return null;
  let y=0,m=0,d=0;
  let match=text.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
  if(match){m=fullMonths.findIndex(x=>x.toLowerCase()===match[1].toLowerCase())+1;d=Number(match[2]);y=Number(match[3]);}
  else{
   match=text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+(\d{4})\b/i);
   if(match){m=abbrMonths.indexOf(match[1].toLowerCase().slice(0,3))+1;d=Number(match[2]);y=Number(match[3]);}
   else{
    match=text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if(match){y=Number(match[1]);m=Number(match[2]);d=Number(match[3]);}
    else{
     match=text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
     if(match){m=Number(match[1]);d=Number(match[2]);y=Number(match[3]);}
    }
   }
  }
  if(!y||m<1||m>12||d<1||d>new Date(Date.UTC(y,m,0)).getUTCDate())return null;
  const dt=new Date(Date.UTC(y,m-1,d));
  return `${weekdays[dt.getUTCDay()]} (${fullMonths[m-1]} ${String(d).padStart(2,'0')}, ${y})`;
 };
 const selectors=['#crDatePicker .date-picker-display','#crDatePicker','[id*="DatePicker"]','[class*="date-picker-display"]','[class*="date-picker"]','.fc-toolbar-title','[data-test-id*="date"]'];
 let dateString='';
 for(const sel of selectors){
  for(const el of document.querySelectorAll(sel)){
   const vals=[el.textContent,el.innerText,el.value,el.getAttribute?.('title'),el.getAttribute?.('aria-label')];
   for(const v of vals){const parsed=parseDateText(v);if(parsed){dateString=parsed;break;}}
   if(dateString)break;
  }
  if(dateString)break;
 }
 if(!dateString){
  const candidates=[];
  for(const e of document.querySelectorAll('body *')){
   if(!e.getClientRects().length)continue;
   if(e.closest('.fc-timegrid-event,.case-event,table,[role="gridcell"],[role="dialog"],.modal'))continue;
   const value=(e.innerText||e.textContent||'').replace(/\s+/g,' ').trim();
   if(!value||value.length>160)continue;
   const parsed=parseDateText(value);
   if(parsed)candidates.push({label:parsed,size:value.length});
  }
  candidates.sort((a,b)=>a.size-b.size);
  dateString=candidates[0]?.label||'';
 }
 return {cases,dateString};
}
function clickGridCase(idx,mrn,usedIndices=[]){
 const safeMrn=String(mrn||'').trim();
 if(!safeMrn)return {ok:false,reason:'Expected MRN is empty'};
 const escapedMrn=safeMrn.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const mrnRe=new RegExp('(?:^|\\D)'+escapedMrn+'(?:\\D|$)');
 const used=new Set(Array.isArray(usedIndices)?usedIndices.map(Number):[]);
 const els=[...document.querySelectorAll('.fc-timegrid-event.case-event')].filter(x=>x.getClientRects().length&&!x.classList.contains('block-event')&&!x.closest('.block-event'));
 let matchedIndex=-1;
 if(Number.isInteger(idx)&&idx>=0&&idx<els.length&&!used.has(idx)&&mrnRe.test(els[idx].innerText||'')){
  matchedIndex=idx;
 }else{
  matchedIndex=els.findIndex((e,i)=>!used.has(i)&&mrnRe.test(e.innerText||''));
 }
 if(matchedIndex<0)return {ok:false,reason:'Schedule tile for expected MRN was not found'};
 const el=els[matchedIndex];
 el.scrollIntoView({block:'center',inline:'nearest'});
 // FullCalendar binds its event selection to the anchor; click the actual anchor.
 el.click();
 return {ok:true,matchedIndex};
}
function popupForMRN(expectedMRN){
 // SIS creates a popover around the Facesheet icon. Restrict MRN lookup to
 // the smallest container that contains both the icon and the Case Details heading.
 const icons=[...document.querySelectorAll('#iconFacesheet')].filter(e=>e.getClientRects().length);
 for(const icon of icons){
  const li=icon.closest('li.case-details-div')||icon.closest('li');
  if(!li)continue;
  let node=li;
  for(let n=0;n<14&&node&&node!==document.body;n++,node=node.parentElement){
   const txt=(node.innerText||'').replace(/\u00a0/g,' ');
   if(!/Case Details/i.test(txt)||!/Patient Name/i.test(txt))continue;
   const match=txt.match(/(?:^|\n)\s*MRN\s*:?\s*(?:\n\s*)?(\d{2,12})(?=\s|$)/i);
   if(match){
    if(match[1]===String(expectedMRN))return {icon,li,mrn:match[1]};
    break; // Never take an icon from a different patient's popup.
   }
  }
 }
 return null;
}
function casePopup(expectedMRN){
 // Chrome scripting serializes this function into the SIS page: no external helpers.
 const icons=[...document.querySelectorAll('i#iconFacesheet')].filter(e=>e.getClientRects().length);
 for(const icon of icons){
  let node=icon.closest('li')||icon;
  for(let i=0;i<18&&node&&node!==document.body;i++,node=node.parentElement){
   const t=(node.innerText||'').replace(/\u00a0/g,' ');
   if(!/Case Details/i.test(t)||!/Patient Name/i.test(t))continue;
   const m=t.match(/\bMRN\s*:?\s*(\d{2,12})\b/i);
   if(m&&m[1]===String(expectedMRN))return {ready:true,mrn:m[1]};
   if(m)break;
  }
 }
 return null;
}
function casePopupDiagnostic(){
 const icons=[...document.querySelectorAll('#iconFacesheet')];
 return {icons:icons.length,visibleIcons:icons.filter(x=>x.getClientRects().length).length,caseDetailsVisible:/Case Details/i.test(document.body?.innerText||''),page:location.pathname};
}
function extractCaseDetails(expectedMRN){
 // Read only the currently-open Case Details card that independently verifies the expected MRN.
 // Do not retain DOB, phone or address; the case log only needs scheduling/OR fields.
 const visible=e=>{try{return !!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'}catch{return false}};
 const clean=v=>String(v??'').replace(/\u00a0/g,' ').replace(/[ \t]+/g,' ').trim();
 const icons=[...document.querySelectorAll('i#iconFacesheet')].filter(visible);
 let root=null, raw='';
 for(const icon of icons){
  let node=icon.closest('li')||icon;
  for(let i=0;i<18&&node&&node!==document.body;i++,node=node.parentElement){
   const t=(node.innerText||'').replace(/\u00a0/g,' ');
   if(!/Case Details/i.test(t)||!/Patient Name/i.test(t))continue;
   const m=t.match(/\bMRN\s*:?\s*(\d{2,12})\b/i);
   if(m&&m[1]===String(expectedMRN)){root=node;raw=t;break}
   if(m)break;
  }
  if(root)break;
 }
 if(!root)return {ok:false,reason:'Verified Case Details card not found for MRN '+expectedMRN};
 const lines=raw.split(/\r?\n/).map(clean).filter(Boolean);
 const labels=['Patient Name','MRN','Physician','Ref. Physician','Ref Physician','Anes. Type','Anes Type','Procedure','CPT','CPT Code','CPT Codes','Procedure Code','Procedure Codes','Diagnosis','Pre-Op Diagnosis','Pre-Op Dx','Preop Diagnosis','Preop Dx','ICD-10','ICD10','ICD-10 Code','ICD-10 Codes','Start Time','Actual Start','Actual Start Time','Actual End','Actual End Time','Wheels In','Wheels Out','OR Time In','OR Time Out','OR In','OR Out','Turnover','Turnover Time','Duration','Deposit','OR','Room','Location','Insurance','Primary Ins.','Primary Insurance','Payer','Status'];
 const isLabel=x=>labels.some(l=>new RegExp('^'+l.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*:?$','i').test(x));
 const valueAfter=(names)=>{
  for(const name of names){
   const re=new RegExp('^'+name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*:?\\s*(.*)$','i');
   for(let i=0;i<lines.length;i++){
    const m=lines[i].match(re);if(!m)continue;
    if(clean(m[1]))return clean(m[1]);
    for(let j=i+1;j<Math.min(lines.length,i+4);j++){
     if(isLabel(lines[j]))break;
     if(clean(lines[j]))return clean(lines[j]);
    }
   }
  }
  return '';
 };
 const durationRaw=valueAfter(['Duration']);
 const parseDurationMins=(raw)=>{
  const s=clean(raw||'');if(!s)return null;
  const hm=s.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)(?![a-z])(?:\s*(?:,|and)?\s*(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)(?![a-z]))?/i);
  if(hm)return Math.round(Number(hm[1])*60+(hm[2]?Number(hm[2]):0));
  const cm=s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if(cm)return Math.round(Number(cm[1])*60+Number(cm[2])+Number(cm[3]||0)/60);
  const dm=s.match(/(\d+(?:\.\d+)?)\s*(?:Minutes?|Mins?|Min|m)(?![a-z])/i);
  return dm?Math.round(Number(dm[1])):null;
 };
 const durationMinutes=parseDurationMins(durationRaw);
 const orTime=durationMinutes==null?'':durationMinutes%60===0?(durationMinutes/60)+'HRS':durationMinutes<60?durationMinutes+'MINS':(Math.floor(durationMinutes/60)+'HR '+(durationMinutes%60)+'MINS');
 const mrn=valueAfter(['MRN']).match(/\d{2,12}/)?.[0]||'';
 if(mrn!==String(expectedMRN))return {ok:false,reason:'Case Details MRN mismatch',mrn};
 const procedure=valueAfter(['Procedure']);
 const cptRaw=valueAfter(['CPT Codes','CPT Code','CPT','Procedure Codes','Procedure Code']);
 const cptSet=new Set();
 for(const m of cptRaw.matchAll(/\b(\d{4}[0-9A-Za-z])\b/g))cptSet.add(m[1].toUpperCase());
 for(const m of raw.matchAll(/\b(?:CPT(?:\s*Codes?)?|Procedure\s*Codes?)\s*[:#]?\s*([0-9A-Za-z]{5})\b/gi))cptSet.add(m[1].toUpperCase());
 if(!cptSet.size&&procedure){
  for(const m of procedure.matchAll(/(?:^|[\s(\[-])(\d{5})(?=$|[\s)\],;:-])/g))cptSet.add(m[1]);
 }
 const preOpDiagnosis=valueAfter(['Pre-Op Diagnosis','Pre-Op Dx','Preop Diagnosis','Preop Dx','ICD-10 Codes','ICD-10 Code','ICD-10','ICD10','Diagnosis']);
 const wheelsIn=valueAfter(['Wheels In','OR Time In','OR In']);
 const wheelsOut=valueAfter(['Wheels Out','OR Time Out','OR Out']);
 const actualStartTime=valueAfter(['Actual Start Time','Actual Start'])||wheelsIn;
 const actualEndTime=valueAfter(['Actual End Time','Actual End'])||wheelsOut;
 const turnoverTime=valueAfter(['Turnover Time','Turnover']);
 return {ok:true,mrn,
  patientName:valueAfter(['Patient Name']),
  physician:valueAfter(['Physician']),
  refPhysician:valueAfter(['Ref. Physician','Ref Physician']),
  anesthesia:valueAfter(['Anes. Type','Anes Type']),
  procedure,
  cptCodes:[...cptSet],
  preOpDiagnosis,
  startTime:valueAfter(['Start Time']),
  actualStartTime,
  actualEndTime,
  wheelsIn,
  wheelsOut,
  turnoverTime,
  durationRaw,durationMinutes,orTimeBooked:orTime,
  deposit:valueAfter(['Deposit']),
  orRoom:valueAfter(['OR','Room','Location']),
  primaryInsurance:valueAfter(['Primary Insurance','Primary Ins.','Insurance','Payer']),
  caseStatus:valueAfter(['Status'])
 };
}
function caseFacesheet(expectedMRN, strategy='label'){
 // Entire matching and click operation runs inside the SIS page document.
 const icons=[...document.querySelectorAll('i#iconFacesheet')].filter(e=>e.getClientRects().length);
 for(const icon of icons){
  let node=icon.closest('li')||icon, matching=false;
  for(let i=0;i<18&&node&&node!==document.body;i++,node=node.parentElement){
   const t=(node.innerText||'').replace(/\u00a0/g,' ');
   if(!/Case Details/i.test(t)||!/Patient Name/i.test(t))continue;
   const m=t.match(/\bMRN\s*:?\s*(\d{2,12})\b/i);
   matching=!!m&&m[1]===String(expectedMRN);
   break;
  }
  if(!matching)continue;
  const label=icon.closest('label'),li=icon.closest('li');
  const target=strategy==='icon'?icon:strategy==='item'?li:(label||icon);
  if(!target)return {ok:false,reason:'Facesheet target not found'};
  target.scrollIntoView({block:'nearest',inline:'nearest'});
  target.click();
  return {ok:true,reason:'Clicked '+strategy,target:target.tagName};
 }
 return {ok:false,reason:'Matching Case Details popup / MRN or visible Facesheet icon not found'};
}
function facesheetProbe(expectedMRN){
 const path=location.pathname;
 const mrn=(document.body?.innerText||'').match(/\bMRN\s*:?\s*(\d{2,12})\b/i)?.[1]||'';
 return {path,facesheet:/\/Facesheet\//i.test(path),ready:/\/Facesheet\//i.test(path)&&/Face Sheet/i.test(document.body?.innerText||''),mrn};
}

function pageReady(){return /\/Facesheet\//i.test(location.pathname)&&/Face Sheet/i.test(document.body?.innerText||'');}
function scheduleReady(){return document.querySelectorAll('.fc-timegrid-event.case-event').length>0;}
function scheduleSnapshot(){
 const grid=document.querySelector('.fc-timegrid-event.case-event');
 if(!grid)return null;
 const fullMonths=['January','February','March','April','May','June','July','August','September','October','November','December'];
 const abbrMonths=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
 const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
 const parseDateText=(raw)=>{
  const text=String(raw||'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
  if(!text||text.length>200)return null;
  let y=0,m=0,d=0;
  let match=text.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
  if(match){m=fullMonths.findIndex(x=>x.toLowerCase()===match[1].toLowerCase())+1;d=Number(match[2]);y=Number(match[3]);}
  else{
   match=text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+(\d{4})\b/i);
   if(match){m=abbrMonths.indexOf(match[1].toLowerCase().slice(0,3))+1;d=Number(match[2]);y=Number(match[3]);}
   else{
    match=text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if(match){y=Number(match[1]);m=Number(match[2]);d=Number(match[3]);}
    else{
     match=text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
     if(match){m=Number(match[1]);d=Number(match[2]);y=Number(match[3]);}
    }
   }
  }
  if(!y||m<1||m>12||d<1||d>new Date(Date.UTC(y,m,0)).getUTCDate())return null;
  const dt=new Date(Date.UTC(y,m-1,d));
  return `${weekdays[dt.getUTCDay()]} (${fullMonths[m-1]} ${String(d).padStart(2,'0')}, ${y})`;
 };
 const selectors=['#crDatePicker .date-picker-display','#crDatePicker','[id*="DatePicker"]','[class*="date-picker-display"]','[class*="date-picker"]','.fc-toolbar-title','[data-test-id*="date"]'];
 let dateString='';
 for(const sel of selectors){
  for(const el of document.querySelectorAll(sel)){
   const vals=[el.textContent,el.innerText,el.value,el.getAttribute?.('title'),el.getAttribute?.('aria-label')];
   for(const v of vals){const parsed=parseDateText(v);if(parsed){dateString=parsed;break;}}
   if(dateString)break;
  }
  if(dateString)break;
 }
 if(!dateString){
  const candidates=[];
  for(const e of document.querySelectorAll('body *')){
   if(!e.getClientRects().length)continue;
   if(e.closest('.fc-timegrid-event,.case-event,table,[role="gridcell"],[role="dialog"],.modal'))continue;
   const value=(e.innerText||e.textContent||'').replace(/\s+/g,' ').trim();
   if(!value||value.length>160)continue;
   const parsed=parseDateText(value);
   if(parsed)candidates.push({label:parsed,size:value.length});
  }
  candidates.sort((a,b)=>a.size-b.size);
  dateString=candidates[0]?.label||'';
 }
 // Keep MRN parsing in sync with extractTileMrn() (self-contained for executeScript).
 const extractMrn=(lines,rawText='')=>{
  const list=(Array.isArray(lines)&&lines.length?lines:String(rawText||'').split(/\r?\n/)).map(x=>String(x||'').trim()).filter(Boolean);
  const hasGenderLine=list.some(x=>/^(?:male|female|m|f)$/i.test(x));
  for(let li=0;li<list.length;li++){
   const lm=list[li].match(/\bMRN\s*[:#]?\s*(\d{2,12})\b/i);
   if(lm)return lm[1];
   if(/^MRN\s*:?$/i.test(list[li])&&li+1<list.length&&/^\d{2,12}$/.test(list[li+1]))return list[li+1];
  }
  if(rawText){
   const rm=String(rawText).match(/\bMRN\s*[:#]?\s*(\d{2,12})\b/i);
   if(rm)return rm[1];
  }
  const digitCands=[];
  for(let li=0;li<list.length;li++){
   if(!/^\d{2,12}$/.test(list[li]))continue;
   const prev=li>0?list[li-1]:'';
   const next=li+1<list.length?list[li+1]:'';
   if(/\b(?:age|room|or|suite|count|cases?|qty|bed|bay|dur(?:ation)?)\s*:?$/i.test(prev))continue;
   if(/^(?:yrs?|y\/o|yo|years?|mins?|minutes?|hrs?|hours?|cases?)\b/i.test(next))continue;
   digitCands.push({val:list[li],len:list[li].length});
  }
  const longCands=digitCands.filter(c=>c.len>=4);
  if(longCands.length)return (longCands.find(c=>!/^(?:19|20)\d{2}$/.test(c.val))||longCands[0]).val;
  if(digitCands.length===1){
   const only=digitCands[0];
   if(!(hasGenderLine&&Number(only.val)>0&&Number(only.val)<=120)&&only.len>=3)return only.val;
  }
  return '';
 };
 const entries=[...document.querySelectorAll('.fc-timegrid-event.case-event')].filter(x=>x.getClientRects().length&&!x.classList.contains('block-event')&&!x.closest('.block-event'));
 const mrns=entries.map(el=>{
  const rawEl=el.querySelector('#schedule-event-title')||el;
  const rawText=rawEl.innerText||'';
  const lines=rawText.split('\n').map(x=>x.trim()).filter(Boolean);
  return extractMrn(lines,rawText);
 });
 return {dateString,mrns};
}
function closeLedgerPreview(){
 // PrimeNG dialogs must be dismissed before navigation; avoid interacting with
 // the PDF viewer/Chrome extension itself.
 const dlg=[...document.querySelectorAll('.p-dialog[role="dialog"]')].find(x=>x.querySelector('iframe#reportViewer'));
 if(!dlg)return {closed:true,hadDialog:false};
 const btn=dlg.querySelector('button.p-dialog-header-close');
 if(!btn)return {closed:false,reason:'Preview dialog close control not found'};
 btn.click();
 return {closed:true,hadDialog:true};
}
function appBack(){window.history.back();return true;}
function scheduleGridLink(){
 // Use native Angular app navigation if SIS renders an actual Schedule Grid link.
 const nodes=[...document.querySelectorAll('a, li, button, [role="menuitem"], [routerlink], [ng-reflect-router-link]')].filter(x=>x.getClientRects().length);
 const a=nodes.find(x=>(x.innerText||'').trim()==='Schedule Grid');
 if(!a)return false;
 a.click();return true;
}
function appRouteToGrid(gridUrl){
 let target;
 try{target=new URL(gridUrl,location.href);}catch{return false;}
 if(target.origin!==location.origin)return false;
 if(/\/(facesheet|login|signin|sign-in|logout)\b/i.test(target.pathname))return false;
 // Request a router navigation via popstate, preserving the existing tab/document.
 // Angular can handle popstate; verify that the schedule grid actually appears afterward.
 history.pushState({ascanalystReturn:true},'',target.pathname+target.search+target.hash);
 dispatchEvent(new PopStateEvent('popstate',{state:history.state}));
 return true;
}
async function returnToOriginalSchedule(tabId, expectedDate, knownMRNs, gridUrl){
 const checked=async()=>{
  const snapshot=await script(tabId,scheduleSnapshot).catch(()=>null);
  if(!snapshot)return null;
  if(expectedDate){
   const expectedIso=typeof normalizeSISDate==='function'?normalizeSISDate(expectedDate):null;
   const actualIso=typeof normalizeSISDate==='function'?normalizeSISDate(snapshot.dateString):null;
   const datesMatch=(expectedIso&&actualIso)?(expectedIso===actualIso):(String(snapshot.dateString||'').trim()===String(expectedDate).trim());
   if(!datesMatch){
    throw Error('Schedule Grid date changed from '+expectedDate+' to '+(snapshot.dateString||'unknown')+'; stopped for safety');
   }
  }
  const missing=(knownMRNs||[]).filter(Boolean).filter(x=>!snapshot.mrns.includes(x));
  if(missing.length)throw Error('Schedule Grid missing queued MRNs: '+missing.join(', '));
  return snapshot;
 };
 if(await checked())return true;
 const before=await chrome.tabs.get(tabId);
 if(!/\/Facesheet\//i.test(before.url||''))throw Error('SIS is not on a Facesheet or Schedule Grid');
 const closing=await script(tabId,closeLedgerPreview).catch(e=>({closed:false,reason:e.message}));
 if(!closing?.closed)throw Error('Could not close ledger preview: '+closing?.reason);
 await pause(350);
 // The router normally adds a history entry when opening Facesheet.
 await script(tabId,appBack);
 for(let i=0;i<35;i++){
  await throwIfStopped();
  const snap=await checked();if(snap)return true;
  const tab=await chrome.tabs.get(tabId);
  if(!/^https:\/\/[^/]*siscomplete\.cloud\//i.test(tab.url||''))throw Error('Navigation left SIS; stopped');
  await pause(350);
 }
 // Angular router may use replaceUrl; first try its visible in-app navigation.
 const navigated=await script(tabId,scheduleGridLink).catch(()=>false);
 if(navigated){
  for(let i=0;i<35;i++){
   await throwIfStopped();
   const snap=await checked();if(snap)return true;
   await pause(350);
  }
 }
 // Last resort: request same-origin SPA routing without a browser-level reload.
 const spa=await script(tabId,appRouteToGrid,[gridUrl]).catch(()=>false);
 if(spa){
  for(let i=0;i<35;i++){
   await throwIfStopped();
   const snap=await checked();if(snap)return true;
   await pause(350);
  }
 }
 throw Error('SIS did not restore the original Schedule Grid using Back, sidebar navigation, or SPA route. Batch safely stopped; first invoice remains saved.');
}
function extractCaseIdFromFacesheet(expectedMRN='', expectedDate=''){
 // This function runs in the SIS tab via chrome.scripting.executeScript.
 // It must be self-contained: no closure variables or extension helpers.
 const visible=e=>!!e&&!!e.getClientRects().length;
 const clean=s=>String(s||'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
 const page=clean(document.body?.innerText||'');
 const faceMRN=page.match(/\bMRN\s*:?\s*(\d{2,12})\b/i)?.[1]||'';
 if(expectedMRN&&faceMRN&&faceMRN!==String(expectedMRN))return {ok:false,reason:'Facesheet MRN does not match scheduled MRN',mrn:faceMRN};
 const labels=[...document.querySelectorAll('body *')].filter(e=>visible(e)&&e.children.length===0&&/^(?:case\s*(?:id|#|number)|case\s*no\.?)\s*:?$/i.test(clean(e.textContent)));
 const candidates=[];
 const add=(text,source)=>{
  const t=clean(text);
  // Do not confuse the Case ID with MRN, CPT, dates, or other numbers.
  let m=t.match(/\bCase\s*(?:ID|#|Number|No\.?)[\s: #]*([A-Za-z0-9][A-Za-z0-9_-]{0,35})\b/i);
  if(m)candidates.push({id:m[1],source});
 };
 // SIS renders "Case ID: 262" as adjacent elements in Current Cases.
 for(const lab of labels){
  const parent=lab.parentElement;
  if(parent){
   add(parent.innerText||parent.textContent,'label-parent');
   if(lab.nextElementSibling)add('Case ID: '+clean(lab.nextElementSibling.innerText||lab.nextElementSibling.textContent),'label-sibling');
  }
  const next=lab.nextSibling;
  if(next&&next.nodeType===3)add('Case ID: '+clean(next.textContent),'label-next-text');
 }
 // Multiple current/past cases may be listed. Prefer row matching expectedDate before falling back to unique ID.
 for(const m of (document.body?.innerText||'').matchAll(/\bCase\s*(?:ID|#|Number|No\.?)[ \t]*:[ \t]*([A-Za-z0-9][A-Za-z0-9_-]{0,35})\b/gi))candidates.push({id:m[1],source:'visible-text'});
 const ids=[...new Set(candidates.map(x=>x.id).filter(Boolean))];
 if(ids.length===1)return {ok:true,id:ids[0],source:candidates.find(x=>x.id===ids[0]).source,mrn:faceMRN};
 if(ids.length>1&&expectedDate){
  const normDate=clean(expectedDate);
  const full=normDate.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
  const iso=normDate.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  const months=['january','february','march','april','may','june','july','august','september','october','november','december'];
  const y=iso?iso[1]:(full?full[3]:'');
  const mo=iso?Number(iso[2]):(full?months.indexOf(full[1].toLowerCase())+1:0);
  const dy=iso?Number(iso[3]):(full?Number(full[2]):0);
  if(y&&mo&&dy){
   const datePats=[
    new RegExp(`\\b${y}-${String(mo).padStart(2,'0')}-${String(dy).padStart(2,'0')}\\b`),
    new RegExp(`\\b0?${mo}\\/0?${dy}\\/${y}\\b`),
    new RegExp(`\\b${months[mo-1]}\\s+0?${dy},?\\s+${y}\\b`,'i')
   ];
   const rows=[...document.querySelectorAll('tr,[role="row"],li,.case-item,.card')].filter(visible);
   const matchedIds=new Set();
   for(const r of rows){
    const txt=clean(r.innerText||r.textContent||'');
    if(!datePats.some(p=>p.test(txt)))continue;
    const cm=txt.match(/\bCase\s*(?:ID|#|Number|No\.?)[\s:#]*([A-Za-z0-9][A-Za-z0-9_-]{0,35})\b/i);
    if(cm)matchedIds.add(cm[1]);
   }
   if(matchedIds.size===1){
    const only=[...matchedIds][0];
    return {ok:true,id:only,source:'expected-date-row',mrn:faceMRN};
   }
  }
 }
 return {ok:false,reason:ids.length?'Multiple SIS Case IDs found; cannot safely select a surgery':'Case ID not visible in Facesheet Current Cases',candidateCount:ids.length,mrn:faceMRN};
}
function extractMRNFromFacesheet(){const t=document.body?.innerText||'';return t.match(/\bMRN\s*:?\s*(\d{2,12})\b/i)?.[1]||'';}

// Read SIS-generated blob PDF in the original first-party page execution world.
// Chrome's built-in PDF extension is intentionally not accessed.
async function sisBlobPdfBytes(){
 // Select the newest *visible* SIS report viewer. An Angular dialog may leave
 // hidden/old reportViewer iframes in the DOM, particularly after batch runs.
 const visible = el => !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
 const frames=[...document.querySelectorAll('iframe#reportViewer, sis-report-viewer iframe, iframe[name="reportViewer"]')];
 const candidates=frames.filter(visible).reverse();
 if(!candidates.length) return {ok:false,reason:'No visible SIS Patient Ledger report iframe (Preview may still be loading)',diagnostic:{viewers:frames.length}};
 let last='';
 for(const iframe of candidates){
  const url=(iframe.getAttribute('src')||'').split('#')[0];
  if(!url || !url.startsWith('blob:'+location.origin+'/')){last='Visible report iframe does not have a same-origin blob URL';continue;}
  try{
   // A blob can be revoked while SIS is replacing the viewer. Retry by
   // inspecting the next visible iframe, never by hitting SIS internal APIs.
   const response=await fetch(url,{credentials:'same-origin'});
   if(!response.ok){last='PDF blob fetch returned HTTP '+response.status;continue;}
   const ab=await response.arrayBuffer();
   if(ab.byteLength<500||ab.byteLength>12_000_000){last='PDF file size outside 500 B–12 MB range';continue;}
   const bytes=new Uint8Array(ab);
   const sig=new TextDecoder('latin1').decode(bytes.subarray(0,16));
   if(!sig.startsWith('%PDF-')){last='Blob content is not a PDF';continue;}
   return {ok:true,bytes:Array.from(bytes),diagnostic:{viewers:frames.length,bytes:ab.byteLength}};
  }catch(e){last='Cannot read same-origin PDF blob: '+String(e?.message||e).slice(0,120);}
 }
 return {ok:false,reason:last||'SIS Patient Ledger PDF blob not available',diagnostic:{viewers:frames.length,visible:candidates.length}};
}
async function extractSISPdf(tabId){await unifiedOrigin(tabId);
 const results=await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:sisBlobPdfBytes});
 const r=results[0]?.result;
 if(!r?.ok)throw Error(r?.reason||'PDF not ready');
 return await SISPdfLedger.parse(new Uint8Array(r.bytes));
}

function previewStatus(){return {visible:/\bINVOICE\b/i.test(document.body?.innerText||'')&&/\bAdjustments\b/i.test(document.body?.innerText||''),frames:[...document.querySelectorAll('iframe')].map(x=>({src:x.getAttribute('src')?'set':'',visible:!!x.getClientRects().length}))};}
async function parseFrames(tabId,expectedMRN=''){
 const res=await chrome.scripting.executeScript({target:{tabId,allFrames:true},func:parseSISInvoice});
 const candidates=res.map(v=>v.result).filter(x=>x?.ok&&x.data?.transactions?.length);
 // A transaction table without an independently verified MRN is not an acceptable patient match.
 const valid=candidates.filter(x=>String(x.data.mrn||'').trim()===String(expectedMRN||'').trim() &&
   x.data.totals && Object.prototype.hasOwnProperty.call(x.data.totals,'totalBalance') &&
   String(x.data.totals.totalBalance).trim()!=='');
 return valid.sort((a,b)=>b.data.transactions.length-a.data.transactions.length)[0]||null;
}
async function readVerifiedLedger(tabId,expectedMRN){
 const limit=Date.now()+30000;let lastError='';
 while(Date.now()<limit){
  await throwIfStopped();
  // HTML report previews can be loaded without a PDF blob. Treat both as legitimate sources.
  try{
   const html=await parseFrames(tabId,expectedMRN);
   if(html)return {...html.data,sourceType:'SIS_HTML_PREVIEW'};
  }catch(e){lastError='HTML: '+String(e.message||e);}
  try{
   const pdf=await extractSISPdf(tabId);
   if(String(pdf.mrn||'').trim()===String(expectedMRN||'').trim()&&pdf.transactions?.length&&
       pdf.totals && String(pdf.totals.totalBalance??'').trim()!=='')return pdf;
   lastError='PDF returned incomplete financial data or patient identity mismatch';
  }catch(e){lastError='PDF: '+String(e.message||e);}
  await pause(700);
 }
 throw Error('Could not verify ledger transactions, MRN, and total balance after preview loaded. '+lastError);
}
async function startBatch(requestedTabId=null){
 const tab=requestedTabId?await chrome.tabs.get(requestedTabId):await unifiedTarget();
 if(!tab?.id||!/^https:\/\/[^/]*siscomplete\.cloud\//i.test(tab.url||''))return {ok:false,message:'Open SIS Schedule Grid first.'};
 const state=await batchRead();if(state.running)return {ok:false,message:'A batch is already running.'};
 await unifiedVerify(tab.id);
 if((await monthRead()).running||upcomingScanRunning)throw Error('Another legacy run active');
 const onGrid=await script(tab.id,()=>!!document.querySelector('.fc-timegrid-event.case-event'));
 if(!onGrid)return {ok:false,message:'Open SIS Schedule Grid with the surgeries for the intended date first.'};
 const start=await script(tab.id,gridCases);if(!start?.cases?.length)return {ok:false,message:'No cases detected in the visible date. Scroll/load Schedule Grid first.'};
 const seen=new Set();const cases=start.cases.filter(c=>{const key=c.appointmentId?('id|'+String(c.appointmentId)):(String(c.mrn||'').trim()+'|'+String(c.raw||'').trim());if(seen.has(key))return false;seen.add(key);return true});
 if(!start.dateString)return {ok:false,message:'Cannot identify the selected Schedule Grid date. Confirm the date heading is visible before starting.'};
 const quarantined=cases.filter(c=>!c.mrn).map(c=>({...c,status:'NEEDS_REVIEW',failedStage:'SCHEDULE',reason:'Schedule tile has no readable MRN; quarantined for manual review and not opened.'}));
 const known=cases.filter(c=>Boolean(c.mrn));
 cancelRequested=false;monthCancel=false;
 await chrome.storage.session.set({ascanalystStop:false});
 if(!known.length){
  await chrome.storage.session.set({batchState:{running:false,startedAt:new Date().toISOString(),finishedAt:new Date().toISOString(),dateLabel:start.dateString,cases,processed:quarantined,current:null,done:quarantined.length,total:cases.length,quarantinedCount:quarantined.length}});
  return {ok:true,message:`No tiles had a readable MRN on ${start.dateString}; quarantined ${quarantined.length} tile(s) as NEEDS_REVIEW.`};
 }
 await chrome.storage.session.set({batchState:{running:true,startedAt:new Date().toISOString(),dateLabel:start.dateString,cases,processed:quarantined,current:null,done:quarantined.length,total:cases.length,quarantinedCount:quarantined.length}});
 void runBatch(tab.id,tab.url,known).catch(async e=>{await batchSave({running:false,error:String(e.message||e),current:null})});
 return {ok:true,message:`Started ${known.length} scheduled case(s)${quarantined.length?` (${quarantined.length} MRN-less tile(s) quarantined as NEEDS_REVIEW)`:''} for ${start.dateString||'the currently displayed date'}.`};
}
async function runBatch(tabId,baseUrl,cases){
 const starting=await batchRead();
 const expectedDate=starting.dateLabel;
 const mrns=cases.map(c=>c.mrn).filter(Boolean);
 const usedIndices=[];
 for(const entry of cases){
  if(await cancellationPending())break;
  let status={...entry,status:'FAILED',reason:'Unknown issue',failedStage:'INITIAL',stages:[]};
  let stage='SCHEDULE';
  let lastMatchedIndex=-1;
  const advance=async(name)=>{await throwIfStopped();stage=name;status.stages.push(name);await batchSave({current:`${status.stages.length}. ${name} — ${entry.title}`})};
  try{
   await advance('SCHEDULE');
   // Navigations in Angular destroy the old document; recover safely from an
   // interrupted poll rather than assuming an unchanged DOM.
   await returnToOriginalSchedule(tabId,expectedDate,mrns,baseUrl);
   await unifiedVerify(tabId);
   await advance('CASE_DETAILS');
   let found=false;
   for(let attempt=0;attempt<2&&!found;attempt++){
    const selected=await script(tabId,clickGridCase,[entry.index,entry.mrn,usedIndices]);
    if(!selected?.ok)throw Error(selected?.reason||'Could not click scheduled case');
    if(Number.isInteger(selected.matchedIndex))lastMatchedIndex=selected.matchedIndex;
    found=!!await waitUntil(()=>script(tabId,casePopup,[entry.mrn]),9000);
    if(!found)await pause(650);
   }
   if(!found){
    const d=await script(tabId,casePopupDiagnostic).catch(()=>null);
    throw Error('Matching Case Details not detected after two tile clicks; diagnostic='+JSON.stringify(d));
   }
   const details=await script(tabId,extractCaseDetails,[entry.mrn]);
   if(!details?.ok)throw Error(details?.reason||'Case Details could not be extracted');
   const extraFields={
    caseDetails:details,
    surgeon:details.physician||'',
    refPhysician:details.refPhysician||'',
    primaryInsurance:details.primaryInsurance||'',
    orRoom:details.orRoom||'',
    procedure:details.procedure||'',
    cptCodes:Array.isArray(details.cptCodes)?details.cptCodes:[],
    preOpDiagnosis:details.preOpDiagnosis||'',
    anesthesia:details.anesthesia||'',
    startTime:details.startTime||'',
    actualStartTime:details.actualStartTime||'',
    actualEndTime:details.actualEndTime||'',
    wheelsIn:details.wheelsIn||'',
    wheelsOut:details.wheelsOut||'',
    turnoverTime:details.turnoverTime||'',
    durationMinutes:details.durationMinutes,
    orTimeBooked:details.orTimeBooked||'',
    deposit:details.deposit||''
   };
   status={...status,...extraFields};
   Object.assign(entry,extraFields);
   await advance('FACESHEET');
   let opened=false;
   const clickAttempts=[];
   for(const strategy of ['label','icon','item']){
    const current=await script(tabId,facesheetProbe,[entry.mrn]).catch(()=>null);
    if(current?.facesheet){opened=!!current.ready;break;}
    const go=await script(tabId,caseFacesheet,[entry.mrn,strategy]).catch(e=>({ok:false,reason:String(e.message||e)}));
    // The last argument explicitly selects the click target.
    // All strategies have different targets, so do not retry the same element.
    if(!go?.ok){clickAttempts.push(strategy+': '+(go.reason||'missing'));break;}
    clickAttempts.push(strategy+': clicked '+(go.target||''));
    opened=!!await waitUntil(async()=>{
     const t=await chrome.tabs.get(tabId);
     return /\/Facesheet\//i.test(t.url||'') && await script(tabId,pageReady).catch(()=>false);
    },strategy==='label'?4500:strategy==='icon'?4500:11000);
    if(opened)break;
   }
   if(!opened){
    const diag=await script(tabId,casePopupDiagnostic).catch(()=>null);
    throw Error('Facesheet did not open after click attempts ('+clickAttempts.join('; ')+'). '+JSON.stringify(diag));
   }
   const identity=await script(tabId,extractCaseIdFromFacesheet,[entry.mrn,expectedDate]);
   entry.caseId=identity?.ok?identity.id:'';
   entry.caseIdStatus=identity?.ok?'VERIFIED':'NEEDS_REVIEW';
   entry.caseIdReason=identity?.ok?'':(identity?.reason||'SIS Case ID could not be inspected');
   status.caseId=entry.caseId;status.caseIdStatus=entry.caseIdStatus;status.caseIdReason=entry.caseIdReason;
   const mrn=await script(tabId,extractMRNFromFacesheet);
   if(mrn&&mrn!==entry.mrn)throw Error('Facesheet MRN mismatch ('+mrn+')');
   await advance('PRINT_LEDGER_PREVIEW');
   const result=await script(tabId,automation);
   if(result?.step==='invoice-not-generated'){
    status={...status,status:'INVOICE_PENDING',invoiceStatus:'NOT_GENERATED',failedStage:'',reason:result.message||'SIS confirms invoice has not been generated'};
   } else if(!result?.ok&&!['invoice','parse','preview-loading'].includes(result?.step))throw Error(result?.message||'Print/Preview failed');
   if(status.status!=='INVOICE_PENDING'){
   await advance('LEDGER_EXTRACTION');
   const invoice=await readVerifiedLedger(tabId,entry.mrn);
   if(!invoice.transactions?.length)throw Error('No verified invoice transaction rows');
   status={...status,status:'COMPLETE',invoiceStatus:'EXTRACTED',reason:entry.caseId? '':'Invoice extracted; '+entry.caseIdReason,failedStage:'',invoice,caseId:entry.caseId,caseIdStatus:entry.caseIdStatus,caseIdReason:entry.caseIdReason};
   }
  }catch(e){
   status.failedStage=stage;
   status.reason=String(e.message||e).slice(0,500);
   if(!status.invoice)status.invoiceStatus='EXTRACTION_ERROR';
   if(status.caseId||status.caseDetails||status.invoice)status.status='NEEDS_REVIEW';
  }
  if(lastMatchedIndex>=0&&!usedIndices.includes(lastMatchedIndex))usedIndices.push(lastMatchedIndex);
  const prev=await batchRead();
  await batchSave({processed:[...(prev.processed||[]),status],done:(prev.processed||[]).length+1,current:null});
  if(await cancellationPending())break;
  try{
   await returnToOriginalSchedule(tabId,expectedDate,mrns,baseUrl);
  }catch(e){
   let recovered=false;
   let lastErr=e;
   try{
    await pause(1200);
    await throwIfStopped();
    const expectedIso=typeof normalizeSISDate==='function'?normalizeSISDate(expectedDate):null;
    if(expectedIso&&typeof alignGridDate==='function'&&typeof gridDate==='function'){
     const curGrid=await gridDate(tabId).catch(()=>null);
     if(curGrid?.iso&&curGrid.iso!==expectedIso){
      await alignGridDate(tabId,expectedIso).catch(()=>null);
      await pause(600);
     }
    }
    await returnToOriginalSchedule(tabId,expectedDate,mrns,baseUrl);
    recovered=true;
   }catch(e2){
    lastErr=e2;
   }
   if(!recovered){
    await batchSave({running:false,error:'Batch stopped on return (after retry): '+String(lastErr?.message||lastErr),haltedAt:(await batchRead()).done});
    break;
   }
  }
 }
 await batchSave({running:false,stopped:cancelRequested,current:null,finishedAt:new Date().toISOString()});
 // Uploads are deliberately triggered by the scheduled watcher or explicit user action.
 // Never upload from runBatch(): doing so races the scheduler and can duplicate requests.

}


// Monthly processor: start on the FIRST DAY of the target month already selected in SIS.
// The native SIS next-day arrow drives day changes; no direct route rewrites or forced reloads.
let monthCancel=false;
const monthsEnglish=['January','February','March','April','May','June','July','August','September','October','November','December'];
function dateFromGrid(){
 // Self-contained because chrome.scripting.executeScript serializes this function
 // into the SIS tab; closure variables from the extension are not available there.
 const names=['January','February','March','April','May','June','July','August','September','October','November','December'];
 const abbr=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
 const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
 const parseDate=(raw)=>{
  const text=String(raw||'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
  if(!text||text.length>200)return null;
  let year=0,month=0,day=0;
  let m=text.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
  if(m){month=names.findIndex(x=>x.toLowerCase()===m[1].toLowerCase())+1;day=Number(m[2]);year=Number(m[3]);}
  else{
   m=text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+(\d{4})\b/i);
   if(m){month=abbr.indexOf(m[1].toLowerCase().slice(0,3))+1;day=Number(m[2]);year=Number(m[3]);}
   else{
    m=text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if(m){year=Number(m[1]);month=Number(m[2]);day=Number(m[3]);}
    else{
     m=text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
     if(m){month=Number(m[1]);day=Number(m[2]);year=Number(m[3]);}
    }
   }
  }
  if(!year||month<1||month>12||day<1||day>new Date(Date.UTC(year,month,0)).getUTCDate())return null;
  const dt=new Date(Date.UTC(year,month-1,day));
  const label=`${weekdays[dt.getUTCDay()]} (${names[month-1]} ${String(day).padStart(2,'0')}, ${year})`;
  return {year,month,day,label};
 };
 const selectors=['#crDatePicker .date-picker-display','#crDatePicker','[id*="DatePicker"]','[class*="date-picker-display"]','[class*="date-picker"]','.fc-toolbar-title','[data-test-id*="date"]'];
 for(const sel of selectors){
  for(const el of document.querySelectorAll(sel)){
   const candidates=[el.innerText,el.textContent,el.value,el.getAttribute?.('title'),el.getAttribute?.('aria-label')];
   for(const raw of candidates){const parsed=parseDate(raw);if(parsed)return parsed;}
  }
 }
 const hits=[];
 for(const e of document.querySelectorAll('body *')){
  if(!e.getClientRects().length)continue;
  if(e.closest('.fc-timegrid-event,.case-event,table,[role="gridcell"],[role="dialog"],.modal'))continue;
  const txt=(e.innerText||e.textContent||'').replace(/\s+/g,' ').trim();
  if(!txt||txt.length>160)continue;
  const parsed=parseDate(txt);
  if(parsed)hits.push({parsed,size:txt.length});
 }
 hits.sort((a,b)=>a.size-b.size);
 return hits[0]?.parsed||null;
}
function nextGridDay(){
 if(!document.querySelector('#crDatePicker'))return {ok:false,reason:'Schedule Grid date picker missing'};
 const next=document.querySelector('#crIconAddDay');
 if(!next||!next.getClientRects().length)return {ok:false,reason:'SIS next-day control unavailable'};
 next.click();return {ok:true};
}
async function monthRead(){return (await chrome.storage.session.get('monthState')).monthState||{}}
async function monthSave(delta){
 const prior=await monthRead();const next={...prior,...delta,updatedAt:new Date().toISOString()};
 await chrome.storage.session.set({monthState:next});
 // Persist only completed checkpoints in durable storage. Avoid saving in-flight PHI state.
 if(!next.running || (Array.isArray(delta.visitedDates) && delta.visitedDates.length)){
  await chrome.storage.session.set({monthCheckpoint:{...next,running:false}});
 }
 return next;
}
async function startMonth(req){
 const tab=await unifiedTarget();
 if(!tab?.id||!/^https:\/\/[^/]*siscomplete\.cloud\//i.test(tab.url||''))return {ok:false,message:'Open SIS Schedule Grid first.'};
 if((await batchRead()).running||(await monthRead()).running)return {ok:false,message:'An extraction is already running'};
 await unifiedVerify(tab.id);
 if(upcomingScanRunning)throw Error('Booking run active');
 const date=await script(tab.id,dateFromGrid);
 if(!date)return {ok:false,message:'Cannot read SIS Schedule Grid date. Verify that Schedule Grid is open and the visible heading is formatted like Monday (August 03, 2026).'};
 const wanted=String(req.month||'');
 if(wanted!==`${date.year}-${String(date.month).padStart(2,'0')}`)return {ok:false,message:'Chosen month does not match SIS Schedule Grid date.'};
 // The calendar can disable weekends and non-operating days. Start at the first selectable
 // date in the month. The first week is a guardrail against accidentally omitting half a month.
 const checkpoint=(await chrome.storage.session.get('monthCheckpoint')).monthCheckpoint;
 const resume=!!(req.resume && checkpoint?.mode!=='range' && checkpoint?.month===wanted && (checkpoint.visitedDates||[]).length);
 if(!resume&&date.day>7)return {ok:false,message:'Choose the FIRST selectable day of the month; or use Resume saved month at the next unprocessed available date.'};
 if(resume){
  const visits=checkpoint.visitedDates||[];
  const selected=`${wanted}-${String(date.day).padStart(2,'0')}`;
  const last=visits[visits.length-1];
  if(selected<=last)return {ok:false,message:`Select an unprocessed SIS date after ${last} before resuming. Saved data remains intact.`};
  if((checkpoint.processed||[]).some(x=>x.dayISO===selected))return {ok:false,message:'The selected date has saved case records. Choose the next date to avoid duplicated records.'};
 }
 monthCancel=false;cancelRequested=false;
 await chrome.storage.session.set({ascanalystStop:false});
 const maxDay=new Date(date.year,date.month,0).getDate();
 const prefix=`${date.year}-${String(date.month).padStart(2,'0')}-`;
 const before=Array.from({length:date.day-1},(_,i)=>prefix+String(i+1).padStart(2,'0'));
 await chrome.storage.session.set({monthState:resume?{...checkpoint,running:true,error:null,stopped:false,finishedAt:null,current:`Resuming at ${date.label}`,activeDate:null}:{running:true,month:wanted,processed:[],daysDone:0,daysTotal:maxDay,visitedDates:[],skippedDates:[],unverifiedEarlierDates:before,current:`Starting at ${date.label}`,startedAt:new Date().toISOString()}});
 void runMonth(tab.id,date).catch(async e=>{const stopped=await cancellationPending();await monthSave({running:false,stopped,error:stopped?'Stopped by user':String(e.message||e),current:stopped?'Stopped by user':'Monthly run failed',activeDate:null});});
 return {ok:true,message:'Monthly run started. Dates before the selected first operating day will be marked unverified.'};
}
async function nextAvailableGridDate(tabId,prior){
 await throwIfStopped();
 const tick=await script(tabId,nextGridDay);
 if(!tick?.ok)throw Error(tick?.reason||'Could not advance SIS calendar');
 // SIS may skip disabled Fridays/weekends, so read the actual next displayed date.
 const next=await waitUntil(async()=>{
  const d=await script(tabId,dateFromGrid).catch(()=>null);
  if(!d)return false;
  const old=new Date(Date.UTC(prior.year,prior.month-1,prior.day)).getTime();
  const now=new Date(Date.UTC(d.year,d.month-1,d.day)).getTime();
  return now>old?d:false;
 },15000);
 if(!next)throw Error(`SIS next-day arrow did not advance beyond ${prior.label}. The month run stopped safely.`);
 return next;
}
async function runMonth(tabId,start){
 const maxDay=new Date(start.year,start.month,0).getDate();
 let expected=start;
 const monthKey=`${start.year}-${String(start.month).padStart(2,'0')}`;
 for(let iteration=0;iteration<maxDay+7;iteration++){
  if(await cancellationPending())break;
  await unifiedVerify(tabId);
  const cur=await script(tabId,dateFromGrid).catch(()=>null);
  if(!cur||cur.year!==expected.year||cur.month!==expected.month||cur.day!==expected.day)throw Error(`Unexpected schedule date; expected ${expected.label}. Stopped to avoid incorrect case matching.`);
  if(cur.month!==start.month||cur.year!==start.year)break;
  const iso=`${monthKey}-${String(cur.day).padStart(2,'0')}`;
  await monthSave({current:`Processing ${cur.label}`,activeDate:iso});
  await throwIfStopped();
  const stableGrid=await waitForVerifiedBookingGrid(tabId,iso);
  if(!['rows','verified_empty'].includes(stableGrid.kind))throw Error('Grid coverage not verified for '+iso);
  const dayGrid=await script(tabId,gridCases);
  if(!dayGrid)throw Error('Could not read Schedule Grid');
  const cases=dayGrid.cases||[];
  if(stableGrid.kind==='rows'&&!cases.length)throw Error('Grid rows not decoded for '+iso);
  // Never assume an MRN-less appointment identifies a patient. Record it for
  // review and continue only with cases whose displayed MRN can be verified.
  const unknown=cases.filter(c=>!c.mrn).map(c=>({...c,scheduleDate:dayGrid.dateString,dayISO:iso,status:'NEEDS_REVIEW',failedStage:'SCHEDULE',reason:'Schedule appointment has no readable MRN; not opened or extracted'}));
  const known=cases.filter(c=>!!c.mrn);
  const old=(await monthRead()).processed||[];
  if((await monthRead()).visitedDates?.includes(iso))throw Error(`Date ${iso} is already completed in saved checkpoint`);
  if(known.length){
   if(!dayGrid.dateString)throw Error('Could not verify day heading');
   await chrome.storage.session.set({batchState:{running:true,source:'month',dateLabel:dayGrid.dateString,cases:known,processed:[],current:null,done:0,total:known.length}});
   await runBatch(tabId,(await chrome.tabs.get(tabId)).url,known);
   const oneDay=await batchRead();
   const records=(oneDay.processed||[]).map(r=>({...r,scheduleDate:dayGrid.dateString,dayISO:iso}));
   await monthSave({processed:[...old,...records,...unknown]});
   if(oneDay.error||oneDay.processed?.length!==known.length)throw Error(`${cur.label} incomplete: ${oneDay.error||'not all cases processed'}. Saved records retained.`);
  } else if(unknown.length){
   await monthSave({processed:[...old,...unknown]});
  }
  await throwIfStopped();
  const state=await monthRead();
  await monthSave({daysDone:cur.day,visitedDates:[...(state.visitedDates||[]),iso],current:`Completed ${cur.label} (${cases.length} scheduled cases)`});
  if(cur.day===maxDay)break;
  const next=await nextAvailableGridDate(tabId,cur);
  if(next.year!==start.year||next.month!==start.month){
   // Record trailing unobserved dates; do not treat them as zero activity.
   const trailing=Array.from({length:maxDay-cur.day},(_,i)=>monthKey+'-'+String(cur.day+i+1).padStart(2,'0'));
   const st=await monthRead();await monthSave({skippedDates:[...(st.skippedDates||[]),...trailing]});break;
  }
  if(next.day<=cur.day)throw Error('SIS did not advance to a later date');
  const gaps=[];
  for(let missing=cur.day+1;missing<next.day;missing++)gaps.push(`${monthKey}-${String(missing).padStart(2,'0')}`);
  if(gaps.length){const st=await monthRead();await monthSave({skippedDates:[...(st.skippedDates||[]),...gaps]});}
  expected=next;
  await pause(650);
 }
 const final=await monthRead();
 const stopped=await cancellationPending();
 await monthSave({running:false,finishedAt:new Date().toISOString(),stopped,stopRequested:false,activeDate:null,current:stopped?'Monthly run stopped by user':'Monthly run finished',daysDone:final.daysDone||0});
}
chrome.runtime.onMessage.addListener((req,sender,reply)=>{
 if(!req?.type||!['BATCH_START','BATCH_STOP','MONTH_START','MONTH_STOP'].includes(req.type))return false;
 if(sender?.id!==chrome.runtime.id||!sender.url?.startsWith(chrome.runtime.getURL('')))return false;
 if(req.type==='BATCH_START'){startBatch().then(reply).catch(e=>reply({ok:false,message:String(e.message||e)}));return true;}
 if(req.type==='BATCH_STOP'){cancelRequested=true;monthCancel=true;chrome.storage.session.set({ascanalystStop:true}).then(()=>reply({ok:true,message:'Stop requested'})).catch(e=>reply({ok:false,message:String(e)}));return true;}
 if(req.type==='MONTH_START'){startMonth(req).then(reply).catch(e=>reply({ok:false,message:e.message}));return true;}
 if(req.type==='MONTH_STOP'){
  monthCancel=true;cancelRequested=true;
  (async()=>{
   await chrome.storage.session.set({ascanalystStop:true});
   const state=await monthRead();
   if(state.running)await monthSave({stopRequested:true,current:'Stopping monthly run…'});
   reply({ok:true,message:state.running?'Stop requested. Finishing current operation.':'No active monthly run.'});
  })().catch(e=>reply({ok:false,message:String(e.message||e)}));
  return true;
 }
 return false;
});

// v4: allow scheduler to request the same verified daily batch used by the UI.
chrome.runtime.onMessage.addListener((req,sender,reply)=>{
 if(req?.type!=='SCHEDULED_BATCH_START')return false;
 if(sender?.id!==chrome.runtime.id||!sender.url?.startsWith(chrome.runtime.getURL('')))return false;
 startBatch(req.tabId||null).then(reply).catch(e=>reply({ok:false,message:String(e?.message||e)}));
 return true;
});
