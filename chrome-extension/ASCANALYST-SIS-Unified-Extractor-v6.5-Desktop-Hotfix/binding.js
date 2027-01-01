// One facility per Chrome profile. No SIS passwords stored or automated.
const BIND='unifiedFacilityBinding';
// Never silently select an arbitrary SIS tab, including when the extension is active.
async function unifiedTarget(){
 const b=await unifiedBinding();if(!b)throw Error('Bind authorized SIS facility in connector home first');
 const id=(await chrome.storage.session.get('unifiedTargetTab')).unifiedTargetTab;
 if(!Number.isInteger(id))throw Error('Open SIS, click the extension icon on that tab, and select the facility verification button');
 let t;try{t=await chrome.tabs.get(id);}catch{throw Error('Selected SIS tab was closed. Open SIS and select it again.');}
 if(!t.url||new URL(t.url).origin!==b.origin)throw Error('Selected SIS tab left the bound origin. Return to SIS and select it again.');return t;
}
async function unifiedBinding(){return (await chrome.storage.local.get(BIND))[BIND];}
function unifiedBanner(name,origin){function facilityMatches(name){
 const norm=s=>String(s||'').normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
 const wanted=norm(name);if(!wanted)return false;
 const visible=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none'&&!e.closest('table,[role=grid],[role=row],[role=dialog],[role=listbox], [aria-hidden=true]');
 const match=s=>norm(s).replace(/^(?:(?:current|selected)\s+)?(?:facility|surgery center|location|site)\s*:\s*/,'')===wanted;
 const selectors='header,[role=banner],nav,[role=navigation],.navbar,.topbar,.top-bar,.app-header,.page-header,#header,#navbar,[data-testid="facility-name"],[data-testid="current-facility"],#facilityName,#currentFacility,.facility-name,.current-facility';
 const roots=[...document.querySelectorAll(selectors)].filter(visible);
 // Check individual visible labels as well as single-line header text; never search patient tables or the entire body.
 for(const root of roots){for(const e of [root,...root.querySelectorAll('span,a,button,div,strong,label,h1,h2,h3')]){if(!visible(e))continue;if(e.children.length===0&&match(e.innerText))return true;if(e===root&&!e.querySelector('table,[role=grid],[role=listbox],[role=dialog]')&&String(e.innerText||'').split('\n').some(match))return true;}}
 for(const e of document.querySelectorAll('select,[role=combobox],button[aria-label]')){if(!visible(e))continue;const label=[e.getAttribute('aria-label'),e.getAttribute('name'),e.id,...Array.from(e.labels||[],l=>l.innerText)].filter(Boolean).join(' ');if(!/facility|surgery\s*center|current\s*location/i.test(label))continue;const selected=e.tagName==='SELECT'?e.selectedOptions?.[0]?.text:e.innerText;if(match(selected))return true;}
 return false;
}
return location.origin===origin&&facilityMatches(name); }
async function unifiedOrigin(tabId){const b=await unifiedBinding();const t=await chrome.tabs.get(tabId);if(!b||new URL(t.url).origin!==b.origin)throw Error('FACILITY_ORIGIN_MISMATCH');return b;}
async function unifiedVerify(tabId){const active=(await chrome.storage.session.get('sisJob')).sisJob;if(active?.state==='running')throw Error('Tracker run active');const b=await unifiedBinding();if(!b)throw Error('Bind authorized SIS facility in connector home first');const t=await chrome.tabs.get(tabId);if(new URL(t.url).origin!==b.origin)throw Error('FACILITY_ORIGIN_MISMATCH');const [r]=await chrome.scripting.executeScript({target:{tabId},func:unifiedBanner,args:[b.facility,b.origin]});if(r?.result!==true)throw Error('FACILITY_NOT_VERIFIED');return b;}
async function unifiedCloudGuard(c){const b=await unifiedBinding();if(!b?.facilityId||b.facilityId!==c.facilityId)throw Error('Cloud facility UUID must match bound profile');return b;}
async function unifiedTrackerGuard(c){const b=await unifiedBinding();if(!b||c.facility!==b.facility||c.origin!==b.origin)throw Error('TRACKER_FACILITY_NOT_BOUND');const s=await chrome.storage.session.get(['batchState','monthState']);if(s.batchState?.running||s.monthState?.running||typeof upcomingScanRunning!=='undefined'&&upcomingScanRunning)throw Error('LEGACY_RUN_ACTIVE');}
globalThis.unifiedOrigin=unifiedOrigin;
globalThis.unifiedCloudGuard=unifiedCloudGuard;
globalThis.unifiedTrackerGuard=unifiedTrackerGuard;
chrome.runtime.onMessage.addListener((m,s,reply)=>{if(!['bind','binding','target'].includes(m.bindingAction)||s.id!==chrome.runtime.id||!s.url?.startsWith(chrome.runtime.getURL('')))return false;(async()=>{if(m.bindingAction==='binding')return unifiedBinding();if(m.bindingAction==='target'){const t=await unifiedTarget();await unifiedVerify(t.id);return {id:t.id};}const facility=String(m.facility||'').trim(),facilityId=String(m.facilityId||'').trim();if(!facility||facility.length>200||!m.authorized||facilityId&&!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(facilityId))throw Error('Invalid facility configuration');const [tab]=await chrome.tabs.query({active:true,currentWindow:true});const u=new URL(tab.url);if(u.protocol!=='https:'||!/(^|\.)siscomplete\.cloud$/i.test(u.hostname))throw Error('Open authorized SIS tab');const [r]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:unifiedBanner,args:[facility,u.origin]});if(r?.result!==true)throw Error('Facility not verified. Open SIS Schedule Grid, check the exact current facility name or selected facility control, then retry. If still blocked, send a cropped screenshot of the facility header only.');const old=await unifiedBinding();if(old&&(old.facility!==facility||old.origin!==u.origin||old.facilityId&&old.facilityId!==facilityId))throw Error('Use a separate Chrome profile for another facility');const b={facility,origin:u.origin,facilityId:facilityId||old?.facilityId||null};await chrome.storage.local.set({[BIND]:b});await chrome.storage.session.set({unifiedTargetTab:tab.id});return b;})().then(data=>reply({ok:true,data}),e=>reply({ok:false,error:e.message}));return true;});
