// ASCANALYST v4 authenticated uploader + MV3 daily alarms. No embedded secret/service-role key.
const SYNC_KEY='ascanalystSyncConfig', AUTH_KEY='ascanalystAuth';
const getConfig=async()=> (await chrome.storage.local.get(SYNC_KEY))[SYNC_KEY]||{};
const saveStatus=async(status)=>chrome.storage.session.set({ascanalystLastSyncStatus:status,ascanalystLastStatusAt:new Date().toISOString()});
const parseUrl=x=>{const raw=String(x||'').trim();if(!raw)throw Error('Supabase Project URL is missing. Open Cloud settings, enter the project URL, and Save configuration.');let u;try{u=new URL(raw)}catch{throw Error('Supabase Project URL is invalid. Expected https://PROJECT.supabase.co (save it in Cloud settings).')}if(u.protocol!=='https:'||!/^[-a-z0-9]+\.supabase\.co$/i.test(u.hostname)||u.pathname!=='/'||u.search||u.hash)throw Error('Use a valid https://PROJECT.supabase.co/ URL');if(u.username||u.password||u.port)throw Error("Invalid project origin");return u.origin};
const checkConfig=c=>{parseUrl(c.url);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c.facilityId||''))throw Error('A valid facility UUID is required');if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(c.time))throw Error('Invalid local daily time');if(!c.key||c.key.length<15||/service_role|sb_secret_/i.test(c.key))throw Error('Use a publishable/anon key, never a secret/service-role key');if(c.key.split('.').length===3){let role;try{const b=c.key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');role=JSON.parse(atob(b)).role;}catch{throw Error('Invalid public API key');}if(role!=='anon')throw Error('Only an anon JWT or publishable key is allowed');}};
const authHeaders=c=>({'Content-Type':'application/json','apikey':c.key});
async function session(){return (await chrome.storage.session.get(AUTH_KEY))[AUTH_KEY]||null}
function sameConnection(a,b){const canonical=x=>{try{return parseUrl(x)}catch{return String(x||'').trim().replace(/\/$/,'')}};return canonical(a.url)===canonical(b.url)&&String(a.key||'').trim()===String(b.key||'').trim()}
async function verifiedSessionStatus(c){const stored=await session();if(!stored)return {loggedIn:false,authStatus:'signed_out'};try{const access=await token(c);if(!access)return {loggedIn:false,authStatus:'signed_out'};return {loggedIn:true,authStatus:'active'}}catch(e){return {loggedIn:false,authStatus:'refresh_failed',authMessage:String(e.message||e)}}}
async function login(email,password){const c=await getConfig();checkConfig({...c,time:c.time||'08:00'});await unifiedCloudGuard(c);const res=await fetch(`${parseUrl(c.url)}/auth/v1/token?grant_type=password`,{method:'POST',headers:authHeaders(c),body:JSON.stringify({email,password}),cache:'no-store'});const data=await res.json();if(!res.ok||!data.access_token)throw Error('Authentication failed');await chrome.storage.session.set({[AUTH_KEY]:{access_token:data.access_token,refresh_token:data.refresh_token,expires_at:Date.now()+data.expires_in*1000}});return {ok:true,message:'Signed in. Session will be refreshed automatically in this Chrome profile.'};}
async function token(c){let s=await session();if(!s)throw Error('Sign in to Supabase first');if(s.expires_at>Date.now()+60000)return s.access_token;if(!s.refresh_token)throw Error('Sign in again');const response=await fetch(`${parseUrl(c.url)}/auth/v1/token?grant_type=refresh_token`,{method:'POST',headers:authHeaders(c),body:JSON.stringify({refresh_token:s.refresh_token}),cache:'no-store'});const r=await response.json();if(!response.ok||!r.access_token)throw Error('Session expired; sign in again');await chrome.storage.session.set({[AUTH_KEY]:{access_token:r.access_token,refresh_token:r.refresh_token,expires_at:Date.now()+r.expires_in*1000}});return r.access_token;}
let uploadInProgress=false;
async function uploadDaily(){if(uploadInProgress)throw Error('Upload already running');uploadInProgress=true;try{const c=await getConfig();checkConfig(c);await unifiedCloudGuard(c);if(!c.allowPhi)throw Error('Uploads disabled: confirm compliance prerequisites in settings');let auth=await token(c);const s=(await chrome.storage.session.get('batchState')).batchState||{};if(s.running)throw Error('Daily extraction still running');if(s.error||s.haltedAt||s.stopped)throw Error('Daily extraction incomplete; review audit before cloud upload');if(!s.processed?.length)throw Error('No completed daily batch in current session');if(s.source==='range'||s.source==='month')throw Error('Range/month subsets cannot be uploaded as a complete daily batch');if(s.processed.some(x=>x.status==='NEEDS_REVIEW'))throw Error('Resolve review items before uploading daily batch');
 const completed=s.processed.length===s.total&&!s.error&&!s.haltedAt&&!s.stopped;
 if(s.processed.some(x=>!['COMPLETE','INVOICE_PENDING','NEEDS_REVIEW'].includes(x.status)))throw Error('Batch contains failed extraction cases; review before upload');
 if(!completed)throw Error('Batch not complete; cannot upload');
 if(!normalizeSISDate(s.dateLabel))throw Error('Batch date invalid; upload blocked');
 const fingerprint=`${c.facilityId}|${normalizeSISDate(s.dateLabel)}|${s.processed.length}|${s.finishedAt||''}`;
 const last=(await chrome.storage.local.get('ascanalystLastUploadedBatch')).ascanalystLastUploadedBatch;
 if(last===fingerprint)throw Error('This exact batch was already uploaded; refusing duplicate upload');
 const records=s.processed.map(r=>({status:r.status,mrn:r.mrn,case_id:r.caseId||null,title:r.title||'',schedule_date:normalizeSISDate(s.dateLabel)||'',case_details:r.caseDetails?.ok?r.caseDetails:null,invoice:r.status==='COMPLETE'?r.invoice:null,stage:r.failedStage||null,error:r.reason||null,case_id_status:r.caseIdStatus||null,case_id_reason:r.caseIdReason||null,invoice_status:r.invoiceStatus||null}));const response=await fetch(`${parseUrl(c.url)}/functions/v1/ingest-cases`,{method:'POST',headers:{...authHeaders(c),Authorization:`Bearer ${auth}`},body:JSON.stringify({facility_id:c.facilityId,source:'daily',date_label:normalizeSISDate(s.dateLabel),records}),cache:'no-store'});const r=await response.json().catch(()=>({}));if(!response.ok)throw Error(`Upload failed (${response.status}): ${r.error||'server error'}`);if(r.failed)throw Error(`Server reported ${r.failed} ingest failures; inspect Edge Function logs`);if((Number(r.accepted||0)+Number(r.review||0)+Number(r.failed||0))!==records.length)throw Error('Server case counts do not match submitted records; ingestion may be partially applied. Inspect run audit before retrying');
 await chrome.storage.local.set({ascanalystLastUploadedBatch:fingerprint});
 await saveStatus(`Supabase: ${r.accepted||0} stored, ${r.review||0} require review, ${r.failed||0} failed of ${records.length} submitted (${s.dateLabel}).`);return r;}finally{uploadInProgress=false;}}
async function downloadCloudMonth(month){const c=await getConfig();checkConfig(c);await unifiedCloudGuard(c);if(!c.allowPhi)throw Error('Compliance confirmation required');if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||''))throw Error('Choose a month');const t=await token(c);const response=await fetch(`${parseUrl(c.url)}/functions/v1/export-cases`,{method:'POST',headers:{...authHeaders(c),Authorization:`Bearer ${t}`},body:JSON.stringify({facility_id:c.facilityId,month}),cache:'no-store'});const result=await response.json();if(!response.ok)throw Error(result.error||'Export failed');await chrome.storage.session.set({monthState:{month,processed:result.records,finishedAt:new Date().toISOString(),running:false,source:'supabase'}});return {ok:true,message:`Loaded ${result.records.length} cloud cases. Choose Completed monthly extraction in Excel import source.`};}
// Daily scheduling uses facility time in America/New_York, including DST transitions.
function normalizeSISDate(value){
 const x=String(value||'').trim();
 if(/^\d{4}-\d{2}-\d{2}$/.test(x))return x;
 const match=x.match(/(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)?\s*\(?\s*(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s*(\d{4})\s*\)?/i);
 if(!match)return null;
 const months=['january','february','march','april','may','june','july','august','september','october','november','december'];
 return `${match[3]}-${String(months.indexOf(match[1].toLowerCase())+1).padStart(2,'0')}-${match[2].padStart(2,'0')}`;
}
const FACILITY_TZ='America/New_York';
const DAILY_ALARM='ascanalyst-daily';
const WATCH_ALARM='ascanalyst-daily-watch';
const BOOKINGS_ALARM='ascanalyst-upcoming-bookings';
function floridaParts(at=new Date()){
 const ps=new Intl.DateTimeFormat('en-US',{timeZone:FACILITY_TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(at);
 const d=Object.fromEntries(ps.filter(v=>v.type!=='literal').map(v=>[v.type,v.value]));
 return {iso:`${d.year}-${d.month}-${d.day}`,hour:+d.hour,minute:+d.minute};
}
function previousFloridaDay(at=new Date()){
 const today=floridaParts(at).iso;
 const [y,m,d]=today.split('-').map(Number);
 const previous=new Date(Date.UTC(y,m-1,d-1));
 return {iso:previous.toISOString().slice(0,10),weekday:previous.getUTCDay()};
}
function nextFloridaAlarm(time,now=new Date()){
 const [h,m]=time.split(':').map(Number);
 // Search in UTC minutes, comparing localized civil time: works across DST transitions.
 let candidate=new Date(Math.ceil((now.getTime()+1000)/60000)*60000);
 for(let n=0;n<60*49;n++,candidate=new Date(candidate.getTime()+60000)){
  const local=floridaParts(candidate);
  if(local.hour===h&&local.minute===m)return candidate.getTime();
 }
 throw Error('Cannot resolve next facility-time alarm');
}
async function scheduleAlarm(c){
 await chrome.alarms.clear(DAILY_ALARM);
 if(!c.enabled){await chrome.alarms.clear(BOOKINGS_ALARM);return;}
 await chrome.alarms.create(BOOKINGS_ALARM,{when:nextFloridaAlarm('08:30')});
 await chrome.alarms.create(DAILY_ALARM,{when:nextFloridaAlarm(c.time||'08:00')});
}
const pauseFor=ms=>new Promise(r=>setTimeout(r,ms));
async function gridDate(tabId){
 const r=await chrome.scripting.executeScript({target:{tabId},func:()=>{
  const fullMonths=['january','february','march','april','may','june','july','august','september','october','november','december'];
  const abbrMonths=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
  const toIso=(raw)=>{
   const text=String(raw||'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
   if(!text||text.length>200)return null;
   let y=0,m=0,d=0;
   let match=text.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
   if(match){m=fullMonths.indexOf(match[1].toLowerCase())+1;d=Number(match[2]);y=Number(match[3]);}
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
   return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  };
  const selectors=['#crDatePicker .date-picker-display','#crDatePicker','[id*="DatePicker"]','[class*="date-picker-display"]','[class*="date-picker"]','.fc-toolbar-title','[data-test-id*="date"]'];
  let iso=null;
  for(const sel of selectors){
   for(const el of document.querySelectorAll(sel)){
    for(const v of [el.textContent,el.innerText,el.value,el.getAttribute?.('title'),el.getAttribute?.('aria-label')]){
     const parsed=toIso(v);if(parsed){iso=parsed;break;}
    }
    if(iso)break;
   }
   if(iso)break;
  }
  if(!iso){
   const hits=[];
   for(const e of document.querySelectorAll('body *')){
    if(!e.getClientRects().length)continue;
    if(e.closest('.fc-timegrid-event,.case-event,table,[role="gridcell"],[role="dialog"],.modal'))continue;
    const txt=(e.innerText||e.textContent||'').replace(/\s+/g,' ').trim();
    if(!txt||txt.length>160)continue;
    const parsed=toIso(txt);
    if(parsed)hits.push({iso:parsed,size:txt.length});
   }
   hits.sort((a,b)=>a.size-b.size);
   iso=hits[0]?.iso||null;
  }
  const hasGrid=Boolean(document.querySelector('#crDatePicker,.fc-timegrid,.fc-timegrid-event,.case-event,[class*="date-picker"]'));
  return {iso,grid:hasGrid,events:document.querySelectorAll('.fc-timegrid-event.case-event').length};
 }});
 return r[0]?.result||{iso:null,grid:false};
}
async function alignGridDate(tabId,target){
 // Used by scheduled runs and restoration. Never bounce forever around an
 // unavailable SIS calendar date (e.g. Friday jumping to Monday).
 const transitions=new Set();
 for(let n=0;n<90;n++){
  await unifiedVerify(tabId);
  const g=await gridDate(tabId);
  if(!g.iso)throw Error('SIS Schedule Grid date is not visible');
  if(g.iso===target){await pauseFor(900);return await gridDate(tabId);}
  const selector=g.iso>target?'#crIconLeft':'#crIconAddDay';
  const transition=`${g.iso}|${selector}`;
  if(transitions.has(transition))throw Error(`SIS cannot select ${target}: calendar repeated ${g.iso}. Pick an available date manually; no further automatic back-and-forth.`);
  transitions.add(transition);
  const result=await chrome.scripting.executeScript({target:{tabId},func:(sel)=>{const button=document.querySelector(sel);if(!button||!button.getClientRects().length)return false;button.click();return true},args:[selector]});
  if(!result[0]?.result)throw Error(`SIS calendar navigation ${selector} unavailable`);
  const next=await waitForGridDay(tabId,g.iso).catch(()=>null);
  if(!next?.iso)throw Error(`SIS calendar did not move away from ${g.iso}`);
 }
 throw Error('SIS Schedule Grid could not be aligned after 90 distinct steps');
}
async function seekBookingStartForward(tabId,start,end){
 // Critical: do not seek an unavailable Friday by moving backward from Monday.
 // Scan the actual selectable days and label any missing civil dates UNVERIFIED.
 const observed=new Set();
 for(let attempts=0;attempts<100;attempts++){
  await unifiedVerify(tabId);
  const g=await gridDate(tabId);
  if(!g.iso)throw Error('SIS Schedule Grid date is not visible');
  if(g.iso>=start){if(g.iso>end)throw Error(`SIS shows ${g.iso}, beyond the requested booking range; manually select today or an earlier available SIS date.`);return g;}
  if(observed.has(g.iso))throw Error(`SIS date navigation repeated ${g.iso}; stopped to prevent back-and-forth.`);
  observed.add(g.iso);
  const response=await chrome.scripting.executeScript({target:{tabId},func:()=>{const b=document.querySelector('#crIconAddDay');if(!b||!b.getClientRects().length)return false;b.click();return true;}});
  if(!response[0]?.result)throw Error('SIS next-day arrow unavailable');
  const next=await waitForGridDay(tabId,g.iso);
  if(next.iso<=g.iso)throw Error(`SIS moved backward or stayed on ${next.iso}; stopped safely.`);
 }
 throw Error('SIS could not reach the booking start range using forward navigation');
}
async function recordDailyResult(day,status,message){
 await chrome.storage.local.set({ascanalystLastScheduledDay:day,ascanalystScheduledResult:{day,status,at:new Date().toISOString()}});
 await saveStatus(message);
}
async function startScheduledDaily(){
 const c=await getConfig();if(!c.enabled)return;await unifiedCloudGuard(c);
 const target=previousFloridaDay();
 // No calendar weekday is assumed empty; the actual SIS grid must provide evidence.
 if(!c.allowPhi){await saveStatus('Daily run not started: PHI upload authorization is disabled');return;}
 await token(c);
 const prev=(await chrome.storage.local.get('ascanalystScheduledResult')).ascanalystScheduledResult;
 if(prev?.day===target.iso&&['COMPLETE','NO_CASES','SKIPPED_NO_SURGERY_DAY'].includes(prev.status)){
  await saveStatus(`Previous-day ${target.iso} already processed (${prev.status}); no duplicate run started.`);return;
 }
 const state=(await chrome.storage.session.get('batchState')).batchState||{};
 if(state.running){await saveStatus('Daily run deferred: another extraction is already running');return;}
 const tabs=await chrome.tabs.query({url:['https://*.siscomplete.cloud/*']});
 let chosen=null;
 for(const tab of tabs){
  if(!tab.id)continue;
  try{const dt=await gridDate(tab.id);if(dt.iso){await unifiedVerify(tab.id);chosen=tab;break}}catch{/* skip unverified tab */}
 }
 if(!chosen){await recordDailyResult(target.iso,'NEEDS_ATTENTION','No logged-in SIS Schedule Grid found. Open SIS and retry; scheduled extraction was not completed.');return;}
 let date;
 try{date=await alignGridDate(chosen.id,target.iso)}catch(e){await recordDailyResult(target.iso,'NEEDS_ATTENTION',`Cannot select ${target.iso}: ${e.message}`);return;}
 if(date.iso!==target.iso){await recordDailyResult(target.iso,'NEEDS_ATTENTION','SIS displayed a different date; upload blocked');return;}
 if(!date.events){
  // No rows in the currently rendered grid is NOT proof of no surgeries.
  await recordDailyResult(target.iso,'NEEDS_REVIEW',`No visible appointments on ${target.iso}. Verify SIS schedule completeness manually; no upload attempted.`);return;
 }
 const started=await startBatch(chosen.id);
 if(!started.ok){await recordDailyResult(target.iso,'NEEDS_ATTENTION',`Failed starting ${target.iso}: ${started.message}`);return;}
 const opened=(await chrome.storage.session.get('batchState')).batchState||{};
 await chrome.storage.local.set({ascanalystScheduledPending:{day:target.iso,tabId:chosen.id,batchStartedAt:opened.startedAt,startedAt:new Date().toISOString()}});
 await chrome.alarms.create(WATCH_ALARM,{delayInMinutes:1,periodInMinutes:1});
 await saveStatus(`Extraction started for ${target.iso} (${FACILITY_TZ}). Waiting for verified batch before Supabase upload.`);
}
async function checkScheduledDaily(){
 const pending=(await chrome.storage.local.get('ascanalystScheduledPending')).ascanalystScheduledPending;
 if(!pending){await chrome.alarms.clear(WATCH_ALARM);return;}
 const state=(await chrome.storage.session.get('batchState')).batchState||{};
 if(state.running)return;
 if(!state.startedAt||state.startedAt!==pending.batchStartedAt){await recordDailyResult(pending.day,'NEEDS_ATTENTION','Batch session was replaced or lost before the scheduled upload.');await chrome.alarms.clear(WATCH_ALARM);await chrome.storage.local.remove('ascanalystScheduledPending');return;}
 if(normalizeSISDate(state.dateLabel)!==pending.day){await recordDailyResult(pending.day,'NEEDS_ATTENTION','Batch date differs from the scheduled target; upload blocked.');await chrome.alarms.clear(WATCH_ALARM);await chrome.storage.local.remove('ascanalystScheduledPending');return;}
 await chrome.alarms.clear(WATCH_ALARM);
 await chrome.storage.local.remove('ascanalystScheduledPending');
 if(!state.processed?.length||state.error||state.haltedAt||state.stopped||state.processed.length!==state.total){
  await recordDailyResult(pending.day,'NEEDS_REVIEW',`Batch for ${pending.day} incomplete. ${state.error||'Review failed/skipped cases and audit'}. Supabase upload blocked.`);return;
 }
 if(state.processed.some(x=>x.status==='FAILED')){
  await recordDailyResult(pending.day,'NEEDS_REVIEW',`Batch ${pending.day}: ${state.processed.filter(x=>x.status==='COMPLETE').length}/${state.total} verified; unresolved cases need review. Automatic upload blocked.`);return;
 }
 try{
  const response=await uploadDaily();
  const status=Number(response.review||0)>0?'NEEDS_REVIEW':'COMPLETE';
  await recordDailyResult(pending.day,status,`Supabase ${pending.day}: ${response.accepted||0} stored, ${response.review||0} review, ${response.failed||0} failed.`);
 }catch(e){await recordDailyResult(pending.day,'UPLOAD_FAILED',`Extraction completed for ${pending.day} but upload failed: ${e.message}`)}
}

// Booking inventory is SEPARATE from invoice ingestion; never creates revenue.
// The scan is non-destructive to case records, but navigates the open SIS grid.
let upcomingScanRunning=false;
const BOOKING_CHECKPOINT='ascanalystBookingCheckpoint';
const BOOKING_PROGRESS='ascanalystBookingProgress';
const dateISO=(d)=>new Date(d+'T00:00:00Z');
function eachCivilDay(start,end){const days=[];for(let t=dateISO(start).getTime();t<=dateISO(end).getTime();t+=86400000)days.push(new Date(t).toISOString().slice(0,10));return days;}
// Fail closed on a schedule that has changed its heading but has not visibly loaded.
// An empty day cannot be certified from a stable blank grid alone.
// Single authoritative date source; the probe must agree with gridDate().
async function bookingGridProbe(tabId){
 const r=await chrome.scripting.executeScript({target:{tabId},func:()=>{
  const fullMonths=['january','february','march','april','may','june','july','august','september','october','november','december'];
  const abbrMonths=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
  const toIso=(raw)=>{
   const text=String(raw||'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
   if(!text||text.length>200)return null;
   let y=0,m=0,d=0;
   let match=text.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
   if(match){m=fullMonths.indexOf(match[1].toLowerCase())+1;d=Number(match[2]);y=Number(match[3]);}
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
   return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  };
  const pickerSelectors=['#crDatePicker .date-picker-display','#crDatePicker','[id*="DatePicker"]','[class*="date-picker-display"]','[class*="date-picker"]','.fc-toolbar-title','[data-test-id*="date"]'];
  let iso=null,dateText='';
  for(const sel of pickerSelectors){
   for(const el of document.querySelectorAll(sel)){
    for(const v of [el.textContent,el.innerText,el.value,el.getAttribute?.('title'),el.getAttribute?.('aria-label')]){
     const parsed=toIso(v);if(parsed){iso=parsed;dateText=String(v||'').replace(/\s+/g,' ').trim();break;}
    }
    if(iso)break;
   }
   if(iso)break;
  }
  if(!iso){
   const hits=[];
   for(const e of document.querySelectorAll('body *')){
    if(!e.getClientRects().length)continue;
    if(e.closest('.fc-timegrid-event,.case-event,table,[role="gridcell"],[role="dialog"],.modal'))continue;
    const txt=(e.innerText||e.textContent||'').replace(/\s+/g,' ').trim();
    if(!txt||txt.length>160)continue;
    const parsed=toIso(txt);
    if(parsed)hits.push({iso:parsed,text:txt,size:txt.length});
   }
   hits.sort((a,b)=>a.size-b.size);
   if(hits[0]){iso=hits[0].iso;dateText=hits[0].text;}
  }
  const hasGrid=Boolean(document.querySelector('#crDatePicker,.fc-timegrid,.fc-timegrid-event,.case-event,[class*="date-picker"],.fc-view-harness,.fc-scrollgrid'));
  const primaryCaseEls=[...new Set(document.querySelectorAll('.fc-timegrid-event.case-event'))].filter(el=>el.getClientRects().length&&el.getAttribute('aria-hidden')!=='true'&&!el.classList.contains('block-event')&&!el.closest('.block-event'));
  const fallbackSelectors='.fc-timegrid-event:not(.block-event),.fc-daygrid-event:not(.block-event),.fc-event:not(.block-event),.case-event:not(.block-event),[data-event-id]:not(.block-event),[data-appointment-id]:not(.block-event)';
  const candidates=primaryCaseEls.length?primaryCaseEls:[...new Set(document.querySelectorAll(fallbackSelectors))].filter(el=>el.getClientRects().length&&el.getAttribute('aria-hidden')!=='true'&&!el.classList.contains('block-event')&&!el.closest('.block-event'));
  // Eliminate wrapper matches when a nested node is also a recognized event.
  const leaf=candidates.filter(el=>!candidates.some(other=>other!==el&&el.contains(other)));
  // Map FullCalendar resource headers (e.g., OR 1, OR 2) by resource ID and visual column X-range.
  const roomByResId=new Map();
  const colHeaders=[];
  for(const hdr of document.querySelectorAll('th[data-resource-id],.fc-col-header-cell[data-resource-id],.fc-resource,[data-resource-id]')){
   if(!hdr.getClientRects().length)continue;
   if(hdr.matches('.fc-timegrid-event,.case-event,.fc-event'))continue;
   if(hdr.querySelector('.fc-timegrid-event,.case-event'))continue;
   const rid=hdr.getAttribute('data-resource-id')||'';
   const lbl=String(hdr.innerText||hdr.textContent||'').replace(/\s+/g,' ').trim();
   const roomMatch=lbl.match(/\b((?:OR|Suite|Room)\s*\d+[A-Za-z]?)\b/i);
   const cleanLbl=roomMatch?roomMatch[1].replace(/\s+/g,' ').toUpperCase():(lbl.length<=24?lbl:'');
   if(rid&&cleanLbl&&!roomByResId.has(rid))roomByResId.set(rid,cleanLbl);
   if(roomMatch){
    const rect=hdr.getBoundingClientRect();
    if(rect.width>20)colHeaders.push({label:cleanLbl,left:rect.left,right:rect.right});
   }
  }
  const inferRoom=(el)=>{
   const resNode=el.closest('[data-resource-id]');
   if(resNode){
    const rid=resNode.getAttribute('data-resource-id')||'';
    if(roomByResId.has(rid))return roomByResId.get(rid);
    const direct=rid.match(/(?:^|\b)(?:or|room|suite)[-_ ]?(\d+)/i);
    if(direct)return `OR ${direct[1]}`;
   }
   const r=el.getBoundingClientRect();
   const mid=(r.left+r.right)/2;
   const hit=colHeaders.find(c=>mid>=c.left-4&&mid<=c.right+4);
   return hit?hit.label:'';
  };
  const parseTileTime=(el)=>{
   const timeEl=el.querySelector('.fc-event-time,[class*="event-time"]');
   const raw=String(timeEl?.textContent||el.getAttribute('data-start')||'').trim();
   const range=raw.match(/(\d{1,2}:\d{2})\s*(AM|PM)?\s*[-–]\s*(\d{1,2}:\d{2})\s*(AM|PM)?/i);
   const to24=(hm,ampm)=>{
    const [hStr,mStr]=hm.split(':');let h=Number(hStr);const ap=(ampm||'').toUpperCase();
    if(ap==='PM'&&h<12)h+=12;if(ap==='AM'&&h===12)h=0;
    return `${String(h).padStart(2,'0')}:${mStr}`;
   };
   if(range){
    const st=to24(range[1],range[2]||range[4]);
    const et=to24(range[3],range[4]||range[2]);
    const [sh,sm]=st.split(':').map(Number);const [eh,em]=et.split(':').map(Number);
    const dur=(eh*60+em)-(sh*60+sm);
    return {startTime:st,endTime:et,durationMinutes:dur>0&&dur<960?dur:null};
   }
   const single=raw.match(/(\d{1,2}:\d{2})\s*(AM|PM)?/i);
   return {startTime:single?to24(single[1],single[2]):null,endTime:null,durationMinutes:null};
  };
  const nonCaseLabelRe=/^(?:OR\s*CLOSED|CLOSED|BLOCKED|BLOCK\s*TIME|VACATION|VAC|HOLIDAY|PTO|OOO|OUT\s+OF\s+OFFICE|DAY\s+OFF|OFF\s+DUTY|MAINTENANCE|ADMIN|UNAVAILABLE|NO\s+CASES?)(?:\s*[-|:].*|\s*$)/i;
  const isSurgeonLine=s=>/^Dr\.?\s+/i.test(s)||/,\s*(?:M\.?D\.?|D\.?O\.?|D\.?P\.?M\.?|D\.?D\.?S\.?|D\.?M\.?D\.?|PA-?C|N\.?P\.?|CRNA)\b/i.test(s);
  const isMetaOnlyLine=s=>/^\d{1,3}$/.test(s)||/^(?:male|female|other|m|f|u|unknown|mrn|dob|age|case|or|room|suite)$/i.test(s)||/^\d{1,3}\s*(?:yrs?|y\/o|yo|years?)(?:\s*[mf])?$/i.test(s)||/^(?:age|room|or|suite|count|cases?|qty|dur(?:ation)?)\s*[:#]?\s*\d+$/i.test(s)||/^\d{1,2}:\d{2}(?:\s*[AP]M)?(?:\s*[-–]\s*\d{1,2}:\d{2}(?:\s*[AP]M)?)?$/i.test(s)||/^\d+(?:\.\d+)?\s*(?:hrs?|hours?|mins?|minutes?|cases?)$/i.test(s);
  const rows=leaf.map((el,i)=>{
   const rawNode=el.querySelector('#schedule-event-title,.fc-event-title')||el;
   const lines=String(rawNode.innerText||rawNode.textContent||'').split(/\r?\n/).map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean);
   const title=lines.join(' | ').slice(0,800);
   const hasGenderLine=lines.some(x=>/^(?:male|female|m|f)$/i.test(x));
   let mrn='', mrnLineIdx=-1;
   for(let li=0;li<lines.length;li++){
    const lm=lines[li].match(/\bMRN\s*[:#]?\s*(\d{2,12})\b/i);
    if(lm){mrn=lm[1];mrnLineIdx=li;break;}
    if(/^MRN\s*:?$/i.test(lines[li])&&li+1<lines.length&&/^\d{2,12}$/.test(lines[li+1])){mrn=lines[li+1];mrnLineIdx=li+1;break;}
   }
   if(!mrn){
    const digitCandidates=[];
    for(let li=0;li<lines.length;li++){
     if(!/^\d{2,12}$/.test(lines[li]))continue;
     const prev=li>0?lines[li-1]:'';
     const next=li+1<lines.length?lines[li+1]:'';
     if(/\b(?:age|room|or|suite|count|cases?|qty|bed|bay|dur(?:ation)?)\s*:?$/i.test(prev))continue;
     if(/^(?:yrs?|y\/o|yo|years?|mins?|minutes?|hrs?|hours?|cases?)\b/i.test(next))continue;
     digitCandidates.push({val:lines[li],idx:li,len:lines[li].length});
    }
    const longCands=digitCandidates.filter(c=>c.len>=4);
    if(longCands.length){
     const nonYear=longCands.find(c=>!/^(?:19|20)\d{2}$/.test(c.val));
     const pick=nonYear||longCands[0];
     mrn=pick.val;mrnLineIdx=pick.idx;
    }else if(digitCandidates.length===1){
     const only=digitCandidates[0];
     const num=Number(only.val);
     const looksLikeAge=hasGenderLine&&num>0&&num<=120;
     if(!looksLikeAge&&only.len>=3){mrn=only.val;mrnLineIdx=only.idx;}
    }
   }
   const contentLines=lines.filter((x,li)=>li!==mrnLineIdx&&!/^MRN\s*[:#]?\s*\d{2,12}$/i.test(x)&&!isMetaOnlyLine(x));
   let surgeonIdx=contentLines.findIndex(isSurgeonLine);
   let patientIdx=-1;
   for(let ci=0;ci<contentLines.length;ci++){
    if(ci===surgeonIdx)continue;
    patientIdx=ci;break;
   }
   if(surgeonIdx<0){
    const lastFirstIdx=contentLines.findIndex((x,ci)=>ci!==patientIdx&&/^[A-Za-z][A-Za-z'-]+,\s+[A-Za-z][A-Za-z'.-]*(?:\s+[A-Za-z]\.?)?$/.test(x));
    if(lastFirstIdx>=0&&contentLines.length>=3)surgeonIdx=lastFirstIdx;
   }
   const remainingIdx=[];
   for(let ci=0;ci<contentLines.length;ci++){if(ci!==patientIdx&&ci!==surgeonIdx)remainingIdx.push(ci);}
   const procedureIdx=remainingIdx.length?remainingIdx[0]:-1;
   if(surgeonIdx<0&&remainingIdx.length>=2)surgeonIdx=remainingIdx[1];
   const patientName=patientIdx>=0?contentLines[patientIdx].replace(/^Patient\s*(?:Name)?\s*:\s*/i,'').replace(/\s+\d{1,3}\s*(?:yrs?|y\/o|years?)\b.*$/i,'').trim():'';
   const procedure=procedureIdx>=0?contentLines[procedureIdx]:'';
   const surgeon=surgeonIdx>=0?contentLines[surgeonIdx].replace(/^(?:Surgeon|Physician)\s*:\s*/i,''):'';
   const cls=String(el.className||'').toLowerCase();
   const status=/cancel|void/.test(cls)||/\b(cancelled|canceled|void)\b/i.test(title)?'Cancelled':'Scheduled';
   const tm=parseTileTime(el);
   return {
    title,
    position:i,
    appointment_id:el.getAttribute('data-event-id')||el.getAttribute('data-id')||el.getAttribute('data-appointment-id')||el.dataset?.appointmentId||null,
    orRoom:inferRoom(el),
    startTime:tm.startTime,
    endTime:tm.endTime,
    durationMinutes:tm.durationMinutes,
    mrn,
    patientName,
    procedure,
    surgeon,
    status
   };
  }).filter(x=>x.title&&!nonCaseLabelRe.test(x.title));
  const loadingSel='.fc-loading,.loading,[aria-busy="true"],.spinner';
  const isVisibleLoader=el=>{
   if(!el.getClientRects().length)return false;
   if(el.closest('nav,aside,.sidebar,.left-sidebar,.sidenav,header,footer,.toast,.snackbar,.notification'))return false;
   const cs=getComputedStyle(el);
   if(cs.visibility==='hidden'||cs.display==='none'||Number(cs.opacity||'1')===0)return false;
   const rect=el.getBoundingClientRect();
   if(rect.width<4||rect.height<4)return false;
   return el.matches('[aria-busy="true"]')||cs.display!=='none';
  };
  const gridContainer=document.querySelector('.fc,sis-schedule-grid,[role="grid"],.schedule-grid,.fc-view-harness,.fc-scrollgrid');
  const mainContainer=document.querySelector('main,[role="main"],.main-content,.content-wrapper,.page-content');
  let loadingEl=null;
  if(gridContainer){
   const scoped=[...(gridContainer.matches(loadingSel)?[gridContainer]:[]),...gridContainer.querySelectorAll(loadingSel)];
   loadingEl=scoped.find(isVisibleLoader)||null;
  }
  if(!loadingEl){
   const fallbackRoot=mainContainer||document;
   const candidates=[...fallbackRoot.querySelectorAll(loadingSel)].filter(el=>{
    if(!isVisibleLoader(el))return false;
    if(gridContainer){
     const cs=getComputedStyle(el);
     return el.matches('.fc-loading')||cs.position==='fixed'||cs.position==='absolute';
    }
    return true;
   });
   loadingEl=candidates[0]||null;
  }
  const loading=Boolean(loadingEl);
  const loadingMatch=loadingEl?`${loadingEl.tagName.toLowerCase()}.${String(loadingEl.className||'').trim().split(/\s+/).slice(0,2).join('.')}`:'';
  const explicitEmpty=!![...document.querySelectorAll('.fc-empty,.no-events,.no-appointments,.empty-state,[data-testid*="empty"]')].find(el=>el.getClientRects().length && /no (cases|surgeries|appointments|events)|nothing scheduled/i.test(el.textContent||''));
  return {iso,rows,loading,loadingMatch,signature:JSON.stringify(rows.map(x=>[x.title,x.appointment_id])),grid:hasGrid,domCandidates:candidates.length,leafCandidates:leaf.length,explicitEmpty,dateText};
 }});
 return r[0]?.result||{iso:null,rows:[],loading:true,loadingMatch:'no_probe',signature:'',grid:false,domCandidates:0};
}
async function waitForVerifiedBookingGrid(tabId,expectedIso,{minWait=6500,stableMs=2800,timeout=22000}={}){
 const start=Date.now();let lastSig=null,stableSince=0,latest=null;
 while(Date.now()-start<timeout){
  const probe=await bookingGridProbe(tabId);latest=probe;
  if(probe.iso!==expectedIso||!probe.grid||probe.loading){lastSig=null;stableSince=0;await pauseFor(550);continue;}
  if(probe.signature!==lastSig){lastSig=probe.signature;stableSince=Date.now();}
  if(Date.now()-start>=minWait&&Date.now()-stableSince>=stableMs){
   if(probe.rows.length)return {kind:'rows',...probe};
   if(probe.explicitEmpty)return {kind:'verified_empty',...probe};
   return {kind:'unverified_empty',...probe};
  }
  await pauseFor(550);
 }
 const why=!latest?'no probe response'
  :latest.iso!==expectedIso?`gridDate=${latest.iso||'null'}, expected=${expectedIso}, dateText="${String(latest.dateText||'').slice(0,40)}"`
  :!latest.grid?'grid container missing'
  :latest.loading?`loading indicator stuck (${latest.loadingMatch||'unknown'})`
  :`events=${latest.domCandidates||0}, rows=${latest.rows?.length||0}`;
 return {kind:'not_ready',...(latest||{}),reason:`Grid did not stabilize within ${timeout/1000}s (${why})`};
}
async function waitForGridDay(tabId,previous,deadline=20000){
 const until=Date.now()+deadline;
 while(Date.now()<until){
  const current=await gridDate(tabId);
  if(current.iso&&current.iso!==previous){
   await pauseFor(650);
   const confirmed=await gridDate(tabId);
   if(confirmed.iso===current.iso)return confirmed;
  }
  await pauseFor(450);
 }
 throw Error('SIS date heading did not advance before navigation timeout');
}
async function scanUpcomingBookings(){
 await chrome.storage.session.set({ascanalystStop:false});
 if(upcomingScanRunning)throw Error('A booking scan is already running');
 upcomingScanRunning=true;
 let chosen=null,original=null;
 try{
  const config=await getConfig();
  // The local booking inventory may be exported without Supabase credentials.
  // Cloud upload remains strictly gated by valid configuration, PHI consent and auth.
  let cloudReady=false, access=null, cloudReason='Cloud sync not configured';
  try {
   checkConfig({...config,time:config.time||'08:00'});await unifiedCloudGuard(config);
   if(!config.allowPhi)throw Error('PHI cloud upload disabled');
   access=await token(config);
   cloudReady=true; cloudReason='';
  } catch(e) { cloudReason=String(e.message||e); }
  const batch=(await chrome.storage.session.get('batchState')).batchState||{};
  const month=(await chrome.storage.session.get('monthState')).monthState||{};
  const pending=(await chrome.storage.local.get('ascanalystScheduledPending')).ascanalystScheduledPending;
  if(batch.running||month.running||pending)throw Error('Another extraction is running; booking scan deferred');
  const tabs=await chrome.tabs.query({url:['https://*.siscomplete.cloud/*']});
  for(const t of tabs){if(!t.id)continue;try{if((await gridDate(t.id)).iso){await unifiedVerify(t.id);chosen=t;break;}}catch{/* skip unverified tab */}}
  if(!chosen)throw Error('Open an authorized SIS Schedule Grid in this Chrome profile');
  original=(await gridDate(chosen.id)).iso;
  const first=floridaParts().iso;
  const last=new Date(dateISO(first).getTime()+59*86400000).toISOString().slice(0,10);
  const checkpoint=(await chrome.storage.session.get(BOOKING_CHECKPOINT))[BOOKING_CHECKPOINT];
  const resume=checkpoint?.facilityId===config.facilityId&&checkpoint?.rangeStart===first&&checkpoint?.rangeEnd===last;
  let entries=resume?[...checkpoint.entries]:[];
  let visited= new Set(resume?checkpoint.days:[]);
  let failures=resume?[...checkpoint.failures]:[];
  // Do not align to an exact unavailable date: SIS may skip Friday/weekends.
  // Continue from an existing eligible date using FORWARD navigation only.
  let current=await seekBookingStartForward(chosen.id,first,last);
  if(resume&&visited.has(current.iso)){
   // A stored snapshot may already include dates before this visible SIS day.
   // Do not revisit or duplicate them: advance to the first unvisited SIS date.
   for(let n=0;n<95&&current.iso<=last&&visited.has(current.iso);n++){
    const prior=current.iso;
    const clicked=await chrome.scripting.executeScript({target:{tabId:chosen.id},func:()=>{const b=document.querySelector('#crIconAddDay');if(!b||!b.getClientRects().length)return false;b.click();return true;}});
    if(!clicked[0]?.result)throw Error('SIS next-day control unavailable during resume');
    current=await waitForGridDay(chosen.id,prior);
    if(current.iso<=prior)throw Error('SIS did not move forward during resume');
   }
  }
  let steps=0, stuck=0, lastObserved=null, consecutiveUnverified=0;
  await chrome.storage.session.set({[BOOKING_PROGRESS]:{running:true,phase:'scanning',currentDate:current.iso,visitedDays:visited.size,targetDays:60,appointments:entries.length,rangeStart:first,rangeEnd:last,updatedAt:new Date().toISOString()}});
  while(current.iso&&current.iso<=last&&steps++<95){
   if((await chrome.storage.session.get('ascanalystStop')).ascanalystStop===true)throw Error('Stopped by user — saved booking checkpoint retained');
   if(current.iso<first){failures.push({date:current.iso,reason:'SIS_BEFORE_RANGE'});break;}
   // SIS may skip weekends / closed days; do not treat missing dates as empty.
   if(visited.has(current.iso)){
    failures.push({date:current.iso,reason:'DUPLICATE_GRID_DATE'});break;
   }
   if(lastObserved===current.iso){if(++stuck>=2){failures.push({date:current.iso,reason:'DATE_NOT_ADVANCING'});break;}}
   else {stuck=0;lastObserved=current.iso;}
   const today=current.iso;
   // Never infer an empty day merely from a blank grid. Move forward past
   // an unconfirmed date while recording it as unverified, but halt if SIS
   // repeatedly presents no recognizable surgeries (selector failure likely).
   const verified=await waitForVerifiedBookingGrid(chosen.id,today);
   if((await chrome.storage.session.get('ascanalystStop')).ascanalystStop===true)throw Error('Stopped by user — saved booking checkpoint retained');
   if(verified.kind==='not_ready'||verified.kind==='unverified_empty'){
    consecutiveUnverified++;
    const reason=`${verified.kind.toUpperCase()}: events=${verified.domCandidates||0}, visibleTiles=${verified.leafCandidates||0}, gridDate=${verified.iso||'unknown'}`;
    failures.push({date:today,reason});
    await chrome.storage.session.set({[BOOKING_PROGRESS]:{running:true,phase:'UNVERIFIED_DAY',currentDate:today,visitedDays:visited.size,targetDays:60,appointments:entries.length,error:reason,updatedAt:new Date().toISOString()}});
    if(consecutiveUnverified>=3){
     failures.push({date:today,reason:'STOPPED_AFTER_THREE_UNVERIFIED_DAYS: Check SIS event selectors and loading state; no reliable surgery data detected.'});
     break;
    }
   }else consecutiveUnverified=0;
   const rows=verified.kind==='rows'?verified.rows:[];
   for(const row of rows){
    const mrn=row.mrn||(row.title.match(/\bMRN\s*[:#]?\s*(\d{2,12})\b/i)||[])[1]||null;
    entries.push({schedule_date:today,title:row.title,mrn,source_position:row.position,source_appointment_id:row.appointment_id});
   }
   if(verified.kind==='rows'||verified.kind==='verified_empty')visited.add(today);
   await chrome.storage.session.set({[BOOKING_PROGRESS]:{running:true,phase:'scanning',currentDate:today,visitedDays:visited.size,targetDays:60,appointments:entries.length,rangeStart:first,rangeEnd:last,updatedAt:new Date().toISOString()}});
   // Save after every observed date to survive popup closure / worker suspension.
   await chrome.storage.session.set({[BOOKING_CHECKPOINT]:{facilityId:config.facilityId,rangeStart:first,rangeEnd:last,days:[...visited],entries,failures,nextDate:null,updatedAt:new Date().toISOString()}});
   if((await chrome.storage.session.get('ascanalystStop')).ascanalystStop===true)throw Error('Stopped by user — saved booking checkpoint retained');
   const step=await chrome.scripting.executeScript({target:{tabId:chosen.id},func:()=>{const b=document.querySelector('#crIconAddDay');if(!b||!b.getClientRects().length)return false;b.click();return true;}});
   if(!step[0]?.result){failures.push({date:today,reason:'NEXT_DAY_CONTROL_UNAVAILABLE'});break;}
   try{
    current=await waitForGridDay(chosen.id,today);
    if(current.iso<=today){failures.push({date:today,reason:'SIS_DID_NOT_ADVANCE_FORWARD'});break;}
   }catch{failures.push({date:today,reason:'SIS_DATE_NOT_READY'});break;}
   await chrome.storage.session.set({[BOOKING_CHECKPOINT]:{facilityId:config.facilityId,rangeStart:first,rangeEnd:last,days:[...visited],entries,failures,nextDate:current.iso,updatedAt:new Date().toISOString()}});
  }
  const allDates=eachCivilDay(first,last);
  const unverified=allDates.filter(x=>!visited.has(x));
  // Do not silently classify unselected SIS dates as having no bookings.
  const coverageComplete=unverified.length===0&&failures.length===0;
  const key='ascanalystUpcomingSnapshot_'+(config.facilityId||'local');
  const previous=(await chrome.storage.session.get(key))[key]||{};
  // Never use tile position or title as a durable appointment ID.
  const stable=x=>x.source_appointment_id?`${x.schedule_date}|id:${x.source_appointment_id}`:null;
  const currentStable=new Map(entries.filter(x=>stable(x)).map(x=>[stable(x),x]));
  const oldStable=new Map((previous.entries||[]).filter(x=>stable(x)).map(x=>[stable(x),x]));
  const commonDays=new Set([...visited].filter(x=>(previous.days||[]).includes(x)));
  const added=[...currentStable].filter(([id,x])=>commonDays.has(x.schedule_date)&&!oldStable.has(id)).length;
  const removed=[...oldStable].filter(([id,x])=>commonDays.has(x.schedule_date)&&!currentStable.has(id)).length;
  const ambiguous=entries.filter(x=>!stable(x)).length;
  const summary={snapshotKey:key,capturedAt:new Date().toISOString(),rangeStart:first,rangeEnd:last,visitedDays:visited.size,unverifiedDates:unverified,appointments:entries.length,added,removed,ambiguous,failures:failures.length,firstFailure:failures[0]||null,status:coverageComplete?'COMPLETE':'PARTIAL',cloudStatus:cloudReady?'NOT_SENT':'LOCAL_ONLY'};
  await chrome.storage.session.set({[key]:{days:[...visited],entries,capturedAt:summary.capturedAt},ascanalystBookingsSummary:summary});
  if((await chrome.storage.session.get('ascanalystStop')).ascanalystStop===true)throw Error('Stopped by user — no cloud upload attempted');
  if(cloudReady){
  const failurePayload=[...failures,...unverified.map(date=>({date,reason:'DATE_NOT_VERIFIED'}))];
  const r=await fetch(`${parseUrl(config.url)}/functions/v1/sync-bookings`,{method:'POST',headers:{...authHeaders(config),Authorization:`Bearer ${access}`},body:JSON.stringify({facility_id:config.facilityId,range_start:first,range_end:last,days:[...visited],entries,failures:failurePayload}),cache:'no-store'});
  const reply=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(`Booking cloud sync failed (${r.status}): ${reply.error||'Check Edge Function deployment'}`);
  if(reply.ok!==true||Number(reply.stored_appointments)!==entries.length||Number(reply.observed_days)!==visited.size)throw Error('Cloud booking counts did not reconcile; do not mark scan complete');
  summary.cloudStatus='SYNCED';summary.scanId=reply.scan_id||null;
  await chrome.storage.session.set({ascanalystBookingsSummary:summary});
  } else {
   summary.cloudStatus='LOCAL_ONLY';
   summary.cloudReason=cloudReason;
   await chrome.storage.session.set({ascanalystBookingsSummary:summary});
  }
  if(coverageComplete)await chrome.storage.session.remove(BOOKING_CHECKPOINT);
  else await chrome.storage.session.set({[BOOKING_CHECKPOINT]:{facilityId:config.facilityId,rangeStart:first,rangeEnd:last,days:[...visited],entries,failures,nextDate:current?.iso||null,updatedAt:new Date().toISOString()}});
  await chrome.storage.session.set({[BOOKING_PROGRESS]:{running:false,phase:summary.status,visitedDays:visited.size,targetDays:60,appointments:entries.length,unverified:unverified.length,updatedAt:new Date().toISOString()}});
  await saveStatus(`Booking scan ${summary.status}: ${entries.length} bookings, ${visited.size} confirmed days, ${unverified.length} unverified. ${failures.length?`First warning: ${failures[0].date} ${failures[0].reason}`:""}`);
  return {ok:true,message:`Booking scan ${summary.status.toLowerCase()}: ${entries.length} bookings captured locally, ${unverified.length} dates unverified, ${ambiguous} identities need review; cloud ${summary.cloudStatus}.${failures.length?` First issue: ${failures[0].date} ${failures[0].reason}.`:""} Download CSV in Cloud tab.`,summary};
 }catch(e){await chrome.storage.session.set({[BOOKING_PROGRESS]:{running:false,phase:'ERROR',error:String(e.message||e),updatedAt:new Date().toISOString()}});await saveStatus('Upcoming bookings: '+String(e.message||e));throw e;}
 finally{
  if(chosen?.id&&original&&(await chrome.storage.session.get('ascanalystStop')).ascanalystStop!==true){
   try{
    const current=await gridDate(chosen.id);
    if(current.iso!==original){
     const restored=await alignGridDate(chosen.id,original);
     if(restored.iso!==original){
      await chrome.storage.local.set({ascanalystGridRestoreWarning:`SIS grid date restore failed; manually select ${original}. Restored date differs`});
      await saveStatus(`WARNING: SIS Schedule Grid could not be restored to ${original}.`);
     }
    }
   }catch(e){const restoreError=String(e.message||e);await chrome.storage.local.set({ascanalystGridRestoreWarning:`SIS grid date restore failed; manually select ${original}. ${restoreError}`});await saveStatus(`WARNING: SIS Schedule Grid could not be restored to ${original}.`);}
  }
  upcomingScanRunning=false;
 }
}

chrome.runtime.onInstalled.addListener(async()=>{try{await scheduleAlarm(await getConfig());if((await chrome.storage.local.get('ascanalystScheduledPending')).ascanalystScheduledPending)await chrome.alarms.create(WATCH_ALARM,{delayInMinutes:1,periodInMinutes:1})}catch(e){await saveStatus(e.message)}});
chrome.runtime.onStartup.addListener(async()=>{try{await scheduleAlarm(await getConfig());if((await chrome.storage.local.get('ascanalystScheduledPending')).ascanalystScheduledPending)await chrome.alarms.create(WATCH_ALARM,{delayInMinutes:1,periodInMinutes:1})}catch(e){await saveStatus(e.message)}});
chrome.alarms.onAlarm.addListener(async alarm=>{
 try{
  if(alarm.name===DAILY_ALARM){await scheduleAlarm(await getConfig());await startScheduledDaily()}
  if(alarm.name===BOOKINGS_ALARM){await chrome.alarms.create(BOOKINGS_ALARM,{when:nextFloridaAlarm('08:30')});await scanUpcomingBookings()}
  if(alarm.name===WATCH_ALARM)await checkScheduledDaily();
 }catch(e){await saveStatus('Scheduled task failed: '+String(e.message||e))}
});
chrome.runtime.onMessage.addListener((request,sender,reply)=>{if(!request.type||sender.id!==chrome.runtime.id||!sender.url?.startsWith(chrome.runtime.getURL('')))return false;(async()=>{switch(request.type){
case 'SYNC_STATUS':{const c=await getConfig();const status=await verifiedSessionStatus(c);const last=(await chrome.storage.session.get('ascanalystLastSyncStatus')).ascanalystLastSyncStatus;return {ok:true,config:c,...status,lastStatus:last};}
case 'SYNC_CONFIG':{const c={url:request.config?.url?.trim(),key:request.config?.key?.trim(),facilityId:request.config?.facilityId?.trim(),time:request.config?.time||'08:00',enabled:!!request.config?.enabled,allowPhi:!!request.config?.allowPhi};checkConfig(c);await unifiedCloudGuard(c);const previous=await getConfig();await chrome.storage.local.set({[SYNC_KEY]:c});if(!sameConnection(previous,c)||previous.facilityId!==c.facilityId){await chrome.storage.session.remove(AUTH_KEY)}await scheduleAlarm(c);return {ok:true,message:c.enabled?'Daily schedule saved (America/New_York). Prior-day surgeries on every calendar day, future-booking scan for 60 days at 08:30.':'Settings saved; schedule disabled.'};}
case 'SYNC_LOGIN':return await login(request.email,request.password);
case 'SYNC_LOGOUT':await chrome.storage.session.remove(AUTH_KEY);return {ok:true,message:'Signed out.'};
case 'SYNC_BATCH':{const r=await uploadDaily();return {ok:true,message:`Supabase received batch: ${r.accepted||0} stored, ${r.review||0} require review, ${r.failed||0} failed. Review is not a successful case import.`};}
case 'SYNC_CLOUD_EXPORT':return await downloadCloudMonth(request.month);
case 'SYNC_BOOKINGS':return await scanUpcomingBookings();
case 'SYNC_BOOKINGS_STATUS':{const state=await chrome.storage.session.get(['ascanalystBookingsSummary',BOOKING_PROGRESS]);return {ok:true,summary:state.ascanalystBookingsSummary||null,progress:state[BOOKING_PROGRESS]||null};}
default:return null;}})().then(r=>{if(r)reply(r)}).catch(e=>reply({ok:false,message:e.message}));return ['SYNC_STATUS','SYNC_CONFIG','SYNC_LOGIN','SYNC_LOGOUT','SYNC_BATCH','SYNC_CLOUD_EXPORT','SYNC_BOOKINGS','SYNC_BOOKINGS_STATUS'].includes(request.type);});
