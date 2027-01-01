/* Shared, conservative field mapping for every case-log CSV. */
const ASCReport = (() => {
  function splitTitle(title) {
    const parts=String(title||'').split(/\s*\|\s*/).map(v=>v.trim()).filter(Boolean);
    // SIS schedule titles: Patient | Procedure | Surgeon. No fabricated values.
    return {patient:parts[0]||'', procedure:parts.length>=3?parts.slice(1,-1).join(' | '):parts[1]||'', surgeon:parts.length>=3?parts[parts.length-1]:''};
  }
  const DEVICE_CODES=new Set(['C1789','C1889','C1762','C1713','L8600']);
  function extractCPT(inv) {
    if(!inv?.transactions?.length)return '';
    const codes=new Set();
    for(const t of inv.transactions){
      const raw=[t.cptCode,t.cpt_code,t.description].filter(Boolean).join(' ');
      const m=raw.match(/\b(?:[0-9]{5}|[0-9]{4}[A-Z]|[A-Z][0-9]{4})\b/g);
      if(m)for(const x of m)if(!DEVICE_CODES.has(String(x).toUpperCase()))codes.add(x);
    }
    return [...codes].join('; ');
  }
  function one(record, dateLabel='') {
    const rec=record||{}, inv=rec.invoice||null, parts=splitTitle(rec.title||rec.caseTitle), details=rec.caseDetails||{};
    const complete=rec.status==='COMPLETE'&&Array.isArray(inv?.transactions)&&inv.transactions.length>0;
    return {
      dos:rec.scheduleDate||rec.dayISO||dateLabel||'',
      patient:inv?.patientName||details.patientName||rec.patientName||parts.patient,
      mrn:rec.mrn||inv?.mrn||'',
      caseId:rec.caseId||rec.sourceCaseId||'',
      procedure:details.procedure||rec.procedure||rec.procedureSummary||parts.procedure,
      surgeon:details.physician||rec.surgeon||rec.surgeonName||parts.surgeon,
      cpt:complete?extractCPT(inv):'',
      status:rec.status||'NEEDS_REVIEW',
      invoiceStatus:rec.invoiceStatus||(complete?'EXTRACTED':rec.status==='INVOICE_PENDING'?'NOT_GENERATED':'UNVERIFIED'),
      invoiceDate:complete?(inv.invoiceDate||''):'',
      transactions:complete?inv.transactions.length:'',
      insuranceDue:complete?(inv.totals?.insuranceDue??''):'',
      patientDue:complete?(inv.totals?.patientDue??''):'',
      balance:complete?(inv.totals?.totalBalance??''):'',
      notes:[rec.reason,rec.caseIdReason,...(inv?.notes||[])].filter(Boolean).join(' | ')
    };
  }
  const headers=['DOS','Patient Name','MRN','SIS Case ID','Procedure','Surgeon','CPT/HCPCS','Status','Invoice Status','Invoice Date','Transactions','Insurance Due','Patient Due','Total Balance','Review Notes'];
  const cols=r=>[r.dos,r.patient,r.mrn,r.caseId,r.procedure,r.surgeon,r.cpt,r.status,r.invoiceStatus,r.invoiceDate,r.transactions,r.insuranceDue,r.patientDue,r.balance,r.notes];
  return {splitTitle,extractCPT,one,headers,cols};
})();
globalThis.ASCReport = ASCReport;
