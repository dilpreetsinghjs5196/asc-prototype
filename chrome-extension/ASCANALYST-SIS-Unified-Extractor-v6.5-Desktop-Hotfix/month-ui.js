const mo=id=>document.getElementById(id);
mo('monthInput').value=new Date().toISOString().slice(0,7);
let monthState={};
async function monthRefresh(){const live=(await chrome.storage.session.get('monthState')).monthState||{};const saved=(await chrome.storage.session.get('monthCheckpoint')).monthCheckpoint||{};const s=Object.keys(live).length?live:saved;monthState=s;const records=s.processed||[];const skipped=(s.skippedDates||[]).length;const earlier=(s.unverifiedEarlierDates||[]).length;const coverage=`${(s.visitedDates||[]).length} days visited, ${skipped} dates skipped by SIS${earlier?`, ${earlier} earlier dates unverified`:``}`;const success=records.filter(r=>r.status==='COMPLETE').length;mo('monthStatus').textContent=s.stopRequested?'Stopping monthly run… current operation will finish or cancel; saved cases are retained.':s.running?`${s.current||'Working'} — ${coverage}; ${success} cases saved`:s.error?`Stopped. ${coverage}; ${success} extracted cases retained. ${s.error}`:s.finishedAt?`Finished: ${coverage}; ${success} extracted, ${records.filter(r=>r.status==='INVOICE_PENDING').length} pending invoices, ${records.filter(r=>r.status==='FAILED').length} failed, ${records.filter(r=>r.status==='NEEDS_REVIEW').length} need review.`:'No monthly extraction yet.';mo('monthStart').disabled=!!s.running;mo('monthResume').disabled=!!s.running||!saved.month||!(saved.visitedDates||[]).length;mo('monthStop').disabled=!s.running||!!s.stopRequested;mo('monthCase').disabled=!records.length;mo('monthAudit').disabled=!records.length;}
mo('monthStart').onclick=()=>chrome.runtime.sendMessage({type:'MONTH_START',month:mo('monthInput').value},r=>{if(chrome.runtime.lastError||!r?.ok)mo('monthStatus').textContent=chrome.runtime.lastError?.message||r?.message||'Start failed';else monthRefresh()});
mo('monthResume').onclick=()=>chrome.runtime.sendMessage({type:'MONTH_START',month:mo('monthInput').value,resume:true},r=>{if(chrome.runtime.lastError||!r?.ok)mo('monthStatus').textContent=chrome.runtime.lastError?.message||r?.message||'Resume failed';else monthRefresh()});
mo('monthStop').onclick=()=>{
 mo('monthStop').disabled=true;
 mo('monthStatus').textContent='Stop requested… cancelling the active case and preserving completed records.';
 chrome.runtime.sendMessage({type:'STOP_ALL'},r=>{
  if(chrome.runtime.lastError||!r?.ok){mo('monthStatus').textContent='Stop failed: '+(chrome.runtime.lastError?.message||r?.message||'No response');mo('monthStop').disabled=false;}
  else monthRefresh();
 });
};
mo('monthCase').onclick=()=>{const rec=monthState.processed||[];saveCsv('ascanalyst-monthly-cases.csv',[ASCReport.headers,...rec.map(r=>ASCReport.cols(ASCReport.one(r)))])};
mo('monthAudit').onclick=()=>{const rec=monthState.processed||[];saveCsv('ascanalyst-monthly-audit.csv',[['DOS','MRN','Case','Status','Failed stage','Reason'],...rec.map(r=>[r.scheduleDate,r.mrn,r.title,r.status,r.failedStage,r.reason]),...(monthState.skippedDates||[]).map(d=>[d,'','','SKIPPED_BY_SIS','CALENDAR','SIS skipped this date; not verified as having zero surgeries']),...(monthState.unverifiedEarlierDates||[]).map(d=>[d,'','','NOT_CHECKED','CALENDAR','Earlier than selected first available day; verify no earlier surgeries'])])};
monthRefresh();setInterval(monthRefresh,1500);
