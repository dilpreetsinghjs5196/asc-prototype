const syncEl=id=>document.getElementById(id);
async function syncCall(type,extras={}){if(type==='SYNC_CONFIG'){try{const u=new URL(extras.config.url);if(u.protocol!=='https:'||!/^[-a-z0-9]+\.supabase\.co$/i.test(u.hostname)||u.pathname!=='/'||u.search||u.hash||u.username||u.password||u.port)throw Error('Invalid Supabase origin');if(!await chrome.permissions.request({origins:[u.origin+'/*']}))throw Error('Cloud host permission denied');}catch(e){return {ok:false,message:e.message};}}return chrome.runtime.sendMessage({type,...extras});}
async function syncRefresh(){let x=await syncCall('SYNC_STATUS'); if(!x?.ok)return;let c=x.config||{};syncEl('syncUrl').value=c.url||'';syncEl('syncKey').value=c.key||'';syncEl('syncFacility').value=c.facilityId||'';syncEl('syncTime').value=c.time||'08:00';syncEl('syncEnabled').checked=!!c.enabled;syncEl('syncConsent').checked=!!c.allowPhi;syncEl('syncStatus').textContent=(x.loggedIn?'Signed in. ':x.authStatus==='refresh_failed'?'Session needs reauthentication. ':'Not signed in. ')+(x.authMessage?x.authMessage+' ':'')+(x.lastStatus||'No sync attempted.');}
syncEl('syncSave').onclick=async()=>{let r=await syncCall('SYNC_CONFIG',{config:{url:syncEl('syncUrl').value,key:syncEl('syncKey').value,facilityId:syncEl('syncFacility').value,time:syncEl('syncTime').value,enabled:syncEl('syncEnabled').checked,allowPhi:syncEl('syncConsent').checked}});syncEl('syncStatus').textContent=r?.message||'Unknown error';if(r.ok)syncRefresh();};
syncEl('syncLogin').onclick=async()=>{let r=await syncCall('SYNC_LOGIN',{email:syncEl('syncEmail').value,password:syncEl('syncPassword').value});syncEl('syncPassword').value='';syncEl('syncStatus').textContent=r?.message||'Request failed';};
syncEl('syncLogout').onclick=async()=>{let r=await syncCall('SYNC_LOGOUT');syncEl('syncStatus').textContent=r?.message||'Request failed';};
syncEl('syncNow').onclick=async()=>{let r=await syncCall('SYNC_BATCH');syncEl('syncStatus').textContent=r?.message||'Request failed';};
syncRefresh();

syncEl('syncCloudExport').onclick=async()=>{const r=await syncCall('SYNC_CLOUD_EXPORT',{month:syncEl('syncExportMonth').value});syncEl('syncStatus').textContent=r.message||'Cloud export failed';if(r.ok){syncEl('mergeSource').value='month';syncEl('mergeSource').dispatchEvent(new Event('change'));}};

syncEl('syncBookings').onclick=async()=>{
 const status=syncEl('bookingsStatus');
 const url=syncEl('syncUrl').value.trim();
 const stored=(await syncCall('SYNC_STATUS'))?.config||{};
 if(url&&url!==String(stored.url||'').trim()){
  const saved=await syncCall('SYNC_CONFIG',{config:{url,key:syncEl('syncKey').value,facilityId:syncEl('syncFacility').value,time:syncEl('syncTime').value,enabled:syncEl('syncEnabled').checked,allowPhi:syncEl('syncConsent').checked}});
  if(!saved?.ok){status.textContent='Cloud settings could not be saved: '+(saved?.message||'Unknown error')+'. The scan can still run locally with the saved configuration, but your new form changes are not persisted.';return;}
 }
 status.textContent='Starting 60-day scan. The SIS calendar will navigate through the range…';
 const btn=syncEl('syncBookings');btn.disabled=true;
 const progressTimer=setInterval(async()=>{try{
  const r=await syncCall('SYNC_BOOKINGS_STATUS');const p=r?.progress;
  if(p?.running)status.textContent=`Scanning ${p.currentDate||'SIS'} · ${p.visitedDays||0} dates verified / 60 · ${p.appointments||0} bookings. Skipped calendar dates will be flagged, not silently counted.`;
 }catch{/* ignore transient status poll error */}},1000);
 try{const r=await syncCall('SYNC_BOOKINGS');status.textContent=r?.message||'Scan failed';}
 catch(e){status.textContent='Scan interrupted: '+String(e.message||e)+'. Check the last saved snapshot and unverified dates.';}
 finally{clearInterval(progressTimer);btn.disabled=false;}
};
syncCall('SYNC_BOOKINGS_STATUS').then(r=>{if(r?.progress?.running){const p=r.progress;syncEl('bookingsStatus').textContent=`Scan in progress: ${p.visitedDays||0} dates verified / 60 (${p.currentDate||'starting'})`;return;}if(r?.summary){const x=r.summary;syncEl('bookingsStatus').textContent=`Last scan: ${x.visitedDays} dates, ${x.appointments} bookings, ${x.failures} errors; cloud ${x.cloudStatus}`;}});

// Export the most recently observed local booking snapshot without requiring cloud sync.
// Every export includes scan coverage and identity-verification flags.
syncEl('downloadBookings').onclick=async()=>{
 const status=syncEl('bookingsStatus');
 try{
  const {ascanalystBookingsSummary:summary}=await chrome.storage.session.get('ascanalystBookingsSummary');
  if(!summary?.snapshotKey)throw Error('No booking snapshot available. Run Scan next 60 days now first.');
  const data=(await chrome.storage.session.get(summary.snapshotKey))[summary.snapshotKey];
  if(!data||!Array.isArray(data.entries))throw Error('Booking snapshot missing in Chrome storage; run the scan again.');
  const header=['Schedule Date','Patient Name','Procedure','Surgeon','MRN','SIS Appointment ID','Appointment Identity','Raw SIS Title','Scan Status','Covered Days','Unverified Dates','Cloud Status','Snapshot Captured At'];
  const clean=x=>{const t=String(x??'');return /^[=+@\-\t\r]/.test(t)?"'"+t:t;};
  const cell=x=>'"'+clean(x).replace(/"/g,'""')+'"';
  const records=data.entries.map(r=>{
   const f=ASCReport.splitTitle(r.title);
   return [r.schedule_date,f.patient,f.procedure,f.surgeon,r.mrn||'',r.source_appointment_id||'',r.source_appointment_id?'IDENTIFIED':'UNVERIFIED',r.title||'',summary.status||'',summary.visitedDays??'',(summary.unverifiedDates||[]).join('; '),summary.cloudStatus||'',summary.capturedAt||''];
  });
  if(!records.length)records.push(['','','','','','','','',summary.status||'NO_BOOKINGS',summary.visitedDays??'',(summary.unverifiedDates||[]).join('; '),summary.cloudStatus||'',summary.capturedAt||'']);
  const csv='\uFEFF'+[header,...records].map(r=>r.map(cell).join(',')).join('\r\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=`ascanalyst-upcoming-bookings-${summary.rangeStart||'scan'}-${summary.status||'partial'}.csv`;
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);
  status.textContent=`Downloaded ${data.entries.length} bookings (scan ${summary.status}; cloud ${summary.cloudStatus}). Unverified dates and appointment identities are flagged.`;
 }catch(e){status.textContent=String(e.message||e)}
};

syncEl('bookingsStop').onclick=async()=>{const e=syncEl('bookingsStatus');e.textContent='Stopping bookings scan…';const r=await syncCall('STOP_ALL');e.textContent=r?.message||'Stop request failed';};
