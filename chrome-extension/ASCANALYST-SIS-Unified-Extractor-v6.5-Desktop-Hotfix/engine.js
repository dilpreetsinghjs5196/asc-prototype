(function(root){
const api={};
api.money=v=>{if(v==null||String(v).trim()==='')return null;let s=String(v).trim(),neg=false;if(/^\(.*\)$/.test(s)){neg=true;s=s.slice(1,-1)}if(s.startsWith('-')){if(neg)return null;neg=true;s=s.slice(1)}s=s.replace(/^\$/,'');if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(s))return null;const [a,b='']=s.replaceAll(',','').split('.');const x=Number(a)*100+Number(b.padEnd(2,'0'));return Number.isSafeInteger(x)?(neg?-x:x):null;};
api.amountFields=['balance','patient_balance','total_balance','batch_amount','check_amount','billable_charges','amount_due'];
api.normalize=rows=>rows.map(r=>({...r,amounts_minor:Object.fromEntries(api.amountFields.filter(k=>Object.hasOwn(r.values,k)).map(k=>[k,api.money(r.values[k])]))}));
api.route=(r,origin,facility,registered,core)=>{if(!registered.some(x=>x.kind===r.kind&&x.path===r.path&&x.origin===origin&&x.facility===facility))throw Error('ROUTE_NOT_REGISTERED');return core.validateUrl(r.path,origin);};
api.dailySlot=(date,tz)=>{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return {day:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}`};};
api.endpoint=s=>{const u=new URL(s);if(u.protocol!=='https:'||!(/^[a-z0-9-]+\.supabase\.co$/.test(u.hostname))||u.username||u.password||u.search||u.hash||u.port||u.pathname!=='/functions/v1/ingest-sis-staging')throw Error('INVALID_STAGING_ENDPOINT');return u.href;};
api.batch=async(job,core)=>{const b={schema_version:'6.0-batch',batch_id:job.id,facility_display_name:job.facility,connector_id:job.connector_id,status:'PARTIAL_UNCERTIFIED',created_at:job.created_at,records:job.records,errors:job.errors};if(job.facility_id)b.facility_id=job.facility_id;b.sha256=await core.digest(b);return b;};
if(typeof module!=='undefined')module.exports=api;else root.SISEngine=api;
})(globalThis);
