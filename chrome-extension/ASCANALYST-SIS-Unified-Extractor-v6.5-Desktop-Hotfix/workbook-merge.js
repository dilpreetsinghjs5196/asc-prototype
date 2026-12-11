/* Local-only XLSX merge. Preserve original parts, formulas, styles, charts and relationships.
   No network, no dependencies beyond bundled JSZip. */
(() => {
const $=id=>document.getElementById(id), NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const parser=new DOMParser(), serializer=new XMLSerializer();
let workbookFile=null, proposal=null;
const showChangeStatus=(kind,title,details)=>{const el=$('mergeChangeStatus');if(!el)return;el.hidden=false;el.className='merge-change-status '+kind;el.replaceChildren();const strong=document.createElement('strong');strong.textContent=title;const p=document.createElement('div');p.textContent=details;el.append(strong,p)};
const xml=s=>{const d=parser.parseFromString(s,'application/xml');if(d.querySelector('parsererror'))throw Error('Malformed workbook XML');return d};
const children=(parent,local)=>[...(parent?.children||[])].filter(x=>x.localName===local);
const first=(parent,local)=>children(parent,local)[0];
const text=(node)=>node?.textContent?.trim()||'';
const esc=(s)=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const alpha=n=>{let s='';for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s};
const serial=date=>Math.round((date.getTime()-Date.UTC(1899,11,30))/86400000);
const parseDate=s=>{if(s==null||s==='')return null;if(typeof s==='number')return Math.round(s);const v=String(s).trim();if(/^\d+(\.0)?$/.test(v))return Number(v);const iso=v.match(/^(\d{4})-(\d{2})-(\d{2})$/);if(iso)return serial(new Date(Date.UTC(+iso[1],+iso[2]-1,+iso[3])));const m=v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);if(m)return serial(new Date(Date.UTC(+m[3],+m[1]-1,+m[2])));const n=v.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})/i);if(n)return serial(new Date(Date.UTC(+n[3],['january','february','march','april','may','june','july','august','september','october','november','december'].indexOf(n[1].toLowerCase()),+n[2])));return null};
const norm=v=>String(v??'').trim().replace(/\.0$/,'');
const num=v=>{if(v===null||v===undefined||v==='')return null;const s=String(v).replace(/[$, ]/g,'');return /^\(?-?\d+(?:\.\d+)?\)?$/.test(s)?Number(s.replace(/[()]/g,''))*(s.startsWith('(')?-1:1):null};
const validText=v=>typeof v==='string'&&v.trim()&&!/^(pending|n\/a|na|unknown|\-)$/i.test(v.trim());
const requiredSheets=['Dashboard','Surgeon Contribution','Nov','Oct','Sept','Aug','July','June','May','April','March','February','January','2026'];
const months=['January','February','March','April','May','June','July','Aug','Sept','Oct','Nov','Dec'];
const monthLabels=['January','February','March','April','May','June','July','August','September','October','November','December'];
const sheetAliases={January:['January'],February:['February'],March:['March'],April:['April'],May:['May'],June:['June'],July:['July'],August:['Aug','August'],September:['Sept','September'],October:['Oct','October'],November:['Nov','November'],December:['Dec','December']};
const monthName=(excelDate)=>{const t=(excelDate-25569)*86400000;const d=new Date(t);return months[d.getUTCMonth()]};
const monthLabel=(excelDate)=>{const t=(excelDate-25569)*86400000;const d=new Date(t);return monthLabels[d.getUTCMonth()]};
const monthSheetFor=(excelDate,parts)=>{const label=monthLabel(excelDate),names=sheetAliases[label]||[];return names.find(n=>parts.list.some(x=>x.name===n))||null};
const cellMap=(row)=>new Map(children(row,'c').map(c=>[c.getAttribute('r')?.match(/^[A-Z]+/)?.[0],c]));
const cellValue=(c,shared)=>{if(!c)return null;const type=c.getAttribute('t'),v=first(c,'v');if(type==='s')return shared[Number(text(v))]||'';if(type==='inlineStr')return text(first(c,'is'));if(type==='str')return text(v);if(first(c,'f'))return null;const raw=text(v);return raw===''?null:Number.isNaN(Number(raw))?raw:Number(raw)};
const putCell=(row,col,value)=>{if(value===null||value===undefined)return;let c=cellMap(row).get(col);if(!c){c=row.ownerDocument.createElementNS(NS,'c');c.setAttribute('r',col+row.getAttribute('r'));const index=Object.keys(Object.fromEntries(cellMap(row))).length;const all=children(row,'c');const dest=all.find(x=>toIndex(x.getAttribute('r').match(/^[A-Z]+/)[0])>toIndex(col));row.insertBefore(c,dest||null)}
 if(first(c,'f'))throw Error('Cannot overwrite formula '+c.getAttribute('r'));
 while(c.firstChild)c.removeChild(c.firstChild);
 if(typeof value==='number'){c.removeAttribute('t');const v=row.ownerDocument.createElementNS(NS,'v');v.textContent=String(value);c.append(v)}
 else{c.setAttribute('t','inlineStr');const is=row.ownerDocument.createElementNS(NS,'is'),t=row.ownerDocument.createElementNS(NS,'t');t.textContent=String(value);is.append(t);c.append(is)}
};
const toIndex=s=>[...s].reduce((a,c)=>a*26+c.charCodeAt(0)-64,0);
const PLASTIC_SURGEONS=['prysi','basile','burchhardt','bonett','walsh','jacobs','klausner','baccaro'];
const ensureCell=(row,col)=>{let c=cellMap(row).get(col);if(c)return c;c=row.ownerDocument.createElementNS(NS,'c');c.setAttribute('r',col+row.getAttribute('r'));const dest=children(row,'c').find(x=>toIndex((x.getAttribute('r')||'').match(/^[A-Z]+/)?.[0]||'ZZZ')>toIndex(col));row.insertBefore(c,dest||null);return c};
const rowColorCategory=(row,shared)=>{
 const c=cellMap(row),v=col=>String(cellValue(c.get(col),shared)??'').trim(),upper=col=>v(col).toUpperCase();
 const coding=upper('R'),cpt=upper('D'),medicare=upper('J'),surgeon=v('C').toLowerCase(),selfPay=v('L');
 const all=['D','E','G','I','J','L','P','R'].map(v).join(' ').toUpperCase();
 // Priority is intentional and mirrors the workbook legend/business rules.
 if(/PENDING CODING|CPT EXTRACTED\s*-\s*REVIEW/.test(coding)||/^(PENDING|PENDING CODING)$/.test(cpt))return 'pending';
 if(medicare&&!/^(N\/?A|NA|NONE|-)$/.test(medicare))return 'medicare';
 const hasSelfPay=selfPay!==''&&!/^(N\/?A|NA|NONE|-)$/.test(selfPay);
 if(hasSelfPay&&PLASTIC_SURGEONS.some(x=>surgeon.includes(x)))return 'plastics';
 if(hasSelfPay)return 'selfpay';
 if(/PROBONO|PRO BONO|WRITE\s*OFF\s*-?\s*PROBONO/.test(all))return 'probono';
 return 'none';
};
const rowNumber=r=>Number(r?.getAttribute('r')||0);
async function makeRowColorEngine(z,cache,shared){
 const styleFile=z.file('xl/styles.xml');if(!styleFile)return null;
 const d=xml(await styleFile.async('string')),cellXfs=first(d.documentElement,'cellXfs');if(!cellXfs)return null;
 const xfs=()=>children(cellXfs,'xf');
 const firstMonth=['Oct','Nov','Dec','Sept','Aug','July','June','May','April','March','February','January'].map(n=>cache.get(n)).find(Boolean);if(!firstMonth)return null;
 const legendFill=(rowNum,col)=>{const row=children(firstMonth.data,'row').find(r=>rowNumber(r)===rowNum),c=row&&cellMap(row).get(col);if(!c)return null;const sid=Number(c.getAttribute('s')||0),xf=xfs()[sid];return xf?Number(xf.getAttribute('fillId')||0):null};
 const fills={probono:legendFill(1,'G'),pending:legendFill(1,'H'),medicare:legendFill(2,'G'),plastics:legendFill(3,'G'),selfpay:legendFill(4,'G'),none:0};
 if(Object.entries(fills).some(([k,v])=>k!=='none'&&(v===null||Number.isNaN(v))))return null;
 const variants=new Map();
 const styleWithFill=(base,fill)=>{base=Number(base||0);if(fill===null||fill===undefined)return base;const key=base+'|'+fill;if(variants.has(key))return variants.get(key);const baseXf=xfs()[base]||xfs()[0];if(!baseXf)return base;const current=Number(baseXf.getAttribute('fillId')||0);if(current===fill){variants.set(key,base);return base}const xf=baseXf.cloneNode(true);xf.setAttribute('fillId',String(fill));xf.setAttribute('applyFill','1');cellXfs.append(xf);const id=xfs().length-1;cellXfs.setAttribute('count',String(xfs().length));variants.set(key,id);return id};
 const apply=(row)=>{if(!row)return;const cat=rowColorCategory(row,shared),fill=fills[cat]??fills.none;for(let i=0;i<18;i++){const col=alpha(i),c=ensureCell(row,col),base=Number(c.getAttribute('s')||0),sid=styleWithFill(base,fill);c.setAttribute('s',String(sid))}return cat};
 const applyAll=()=>{for(const [name,sh] of cache){if(name==='2026'){for(const item of sh.rows)if(item.mrn&&item.date)apply(item.row)}else if(Object.values(sheetAliases).flat().includes(name)){for(const item of sh.rows)if(item.mrn&&item.date)apply(item.row)}}z.file('xl/styles.xml',serializer.serializeToString(d))};
 return {apply,applyAll,fills,doc:d};
}
const docParts=async(z)=>{const w=xml(await z.file('xl/workbook.xml').async('string')),r=xml(await z.file('xl/_rels/workbook.xml.rels').async('string'));const rel=new Map([...r.documentElement.children].map(x=>[x.getAttribute('Id'),x.getAttribute('Target')]));const list=children(first(w.documentElement,'sheets'),'sheet').map(s=>{const rid=[...s.attributes].find(a=>a.localName==='id'&&a.namespaceURI?.includes('relationships'))?.value;let target=rel.get(rid)||'';target=target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\.\//,'');return {name:s.getAttribute('name'),part:target};});let strings=[];if(z.file('xl/sharedStrings.xml')){const s=xml(await z.file('xl/sharedStrings.xml').async('string'));strings=children(s.documentElement,'si').map(n=>n.textContent||'')};return {w,r,list,strings}};
const indexSheet=async(z,s,shared)=>{const d=xml(await z.file(s.part).async('string'));const data=first(d.documentElement,'sheetData');if(!data)throw Error('Missing sheetData for '+s.name);const rows=children(data,'row');const result=rows.filter(x=>Number(x.getAttribute('r'))>=8).map(row=>{let cells=cellMap(row);return {row,cells,mrn:norm(cellValue(cells.get('B'),shared)),date:parseDate(cellValue(cells.get('A'),shared))}});return {d,data,rows:result}};
async function addAudit(z,parts,rows){
 const ct=xml(await z.file('[Content_Types].xml').async('string'));
 // Remove prior generated review sheet only from *a new import*, never delete from the source.
 const max=Math.max(...Object.keys(z.files).map(p=>+(p.match(/^xl\/worksheets\/sheet(\d+)\.xml$/)?.[1]||0)))+1;
 const columns=['Imported At','Scheduled DOS','Patient MRN','Scheduled Surgery / Case ID','Invoice Date','Extraction','Matching','Decision','Target','Changes','Invoice Balance','Reason / Review Notes'];
 const data=[columns,...rows.map(r=>[r.time,r.scheduleDate,r.mrn,(r.caseTitle+(r.caseId?' | Case ID '+r.caseId:'')),r.invoiceDate,r.extraction,r.match,r.action,r.location,r.updates,r.balance,r.notes])];
 const sheet=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="22" customWidth="1"/><col min="2" max="12" width="23" customWidth="1"/></cols><sheetData>${data.map((row,i)=>`<row r="${i+1}">${row.map((v,j)=>v===null||v===undefined||v===''?'':`<c r="${alpha(j)}${i+1}" t="inlineStr"><is><t>${esc(String(v))}</t></is></c>`).join('')}</row>`).join('')}</sheetData><autoFilter ref="A1:L${data.length}"/></worksheet>`;
 z.file(`xl/worksheets/sheet${max}.xml`,sheet);
 const sh=first(parts.w.documentElement,'sheets');const maxId=Math.max(0,...children(sh,'sheet').map(s=>+s.getAttribute('sheetId')))+1;
 const allRels=[...parts.r.documentElement.children].map(x=>x.getAttribute('Id'));let id=1;while(allRels.includes('rId'+id))id++;const rid='rId'+id;
 const e=parts.w.createElementNS(NS,'sheet');e.setAttribute('name',parts.list.some(x=>x.name==='SIS Import Review')?'SIS Import Review 2':'SIS Import Review');e.setAttribute('sheetId',String(maxId));e.setAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','r:id',rid);sh.append(e);
 const re=parts.r.createElementNS(parts.r.documentElement.namespaceURI,'Relationship');re.setAttribute('Id',rid);re.setAttribute('Type','http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet');re.setAttribute('Target',`worksheets/sheet${max}.xml`);parts.r.documentElement.append(re);
 const ov=ct.createElementNS(ct.documentElement.namespaceURI,'Override');ov.setAttribute('PartName',`/xl/worksheets/sheet${max}.xml`);ov.setAttribute('ContentType','application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');ct.documentElement.append(ov);
 z.file('xl/workbook.xml',serializer.serializeToString(parts.w));z.file('xl/_rels/workbook.xml.rels',serializer.serializeToString(parts.r));z.file('[Content_Types].xml',serializer.serializeToString(ct));
}
const DEVICE_CODES=new Set(['C1789','C1889','C1762','C1713','L8600']);
const moneyValue=v=>{const n=num(v);return n===null?0:n};
const transactionAmount=t=>{const c=moneyValue(t.charges),a=moneyValue(t.adjustments);return c!==0?Math.abs(c):a!==0?Math.abs(a):0};
const caseFields=rec=>{
 const d=rec.caseDetails||{};
 return {surgeon:d.physician||rec.surgeon||'',procedure:d.procedure||rec.procedure||'',anesthesia:d.anesthesia||rec.anesthesia||'',startTime:d.startTime||rec.startTime||'',orTimeBooked:d.orTimeBooked||rec.orTimeBooked||'',deposit:d.deposit||rec.deposit||''};
};
const financial=(rec)=>{
 const inv=rec.invoice||{},transactions=Array.isArray(inv.transactions)?inv.transactions:[];
 const codeRows=transactions.filter(x=>/\b(?:\d{5}|\d{4}[A-Z]|[A-Z]\d{4})\s*;/i.test(x.description||''));
 const allCodes=[...new Set(codeRows.flatMap(x=>[...String(x.description).matchAll(/\b(\d{5}|\d{4}[A-Z]|[A-Z]\d{4})\s*;/gi)].map(m=>m[1].toUpperCase())))];
 const deviceCodes=allCodes.filter(c=>DEVICE_CODES.has(c));
 const procedureCodes=allCodes.filter(c=>!DEVICE_CODES.has(c));
 const procedureRows=codeRows.filter(x=>[...String(x.description).matchAll(/\b(\d{5}|\d{4}[A-Z]|[A-Z]\d{4})\s*;/gi)].some(m=>!DEVICE_CODES.has(m[1].toUpperCase())));
 const billingDescription=procedureRows.map(x=>String(x.description||'').replace(/^\(\d+\)\s*/,'').trim()).filter(Boolean).join(' | ').slice(0,500);
 const writeOffRows=transactions.filter(x=>/write\s*-?\s*off|contractual|contract adjustment|allowed amount adjustment/i.test(x.description||''));
 const insurancePaymentRows=transactions.filter(x=>/(insurance|medicare|medicaid|payer|aetna|cigna|bcbs|blue cross|united|humana)[\s\S]{0,40}\bpayment\b|\bpayment\b[\s\S]{0,40}(insurance|medicare|medicaid|payer|aetna|cigna|bcbs|blue cross|united|humana)/i.test(x.description||''));
 const prepaymentRows=transactions.filter(x=>/\bpre\s*-?payment\b|\bprepayment\b|cosmetic payment|self[- ]?pay payment/i.test(x.description||''));
 const denial=transactions.some(x=>/not medically necessary|denied|denial|non[- ]covered/i.test(x.description||''));
 const charges=procedureRows.reduce((a,x)=>a+Math.max(0,moneyValue(x.charges)),0);
 const writeOff=writeOffRows.reduce((a,x)=>a+transactionAmount(x),0);
 const insurancePaid=insurancePaymentRows.reduce((a,x)=>a+transactionAmount(x),0);
 const prepayment=prepaymentRows.reduce((a,x)=>a+transactionAmount(x),0);
 const insuranceDue=Math.max(0,moneyValue(inv.totals?.insuranceDue));
 const patientDue=Math.max(0,moneyValue(inv.totals?.patientDue));
 const parsedTotalBalance=num(inv.totals?.totalBalance),hasTotalBalance=parsedTotalBalance!==null,totalBalance=Math.max(0,parsedTotalBalance||0);
 let expected=null;
 if(charges>0&&writeOff>0&&charges>=writeOff)expected=+(charges-writeOff).toFixed(2);
 else if(insuranceDue+insurancePaid>0)expected=+(insuranceDue+insurancePaid).toFixed(2);
 let actual=null,pending=null,selfpay=null;
 if(insurancePaid>0)actual=+insurancePaid.toFixed(2);
 else if(expected&&expected>0)actual='Pending';
 if(hasTotalBalance&&totalBalance===0)pending=0;
 else if(expected&&expected>0)pending=+Math.max(0,insuranceDue||expected-(insurancePaid||0)).toFixed(2);
 else if(insuranceDue>0)pending=+insuranceDue.toFixed(2);
 // A prepayment is only classified as self-pay when the invoice has no insurance balance/evidence.
 if(prepayment>0 && !(expected>0) && insuranceDue===0)selfpay=+prepayment.toFixed(2);
 const fields=caseFields(rec);
 return {cpt:procedureCodes.join(', '),deviceCodes:deviceCodes.join(', '),billingDescription,description:fields.procedure||billingDescription,
  expected,actual,selfpay,pending,insurancePaid,prepayment,insuranceDue,patientDue,totalBalance,denial,
  invoiceDate:inv.invoiceDate||'',mrn:inv.mrn||'',hasInvoice:transactions.length>0,fields};
};
const comparable=v=>String(v??'').trim().replace(/\s+/g,' ').toLowerCase();
function proposeUpdate(row,col,value,changes,notes,{authoritative=false,allowPending=true}={}){
 if(value===null||value===undefined||value==='')return;
 const cell=row.cells.get(col),old=cellValue(cell,proposal.parts.strings);
 if(first(cell,'f'))return;
 const blank=old===null||old===''||(allowPending&&/^(pending(?: coding)?|n\/a|na|unknown)$/i.test(String(old).trim()));
 if(blank||authoritative){
  if(comparable(old)!==comparable(value))changes.push({col,value,old});
 } else if(comparable(old)!==comparable(value))notes.push(`${col} conflict: workbook=${old}; SIS=${value}; retained`);
}
function evaluate(rec,monthRow,annualRow){
 const f=financial(rec),notes=[],updates=[];
 const fields=f.fields;
 if(!monthRow)return {action:'REVIEW_NO_EXISTING_CASE',notes:'No exact MRN + DOS row in month sheet; insertion can use verified schedule data even if billing is not generated',changes:[]};
 const scheduleVerified=!!rec.caseDetails?.ok;
 if(scheduleVerified){
  proposeUpdate(monthRow,'C',fields.surgeon,updates,notes,{authoritative:true});
  proposeUpdate(monthRow,'E',fields.procedure,updates,notes,{authoritative:true});
  proposeUpdate(monthRow,'M',fields.anesthesia,updates,notes,{authoritative:true});
  proposeUpdate(monthRow,'N',fields.orTimeBooked,updates,notes,{authoritative:true});
 }
 if(f.hasInvoice){
  if(f.mrn&&norm(rec.mrn)!==norm(f.mrn))return {action:'REVIEW_MRN_MISMATCH',notes:'Invoice and schedule MRN differ',changes:[]};
  proposeUpdate(monthRow,'D',f.cpt,updates,notes,{authoritative:true});
  // Use SIS Case Details for E when available; billing description is fallback only.
  if(!scheduleVerified)proposeUpdate(monthRow,'E',f.billingDescription,updates,notes,{authoritative:true});
  if(f.expected!==null)proposeUpdate(monthRow,'G',f.expected,updates,notes,{authoritative:true,allowPending:true});
  if(f.actual!==null)proposeUpdate(monthRow,'I',f.actual,updates,notes,{authoritative:true,allowPending:true});
  if(f.selfpay!==null)proposeUpdate(monthRow,'L',f.selfpay,updates,notes,{authoritative:true,allowPending:true});
  if(f.pending!==null)proposeUpdate(monthRow,'P',f.pending,updates,notes,{authoritative:true,allowPending:true});
  if(f.deviceCodes)notes.push(`Device/implant codes excluded from CPT column: ${f.deviceCodes}`);
  let coding='';
  if(f.denial&&validText(f.cpt))coding='COMPLETE - INSURANCE DENIED';
  else if(validText(f.cpt))coding='CPT EXTRACTED - REVIEW';
  if(coding)proposeUpdate(monthRow,'R',coding,updates,notes,{authoritative:true});
 }else{
  // Schedule truth is useful even when billing has not been generated.
  if(scheduleVerified){
   proposeUpdate(monthRow,'D','Pending',updates,notes,{authoritative:false});
   proposeUpdate(monthRow,'I','Pending',updates,notes,{authoritative:false});
   proposeUpdate(monthRow,'R','PENDING CODING',updates,notes,{authoritative:false});
   notes.push('Schedule fields verified; invoice not generated/extracted yet');
  }else if(rec.status!=='COMPLETE')return {action:'REVIEW_EXTRACTION',notes:rec.reason||'Incomplete extraction',changes:[]};
 }
 if(!annualRow)notes.push('No unique matching annual 2026 row; annual values unchanged');
 return {action:updates.length?'UPDATE_EXISTING':'REVIEW_NO_SAFE_CHANGES',notes:notes.join('; ')||'Existing fields already match verified SIS values',changes:updates};
}
async function prepare(file){
 if(!file)throw Error('Choose the original case-log XLSX');
 const z=await JSZip.loadAsync(await file.arrayBuffer());const parts=await docParts(z);
 const missing=requiredSheets.filter(s=>!parts.list.some(x=>x.name===s));if(missing.length)throw Error('Workbook tabs do not match the case log. Missing: '+missing.join(', '));
 const source=$('mergeSource').value;
 const saved=await chrome.storage.session.get(['batchState','latest']);
 let batch={},items=[];
 if(source==='current'){
  const inv=saved.latest;
  if(!inv?.mrn||!Array.isArray(inv.transactions)||!inv.transactions.length)throw Error('No readable current invoice. Extract an invoice first.');
  const proc=inv.transactions.filter(x=>/\b(?:\d{5}|\d{4}[A-Z]|[A-Z]\d{4})\s*;/i.test(x.description||''));
  const dates=[...new Set(proc.map(x=>x.date).filter(x=>parseDate(x)!==null))];
  const dos=dates.length===1?dates[0]:'';
  batch={dateLabel:dos,source:'current'};
  items=[{mrn:String(inv.mrn),title:inv.patientName||'Current extracted invoice',status:'COMPLETE',reason:'',invoice:inv,caseId:''}];
 }else if(source==='month'){
  const mon=(await chrome.storage.session.get('monthState')).monthState||{};if(mon.running)throw Error('Monthly extraction is still running');
  if(!mon.processed?.length)throw Error('No monthly case records collected');
  batch={dateLabel:mon.month,source:'month'};items=mon.processed;
 }else{
  batch=saved.batchState||{};items=batch.processed||[];
  if(!items.length)throw Error('No batch cases collected. Run batch extraction first, or select Current extracted invoice.');
 }
 if(items.some(r=>{const d=parseDate(r.scheduleDate||r.dayISO||batch.dateLabel);return d&&new Date(Date.UTC(1899,11,30)+d*86400000).getUTCFullYear()!==2026;}))throw Error('This workbook template accepts 2026 cases only. Export other years as CSV.');
 const monthSheetNames=new Set(parts.list.filter(x=>Object.values(sheetAliases).flat().includes(x.name)).map(x=>x.name));
 const cache=new Map();for(const s of parts.list.filter(x=>monthSheetNames.has(x.name)||x.name==='2026'))cache.set(s.name,await indexSheet(z,s,parts.strings));
 proposal={z,parts,cache,batch,items,fileName:file.name};
 const audit=[];let matched=0,pending=0,changes=0;
 for(const rec of items){
  const scheduled=parseDate(rec.scheduleDate||rec.dayISO||batch.dateLabel),mn=scheduled?monthSheetFor(scheduled,parts):null,sh=mn?cache.get(mn):null;
  const matches=sh?.rows.filter(r=>r.mrn===norm(rec.mrn)&&r.date===scheduled)||[];
  const annual=cache.get('2026')?.rows.filter(r=>r.mrn===norm(rec.mrn)&&r.date===scheduled)||[];
  const decision=!scheduled?{action:'REVIEW_DOS_UNKNOWN',notes:'Procedure date of service cannot be uniquely determined; no workbook cells changed',changes:[]}:matches.length===1?evaluate(rec,matches[0],annual.length===1?annual[0]:null):{action:matches.length>1?'REVIEW_DUPLICATE':'REVIEW_NO_EXISTING_CASE',notes:matches.length>1?'Multiple matching rows':'Missing from monthly sheet; approval required for insertion into month and annual sheets',changes:[]};
  if(matches.length===1)matched++;if(decision.action.startsWith('REVIEW'))pending++;changes+=decision.changes.length;
  const f=financial(rec);
  audit.push({time:new Date().toISOString(),scheduleDate:rec.scheduleDate||rec.dayISO||batch.dateLabel,mrn:rec.mrn,caseTitle:rec.title,caseId:rec.caseId||'',invoiceDate:rec.invoice?.invoiceDate||'',extraction:rec.status,match:matches.length===1?'EXACT':matches.length===0?'NOT_FOUND':'AMBIGUOUS',action:decision.action,location:matches.length===1?`${mn}!${matches[0].row.getAttribute('r')}`:'',updates:decision.changes.map(x=>`${x.col}: ${x.old??'blank'} → ${x.value}`).join(' | '),balance:f.totalBalance,notes:decision.notes||rec.reason||''});
 }
 proposal.audit=audit;
 const seen=new Map();for(const a of audit){const key=a.mrn+'|'+parseDate(a.scheduleDate);seen.set(key,(seen.get(key)||0)+1)}
 for(const a of audit){if(a.action!=='REVIEW_NO_EXISTING_CASE')continue;
  const serialDate=parseDate(a.scheduleDate),month=serialDate?monthSheetFor(serialDate,parts):null,ms=month?cache.get(month):null,as=cache.get('2026');
  const rec=items.find(r=>norm(r.mrn)===norm(a.mrn)&&parseDate(r.scheduleDate||r.dayISO||batch.dateLabel)===serialDate);
  const existsAnnual=as?.rows.some(r=>r.mrn===norm(a.mrn)&&r.date===serialDate);
  const scheduleVerified=!!rec?.caseDetails?.ok;
  const invoiceVerified=!!(rec?.invoice?.transactions?.length&&(!rec.invoice.mrn||norm(rec.invoice.mrn)===norm(a.mrn)));
  const valid=serialDate&&month&&ms&&as&&!existsAnnual&&seen.get(a.mrn+'|'+serialDate)===1&&a.mrn&&/^\d+$/.test(norm(a.mrn))&&(scheduleVerified||invoiceVerified);
  if(valid){a.action='AWAITING_APPROVAL';a.notes=`New case: approve insertion into ${month} and 2026. Schedule fields will be written now; billing fields are written only when verified.`}
  else a.notes+='; insertion withheld: duplicate, annual mismatch, missing date, or neither schedule nor invoice identity was verified';
 }
 const eligible=audit.filter(a=>a.action==='AWAITING_APPROVAL');
 const preview=$('newCasePreview'),list=$('newCaseList');preview.hidden=!eligible.length;
 list.replaceChildren();for(const a of eligible){
  const wrap=document.createElement('label');wrap.style.cssText='display:flex;gap:9px;align-items:flex-start;padding:9px;border-bottom:1px solid #dae4ec;font-size:12px';
  const cb=document.createElement('input');cb.type='checkbox';cb.dataset.auditIndex=String(audit.indexOf(a));cb.className='insertApproval';
  const label=document.createElement('span');const sd=parseDate(a.scheduleDate);label.textContent=`${a.scheduleDate} · MRN ${a.mrn} · ${a.caseTitle} — ${sd?monthSheetFor(sd,parts):'month'} + 2026`;
  wrap.append(cb,label);list.append(wrap);
 }
 $('mergeSummary').textContent=`${items.length} ${source==='current'?'current invoice':source==='month'?'monthly cases':'daily batch cases'} • ${matched} exact row matches • ${changes} verified cell updates • ${pending} review decisions • ${eligible.length} missing cases awaiting approval. Schedule-only cases are supported; financial values are written only from classified ledger evidence.`;
 const reviewCount=eligible.length;
 if(changes>0){showChangeStatus('will-change','CHANGES FOUND — ready for review',`${changes} verified month-sheet cell updates across ${audit.filter(a=>a.action==='UPDATE_EXISTING').length} matching cases. Matching 2026 cells will also update. ${reviewCount} optional new-case insertions need approval.`)}
 else if(reviewCount){showChangeStatus('needs-review','NEW SCHEDULE CASES FOUND',`${reviewCount} cases are missing from the workbook and can be inserted from verified SIS schedule data even when invoices are not generated yet.`)}
 else{showChangeStatus('no-change','NO CHANGES FOUND',`Compared ${items.length} source cases with this workbook; verified fields already match or require manual review.`)}
 $('mergeDownload').disabled=changes===0&&reviewCount===0;
}


// Structural XLSX changes: insert inside the month section, never below its TOTALS.
// Every insertion shifts all affected cells / ranges and preserves styles and worksheet components.
const allSheetNames=['January','February','March','April','May','June','July','Aug','Sept','Oct','Nov','Dec','December','2026'];
function namedRow(sheet,label){return sheet.rows.find(x=>String(cellValue(x.cells.get('O'),proposal.parts.strings)||'').trim().toUpperCase()==='TOTALS' && rowNumber(x.row)>=8 && (!label || rowNumber(x.row)>label))}
function annualSection(sheet,month){
 const order={January:1,February:2,March:3,April:4,May:5,June:6,July:7,Aug:8,August:8,Sept:9,September:9,Oct:10,October:10,Nov:11,November:11,Dec:12,December:12};
 const rows=children(sheet.data,'row'),targetMonth=order[month];if(!targetMonth)return null;
 const sections=[];
 for(const r of rows){
  const a=cellValue(cellMap(r).get('A'),proposal.parts.strings);
  if(typeof a!=='string')continue;
  const label=a.trim();const key=Object.keys(order).find(k=>k.toUpperCase()===label.toUpperCase());
  if(key)sections.push({month:key,row:rowNumber(r),order:order[key]});
 }
 const found=sections.find(x=>x.order===targetMonth);if(!found)return null;
 const next=sections.find(x=>x.row>found.row);const limit=next?next.row:Infinity;
 const totals=rows.find(r=>rowNumber(r)>found.row&&rowNumber(r)<limit&&String(cellValue(cellMap(r).get('O'),proposal.parts.strings)||'').trim().toUpperCase()==='TOTALS');
 return totals?{start:found.row,stop:rowNumber(totals),hasTotal:true}:(next?{start:found.row,stop:next.row,hasTotal:false}:null);
}
function monthlySection(sheet){
 const r=children(sheet.data,'row').find(x=>rowNumber(x)>=8&&String(cellValue(cellMap(x).get('O'),proposal.parts.strings)||'').trim().toUpperCase()==='TOTALS');
 return r?{start:7,stop:rowNumber(r)}:null;
}
function adjustRefsFormula(expression, targetName, localName, insertAt){
 if(!expression)return expression;
 // Protect quoted formula strings; rewrite only A1 references in supported formula syntax.
 return expression.replace(/("(?:[^"]|"")*")|((?:'((?:[^']|'')+)'|([A-Za-z_][\w .-]*))!)?(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?/g,(full,quoted,prefix,quotedSheet,bareSheet,ref1,ref2)=>{
  if(quoted)return full;
  const sh=quotedSheet?.replace(/''/g,"'")||bareSheet||localName;
  if(sh!==targetName)return full;
  const row=n=>+(n.match(/\d+$/)||['0'])[0];
  const shift=n=>n.replace(/\d+$/,m=>String(+m+(+m>=insertAt?1:0)));
  return (prefix||'')+shift(ref1)+(ref2?':'+shift(ref2):'');
 });
}
function shiftRangeRef(ref,at){return ref.replace(/([A-Z]+\$?)(\d+)/g,(m,c,n)=>c+(+n>=at?+n+1:n))}
function shiftSheet(sheet,at, sheetName){
 const raw=children(sheet.data,'row');
 for(const row of raw.slice().reverse()){
  const n=rowNumber(row);if(n<at)continue;
  row.setAttribute('r',String(n+1));
  for(const c of children(row,'c')){const v=c.getAttribute('r');if(v)c.setAttribute('r',v.replace(/\d+$/,String(n+1)))}
 }
 for(const item of sheet.rows){const n=rowNumber(item.row);item.cells=cellMap(item.row)}
 // Worksheet geometric metadata such as merges and conditional formatting shift along with data.
 const descendants=sheet.d.getElementsByTagName('*');
 for(const el of [...descendants]){if(['mergeCell','hyperlink','conditionalFormatting','dataValidation','autoFilter','sqref','dimension'].includes(el.localName)){
   for(const attr of ['ref','sqref'])if(el.hasAttribute(attr))el.setAttribute(attr,el.getAttribute(attr).split(/\s+/).map(x=>shiftRangeRef(x,at)).join(' '));
 }}
 const newRow=sheet.d.createElementNS(NS,'row');newRow.setAttribute('r',String(at));
 const after=children(sheet.data,'row').find(r=>rowNumber(r)>at);sheet.data.insertBefore(newRow,after||null);
 const styleSource=children(sheet.data,'row').filter(r=>rowNumber(r)<at&&rowNumber(r)>=8).at(-1);
 if(styleSource){for(const a of [...styleSource.attributes])if(['ht','customHeight','s','customFormat'].includes(a.name))newRow.setAttribute(a.name,a.value);
   for(const c of children(styleSource,'c')){const letter=(c.getAttribute('r')||'').match(/^[A-Z]+/)?.[0];if(!letter)continue;const fresh=sheet.d.createElementNS(NS,'c');fresh.setAttribute('r',letter+at);if(c.hasAttribute('s'))fresh.setAttribute('s',c.getAttribute('s'));newRow.append(fresh)}
 }
 sheet.rows.push({row:newRow,cells:cellMap(newRow),mrn:'',date:null});sheet.rows.sort((a,b)=>rowNumber(a.row)-rowNumber(b.row));
 // Existing cached formulas must be shifted after row movement. Each sheet's formulas rewritten globally below.
 return newRow;
}
function sumTotals(sheet,segment){
 if(!segment||segment.hasTotal===false)return;
 const total=children(sheet.data,'row').find(r=>rowNumber(r)===segment.stop);
 if(!total)return;
 const firstRow=segment.start+1,lastRow=segment.stop-1;
 for(const col of ['F','G','H','I','L','P','Q']){
  let cell=cellMap(total).get(col);if(!cell){cell=sheet.d.createElementNS(NS,'c');cell.setAttribute('r',col+segment.stop);total.append(cell)}
  while(cell.firstChild)cell.removeChild(cell.firstChild);cell.removeAttribute('t');const formula=sheet.d.createElementNS(NS,'f');formula.textContent=`SUM(${col}${firstRow}:${col}${lastRow})`;cell.append(formula)
 }
}
function addFormula(row,col,formula){
 let c=cellMap(row).get(col);if(!c){c=row.ownerDocument.createElementNS(NS,'c');c.setAttribute('r',col+row.getAttribute('r'));row.append(c)}
 while(c.firstChild)c.removeChild(c.firstChild);c.removeAttribute('t');const f=row.ownerDocument.createElementNS(NS,'f');f.textContent=formula;c.append(f);
}
async function updateAllReferences(inserts,z,cache,parts){
 if(!inserts.length)return;
 const docs=new Map();for(const entry of parts.list){
  const known=cache.get(entry.name);docs.set(entry.name,known?known.d:xml(await z.file(entry.part).async('string')));
 }
 // We adjust every formula in all 14 original worksheets, not only the edited monthly sheets.
 for(const [name,d] of docs){
  for(const f of [...d.getElementsByTagNameNS(NS,'f')]){
   let value=f.textContent;for(const ins of inserts)value=adjustRefsFormula(value,ins.sheet,name,ins.at);f.textContent=value;
  }
  // Defined names in workbook are adjusted separately.
  const entry=parts.list.find(x=>x.name===name);if(entry)z.file(entry.part,serializer.serializeToString(d));
 }
 for(const el of [...parts.w.getElementsByTagNameNS(NS,'definedName')]){
  let val=el.textContent;for(const ins of inserts)val=adjustRefsFormula(val,ins.sheet,'',ins.at);el.textContent=val;
 }
}
function dashboardRebuild(sheet,cache){
 const rows=children(first(sheet.d.documentElement,'sheetData'),'row');
 const rowByA=(label)=>rows.find(r=>String(cellValue(cellMap(r).get('A'),proposal.parts.strings)||'').trim().toLowerCase()===String(label).toLowerCase());
 const entries=[['January','January'],['February','February'],['March','March'],['April','April'],['May','May'],['June','June'],['July','July'],['August','Aug'],['September','Sept'],['October','Oct'],['November','Nov'],['December',cache.has('Dec')?'Dec':'December']];
 const monthRows=[];
 for(const [label,name] of entries){
  const source=cache.get(name),segment=source&&monthlySection(source),dash=rowByA(label);if(!source||!segment||!dash)continue;
  monthRows.push(rowNumber(dash));const quote=`'${name}'`,start=segment.start+1,end=segment.stop-1,total=segment.stop;
  addFormula(dash,'B',`COUNTA(${quote}!B${start}:B${end})`);
  for(const [col,from] of [['C','G'],['D','I'],['E','L'],['F','P'],['G','Q']])addFormula(dash,col,`${quote}!${from}${total}`);
  addFormula(dash,'H',`SUMPRODUCT(--(((${quote}!I${start}:I${end}="Pending")+(${quote}!L${start}:L${end}="Pending")+(${quote}!P${start}:P${end}>0))>0))`);
  addFormula(dash,'I',`COUNTIF(${quote}!R${start}:R${end},"PENDING CODING")+COUNTIF(${quote}!R${start}:R${end},"CPT EXTRACTED - REVIEW")`);
 }
 const summary=rows.find(r=>/^YTD TOTAL$/i.test(String(cellValue(cellMap(r).get('A'),proposal.parts.strings)||'').trim()));
 if(summary&&monthRows.length){const lo=Math.min(...monthRows),hi=Math.max(...monthRows);for(const col of ['B','C','D','E','F','G','H','I'])addFormula(summary,col,`SUM(${col}${lo}:${col}${hi})`)}
 const summaryRow=summary?rowNumber(summary):null;
 if(summaryRow){
  let metric=rows.find(r=>/TOTAL CASES/i.test(String(cellValue(cellMap(r).get('A'),proposal.parts.strings)||'')))||rows.find(r=>rowNumber(r)===summaryRow+4);
  if(metric){addFormula(metric,'A',`"TOTAL CASES"&CHAR(10)&TEXT(B${summaryRow},"0")`);addFormula(metric,'C',`"TOTAL REVENUE"&CHAR(10)&TEXT(G${summaryRow},"$#,##0.00")`);addFormula(metric,'E',`"KNOWN PENDING $"&CHAR(10)&TEXT(F${summaryRow},"$#,##0.00")`);addFormula(metric,'G',`"PENDING CASES"&CHAR(10)&TEXT(H${summaryRow},"0")`)}
  let pending=rows.find(r=>/PENDING CODING CASES/i.test(String(cellValue(cellMap(r).get('A'),proposal.parts.strings)||'')))||rows.find(r=>rowNumber(r)===summaryRow+7);if(pending)addFormula(pending,'A',`"PENDING CODING CASES: "&TEXT(I${summaryRow},"0")`);
 }
}
function writeNewCase(row,rec,serialDate){
 const f=financial(rec),fields=f.fields;
 putCell(row.row,'A',serialDate);putCell(row.row,'B',Number(rec.mrn));
 if(fields.surgeon)putCell(row.row,'C',fields.surgeon);
 putCell(row.row,'D',f.cpt||'Pending');
 if(f.description)putCell(row.row,'E',f.description);
 if(f.deviceCodes){putCell(row.row,'F','Pending');putCell(row.row,'K','Pending')}
 if(f.expected!==null)putCell(row.row,'G',f.expected);
 if(f.actual!==null)putCell(row.row,'I',f.actual);else putCell(row.row,'I','Pending');
 if(f.selfpay!==null)putCell(row.row,'L',f.selfpay);
 if(fields.anesthesia)putCell(row.row,'M',fields.anesthesia);
 if(fields.orTimeBooked)putCell(row.row,'N',fields.orTimeBooked);
 putCell(row.row,'P',f.pending!==null?f.pending:0);
 putCell(row.row,'R',f.denial&&f.cpt?'COMPLETE - INSURANCE DENIED':f.cpt?'CPT EXTRACTED - REVIEW':'PENDING CODING');
 addFormula(row.row,'Q',`SUM(I${rowNumber(row.row)},L${rowNumber(row.row)})`);
}
function ensureRow(sheet,n){let row=children(sheet.data,'row').find(r=>rowNumber(r)===n);if(row)return row;row=sheet.d.createElementNS(NS,'row');row.setAttribute('r',String(n));const after=children(sheet.data,'row').find(r=>rowNumber(r)>n);sheet.data.insertBefore(row,after||null);return row}
function clearCell(row,col){const c=cellMap(row).get(col);if(c)c.remove()}
function rebuildSurgeonContribution(sheet,annual){
 if(!sheet||!annual)return;
 const cases=annual.rows.filter(r=>r.mrn&&r.date).map(r=>{
  const c=r.cells,surgeon=String(cellValue(c.get('C'),proposal.parts.strings)||'SURGEON NOT PROVIDED').trim()||'SURGEON NOT PROVIDED';
  const actual=num(cellValue(c.get('I'),proposal.parts.strings))||0,selfpay=num(cellValue(c.get('L'),proposal.parts.strings))||0,pending=num(cellValue(c.get('P'),proposal.parts.strings))||0;
  return {date:r.date,surgeon,actual,selfpay,pending,revenue:actual+selfpay};
 });
 const agg=new Map();for(const c of cases){const a=agg.get(c.surgeon)||{cases:0,actual:0,selfpay:0,pending:0,revenue:0};a.cases++;a.actual+=c.actual;a.selfpay+=c.selfpay;a.pending+=c.pending;a.revenue+=c.revenue;agg.set(c.surgeon,a)}
 const total={cases:cases.length,actual:0,selfpay:0,pending:0,revenue:0};for(const a of agg.values())for(const k of ['actual','selfpay','pending','revenue'])total[k]+=a[k];
 const rows=children(sheet.data,'row');const header=rows.find(r=>String(cellValue(cellMap(r).get('A'),proposal.parts.strings)||'').trim()==='Surgeon');if(!header)return;
 const start=rowNumber(header)+1;const boundary=rows.find(r=>rowNumber(r)>=start&&/MONTHLY REVENUE BY SURGEON/i.test(String(cellValue(cellMap(r).get('A'),proposal.parts.strings)||'')));const oldTotal=rows.find(r=>rowNumber(r)>=start&&String(cellValue(cellMap(r).get('A'),proposal.parts.strings)||'').trim().toUpperCase()==='TOTAL');const capacity=Math.max(1,(boundary?rowNumber(boundary):(oldTotal?rowNumber(oldTotal)+1:start+25))-start-1);
 const sorted=[...agg.entries()].sort((a,b)=>b[1].revenue-a[1].revenue||b[1].cases-a[1].cases||a[0].localeCompare(b[0]));
 if(sorted.length>capacity)return; // Avoid structural table insertion; current workbook has enough reserved rows.
 for(let n=start;n<start+capacity+1;n++){const r=ensureRow(sheet,n);for(const col of ['A','B','C','D','E','F','G'])clearCell(r,col)}
 for(let i=0;i<sorted.length;i++){const [surgeon,a]=sorted[i],r=ensureRow(sheet,start+i);putCell(r,'A',surgeon);putCell(r,'B',a.cases);putCell(r,'C',+a.actual.toFixed(2));putCell(r,'D',+a.selfpay.toFixed(2));putCell(r,'E',+a.revenue.toFixed(2));putCell(r,'F',total.revenue?+(a.revenue/total.revenue).toFixed(8):0);putCell(r,'G',+a.pending.toFixed(2))}
 const tr=ensureRow(sheet,start+sorted.length);putCell(tr,'A','TOTAL');putCell(tr,'B',total.cases);putCell(tr,'C',+total.actual.toFixed(2));putCell(tr,'D',+total.selfpay.toFixed(2));putCell(tr,'E',+total.revenue.toFixed(2));putCell(tr,'F',1);putCell(tr,'G',+total.pending.toFixed(2));
 const r4=ensureRow(sheet,4);putCell(r4,'A',`TOTAL CASES\n${total.cases}`);putCell(r4,'D',`TOTAL REVENUE\n$${total.revenue.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`);putCell(r4,'G',`ACTUAL REIMB.\n$${total.actual.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`);putCell(r4,'J',`SELF PAY\n$${total.selfpay.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`);putCell(r4,'M',`KNOWN PENDING $\n$${total.pending.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`);
 const r2=ensureRow(sheet,2);putCell(r2,'A','Revenue received by surgeon, monthly contribution %, case volume, and known pending dollars | January–December 2026');
 const matchHeader=(surgeon,label)=>{const a=String(surgeon||'').toLowerCase(),b=String(label||'').toLowerCase();if(/surgeon not provided/.test(b))return /surgeon not provided/.test(a);return b&&a.includes(b)};
 const revenueTitle=children(sheet.data,'row').find(r=>/MONTHLY REVENUE BY SURGEON/i.test(String(cellValue(cellMap(r).get('A'),proposal.parts.strings)||'')));
 if(revenueTitle){
  const hr=ensureRow(sheet,rowNumber(revenueTitle)+1),headers=[];for(const col of ['B','C','D','E','F','G','H','I','J','K','L','M','N','O'])headers.push({col,label:cellValue(cellMap(hr).get(col),proposal.parts.strings)||''});
  for(let mi=0;mi<12;mi++){const rr=ensureRow(sheet,rowNumber(revenueTitle)+2+mi),label=monthLabels[mi];putCell(rr,'A',label);let mt=0;for(const h of headers){const v=cases.filter(c=>monthLabel(c.date)===label&&matchHeader(c.surgeon,h.label)).reduce((a,c)=>a+c.revenue,0);putCell(rr,h.col,+v.toFixed(2));mt+=v}putCell(rr,'P',+mt.toFixed(2))}
 }
 const pctTitle=children(sheet.data,'row').find(r=>/MONTHLY REVENUE CONTRIBUTION % BY SURGEON/i.test(String(cellValue(cellMap(r).get('A'),proposal.parts.strings)||'')));
 if(pctTitle&&revenueTitle){for(let mi=0;mi<12;mi++){const pr=ensureRow(sheet,rowNumber(pctTitle)+2+mi),rrn=rowNumber(revenueTitle)+2+mi;putCell(pr,'A',monthLabels[mi]);for(const col of ['B','C','D','E','F','G','H','I','J','K','L','M','N','O'])addFormula(pr,col,`IF($P${rrn}=0,"",${col}${rrn}/$P${rrn})`);addFormula(pr,'P',`IF($P${rrn}=0,"",1)`)}}
 // Refresh helper Z:AG with one row per case; charts/pivots can continue to point at this normalized source.
 const helperHeader=ensureRow(sheet,1);['Z','AA','AB','AC','AD','AE','AF','AG'].forEach(c=>clearCell(helperHeader,c));['Month','Month Order','Surgeon','Total Revenue','Actual Reimb.','Self Pay','Pending $','Case Count'].forEach((v,i)=>putCell(helperHeader,['Z','AA','AB','AC','AD','AE','AF','AG'][i],v));
 const existingMax=Math.max(1,...children(sheet.data,'row').map(rowNumber));
 for(let n=2;n<=existingMax;n++){const r=ensureRow(sheet,n);for(const c of ['Z','AA','AB','AC','AD','AE','AF','AG'])clearCell(r,c)}
 for(let i=0;i<cases.length;i++){const c=cases[i],r=ensureRow(sheet,2+i),label=monthLabel(c.date),order=monthLabels.indexOf(label)+1;putCell(r,'Z',label);putCell(r,'AA',order);putCell(r,'AB',c.surgeon);putCell(r,'AC',+c.revenue.toFixed(2));putCell(r,'AD',+c.actual.toFixed(2));putCell(r,'AE',+c.selfpay.toFixed(2));putCell(r,'AF',+c.pending.toFixed(2));putCell(r,'AG',1)}
 const dim=first(sheet.d.documentElement,'dimension');if(dim)dim.setAttribute('ref',`A1:AG${Math.max(existingMax,cases.length+1)}`);
}

// Excel rejects overlapping mergeCell records, even when source workbook contains them.
// Keep the widest nonoverlapping merge where duplicates/overlaps exist; do not merge or unmerge data cells.
function mergeBounds(ref){
 const m=String(ref||'').match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
 if(!m)return null;
 const a=toIndex(m[1]),b=Number(m[2]),c=toIndex(m[3]||m[1]),d=Number(m[4]||m[2]);
 return {c1:Math.min(a,c),r1:Math.min(b,d),c2:Math.max(a,c),r2:Math.max(b,d)};
}
function overlapsMerge(a,b){return a.c1<=b.c2&&b.c1<=a.c2&&a.r1<=b.r2&&b.r1<=a.r2}
function normalizeMergeCells(doc){
 let removed=0,invalid=0;
 for(const parent of [...doc.getElementsByTagNameNS(NS,'mergeCells')]){
  const items=children(parent,'mergeCell').map((node,index)=>{
   const bounds=mergeBounds(node.getAttribute('ref'));
   return {node,bounds,index,area:bounds?(bounds.c2-bounds.c1+1)*(bounds.r2-bounds.r1+1):0};
  });
  const keep=[];
  for(const item of items.sort((a,b)=>b.area-a.area||a.index-b.index)){
   if(!item.bounds){invalid++;item.node.remove();continue}
   if(keep.some(k=>overlapsMerge(k.bounds,item.bounds))){removed++;item.node.remove();continue}
   keep.push(item);
  }
  parent.setAttribute('count',String(keep.length));
  if(!keep.length)parent.remove();
 }
 return {removed,invalid};
}
async function validateExport(z,parts){
 let removed=0,invalid=0,worksheets=0;
 for(const entry of parts.list){
  const file=z.file(entry.part);if(!file)throw Error('Missing worksheet '+entry.name);
  const doc=xml(await file.async('string'));
  const cleaned=normalizeMergeCells(doc);removed+=cleaned.removed;invalid+=cleaned.invalid;
  // Reject malformed merge ranges or remaining overlaps before presenting a file as downloadable.
  const ranges=[...doc.getElementsByTagNameNS(NS,'mergeCell')].map(x=>mergeBounds(x.getAttribute('ref')));
  if(ranges.some(x=>!x))throw Error('Invalid merged-cell range in '+entry.name);
  for(let i=0;i<ranges.length;i++)for(let j=0;j<i;j++)if(overlapsMerge(ranges[i],ranges[j]))throw Error('Overlapping merged cells remain in '+entry.name);
  if(cleaned.removed||cleaned.invalid)z.file(entry.part,serializer.serializeToString(doc));
  worksheets++;
 }
 return {removed,invalid,worksheets};
}
async function create(){
 if(!proposal)throw Error('Select workbook first');
 const {z,parts,cache,audit}=proposal;let actualCellUpdates=0,actualRowsChanged=new Set();
 const approved=[...document.querySelectorAll('.insertApproval:checked')].map(cb=>audit[+cb.dataset.auditIndex]);
 const insertions=[],duplicates=new Set(),auditDate=a=>parseDate(a.scheduleDate);
 // Approved missing schedule cases are inserted even when the Patient Ledger has not been generated.
 for(const a of approved){
  const dos=auditDate(a),month=dos?monthSheetFor(dos,parts):null,ms=month?cache.get(month):null,annual=cache.get('2026');
  const rec=proposal.items.find(x=>norm(x.mrn)===norm(a.mrn)&&parseDate(x.scheduleDate||x.dayISO||proposal.batch.dateLabel)===dos);
  if(!dos||!rec||!ms||!annual||!/^\d+$/.test(norm(a.mrn))){a.action='REVIEW_INSERT_FAILED';a.notes='Case date, MRN, or target sheet unavailable';continue}
  const key=norm(a.mrn)+'|'+dos;
  if(duplicates.has(key)||ms.rows.some(r=>r.mrn===norm(a.mrn)&&r.date===dos)||annual.rows.some(r=>r.mrn===norm(a.mrn)&&r.date===dos)){a.action='REVIEW_DUPLICATE';a.notes='Case already found or duplicate approval; no insertion';continue}
  const mr=monthlySection(ms),ar=annualSection(annual,month);
  const unsafe=[ms,annual].find(sh=>['tableParts','pivotTableParts','extLst','conditionalFormatting','dataValidations','drawing','legacyDrawing'].some(tag=>sh.d.getElementsByTagNameNS(NS,tag).length));
  if(unsafe){a.action='REVIEW_UNSUPPORTED_WORKBOOK_STRUCTURE';a.notes='Worksheet uses complex structures requiring Excel-native row insertion. No insertion performed';continue}
  if(!mr||!ar){a.action='REVIEW_UNRECOGNIZED_SECTION';a.notes='No reliable monthly or annual TOTALS section identified. No cells changed';continue}
  const monthlyRow=shiftSheet(ms,mr.stop,month);insertions.push({sheet:month,at:mr.stop});
  const annualRow=shiftSheet(annual,ar.stop,'2026');insertions.push({sheet:'2026',at:ar.stop});
  writeNewCase({row:monthlyRow},rec,dos);writeNewCase({row:annualRow},rec,dos);
  actualRowsChanged.add(key);a.action='INSERTED_APPROVED';a.location=`${month}!${mr.stop} / 2026!${ar.stop}`;
  a.updates='DOS, MRN, surgeon, scheduled procedure, anesthesia, OR time, verified billing fields, coding status, Q formula';
  a.notes='Approved by user. Schedule case inserted. Invoice-dependent fields remain pending unless the ledger supplied verified classified values.';
  duplicates.add(key);
  const entryM=ms.rows.find(r=>r.row===monthlyRow),entryA=annual.rows.find(r=>r.row===annualRow);
  for(const item of [entryM,entryA])if(item){item.mrn=norm(a.mrn);item.date=dos;item.cells=cellMap(item.row)}
 }
 for(const a of audit.filter(x=>x.action==='AWAITING_APPROVAL')){a.action='REVIEW_NOT_APPROVED';a.notes='Not approved by user; unchanged'}
 // Update every verified field on existing cases. SIS Case Details is authoritative for schedule fields;
 // classified ledger evidence is authoritative for CPT/payment fields.
 for(const a of audit){if(a.action!=='UPDATE_EXISTING')continue;
  const dos=parseDate(a.scheduleDate),rec=proposal.items.find(x=>norm(x.mrn)===norm(a.mrn)&&parseDate(x.scheduleDate||x.dayISO||proposal.batch.dateLabel)===dos);if(!rec)continue;
  const name=monthSheetFor(dos,parts),sh=name?cache.get(name):null,row=sh?.rows.find(r=>r.mrn===norm(a.mrn)&&r.date===dos);if(!row){a.action='REVIEW_MATCH_CHANGED';continue}
  const annual=cache.get('2026')?.rows.find(r=>r.mrn===norm(rec.mrn)&&r.date===dos),decision=evaluate(rec,row,annual);
  for(const c of decision.changes){putCell(row.row,c.col,c.value);actualCellUpdates++;actualRowsChanged.add(norm(a.mrn)+'|'+dos)}
  if(decision.changes.length){const rn=rowNumber(row.row);addFormula(row.row,'Q',`SUM(I${rn},L${rn})`)}
  if(annual){for(const c of decision.changes){if(!first(annual.cells.get(c.col),'f')){putCell(annual.row,c.col,c.value);actualCellUpdates++;actualRowsChanged.add(norm(a.mrn)+'|'+dos)}}if(decision.changes.length){const rn=rowNumber(annual.row);addFormula(annual.row,'Q',`SUM(I${rn},L${rn})`)}}
  a.updates=decision.changes.map(c=>`${c.col}: ${c.old??'blank'} → ${c.value}`).join(' | ');a.location=`${name}!${rowNumber(row.row)}`;a.notes=decision.notes;
 }
 const actualInserts=audit.filter(a=>a.action==='INSERTED_APPROVED').length;
 if(actualCellUpdates===0&&actualInserts===0){
  showChangeStatus('no-change','NO CHANGES MADE — download skipped','No worksheet cells or case rows were modified. The original workbook remains unchanged.');
  $('mergeSummary').textContent=`NO CHANGES: ${audit.length} source cases examined, 0 updated cells, 0 inserted cases.`;return;
 }
 await updateAllReferences(insertions,z,cache,parts);
 const rowColors=await makeRowColorEngine(z,cache,parts.strings);
 // Reapply per-case revenue formulas after row-reference relocation.
 for(const a of audit.filter(x=>x.action==='INSERTED_APPROVED')){
  const dos=parseDate(a.scheduleDate),name=monthSheetFor(dos,parts),monthly=cache.get(name)?.rows.find(r=>r.mrn===norm(a.mrn)&&r.date===dos),annual=cache.get('2026')?.rows.find(r=>r.mrn===norm(a.mrn)&&r.date===dos);
  for(const item of [monthly,annual])if(item){const rn=rowNumber(item.row);addFormula(item.row,'Q',`SUM(I${rn},L${rn})`)}
  if(monthly&&annual)a.location=`${name}!${rowNumber(monthly.row)} / 2026!${rowNumber(annual.row)}`;
 }
 // Rebuild all monthly/annual totals after both inserts and financial updates.
 for(const [name,sh] of cache){if(name==='2026'){for(const mo of months){const sec=annualSection(sh,mo);if(sec)sumTotals(sh,sec)}}else{const sec=monthlySection(sh);if(sec)sumTotals(sh,sec)}}
 // Dashboard is always rebuilt, not only on insertions, because payment/coding status may change.
 const dashEntry=parts.list.find(e=>e.name==='Dashboard');if(dashEntry){const dash={d:xml(await z.file(dashEntry.part).async('string'))};dashboardRebuild(dash,cache);z.file(dashEntry.part,serializer.serializeToString(dash.d))}
 // Re-evaluate every case-row color after all inserts/updates. This also corrects older stale colors.
 if(rowColors)rowColors.applyAll();
 // Rebuild surgeon contribution and normalized helper data from the current annual case rows.
 const surgeonEntry=parts.list.find(e=>e.name==='Surgeon Contribution');
 if(surgeonEntry){const sc={d:xml(await z.file(surgeonEntry.part).async('string'))};sc.data=first(sc.d.documentElement,'sheetData');rebuildSurgeonContribution(sc,cache.get('2026'));z.file(surgeonEntry.part,serializer.serializeToString(sc.d))}
 for(const [name,part] of cache){const entry=parts.list.find(x=>x.name===name);if(entry)z.file(entry.part,serializer.serializeToString(part.d))}
 await addAudit(z,parts,audit);
 const calc=first(parts.w.documentElement,'calcPr')||parts.w.createElementNS(NS,'calcPr');calc.setAttribute('fullCalcOnLoad','1');calc.setAttribute('forceFullCalc','1');calc.setAttribute('calcMode','auto');if(!calc.parentNode)parts.w.documentElement.append(calc);
 z.file('xl/workbook.xml',serializer.serializeToString(parts.w));
 const completeParts=await docParts(z),integrity=await validateExport(z,completeParts);
 const data=await z.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}}),url=URL.createObjectURL(data),link=document.createElement('a');link.href=url;link.download=proposal.fileName.replace(/\.xlsx$/i,'')+'_ASCANALYST_REVIEWED.xlsx';link.click();setTimeout(()=>URL.revokeObjectURL(url),15000);
 showChangeStatus('will-change','CHANGES SAVED — DOWNLOAD STARTED',`${actualRowsChanged.size} surgery records changed; ${actualCellUpdates} existing worksheet cells updated; ${actualInserts} new cases inserted. Dashboard, surgeon contribution, and case-row colors were rebuilt. Verified ${integrity.worksheets} worksheet XML files.`);
 $('mergeSummary').textContent=`Download started: ${actualRowsChanged.size} case records changed • ${actualCellUpdates} existing-cell updates • ${actualInserts} new cases. Dashboard, annual totals, surgeon contribution, and row colors rebuilt.`;
}
$('mergeFile').addEventListener('change',async e=>{try{$('mergeSummary').textContent='Reading workbook and matching cases…';$('mergeChangeStatus').hidden=true;await prepare(e.target.files[0])}catch(err){$('mergeDownload').disabled=true;$('mergeSummary').textContent='Cannot prepare: '+err.message}});

$('mergeSource').addEventListener('change',async()=>{
 $('mergeDownload').disabled=true;proposal=null;$('mergeChangeStatus').hidden=true;
 const f=$('mergeFile').files[0];
 if(f){try{await prepare(f)}catch(e){$('mergeSummary').textContent='Cannot prepare: '+e.message}}
 else $('mergeSummary').textContent='Select your original workbook to review proposed updates.';
});
$('mergeDownload').addEventListener('click',async()=>{try{$('mergeDownload').disabled=true;await create()}catch(e){$('mergeSummary').textContent='Merge error: '+e.message}finally{$('mergeDownload').disabled=false}});
})();
