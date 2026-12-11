/* Focused parser for text-based SIS / Microsoft Reporting Services Patient Ledger PDFs.
   No OCR; unsupported PDFs return a failure rather than guessed financial data. */
const SISPdfLedger = (() => {
  const latin = new TextDecoder('latin1');
  const utf = new TextDecoder();
  const money = /^-?\$[\d,]+\.\d{2}$/;
  function decodeLiteral(raw) {
    return raw.replace(/\\([0-7]{1,3}|[nrtbf()\\]|\r?\n)/g, (_, code) => {
      if (/^[0-7]{1,3}$/.test(code)) return String.fromCharCode(parseInt(code,8));
      return ({n:'\n',r:'\r',t:'\t',b:'\b',f:'\f','(':'(',')':')','\\':'\\','\n':'','\r':'','\r\n':''})[code] ?? code;
    });
  }
  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  function parenthesized(input){
    const out=[]; let i=0;
    while(i<input.length){
      if(input[i] !== '('){i++;continue;}
      let depth=1, start=++i, raw='';
      while(i<input.length && depth>0){const c=input[i++];if(c==='\\' && i<input.length){raw+=c+input[i++];continue;}if(c==='(')depth++;if(c===')')depth--;if(depth>0)raw+=c;}
      out.push(decodeLiteral(raw));
    }
    return out;
  }
  function textItems(content){
    const items=[];
    for(const match of content.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)){
      const q=match[1], position=[...q.matchAll(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(?:Td|TD)\b/g)].at(-1);
      if(!position)continue;
      const x=+position[1], y=+position[2];
      const tj=[...q.matchAll(/(\((?:\\.|[^\\)])*\)|\[(?:.|\n)*?\])\s*(Tj|TJ)\b/g)];
      if(!tj.length)continue;
      const val=tj.map(t=>parenthesized(t[1]).join('')).join('').trim();
      if(val) items.push({x,y,text:val});
    }
    return items;
  }
  function nearestColumn(x){return x<96?'date':x<270?'description':x<346?'dxCode':x<423?'charges':x<507?'adjustments':'balances';}
  function sections(items){
    const ordered=items.slice().sort((a,b)=>b.y-a.y||a.x-b.x);
    const rows=[];
    for(const t of ordered){
      let row=rows.find(r=>Math.abs(r.y-t.y)<4.2);
      if(!row){row={y:t.y,items:[]};rows.push(row);}row.items.push(t);
    }
    rows.sort((a,b)=>b.y-a.y);
    return rows.map(r=>({...r,items:r.items.sort((a,b)=>a.x-b.x)}));
  }
  function extract(items){
    const rows=sections(items); const combined=items.map(v=>v.text).join(' ');
    const labelled=label=>{const p=items.findIndex(e=>e.text.toLowerCase()===label.toLowerCase()); if(p<0)return ''; const a=items[p];return items.filter(e=>Math.abs(e.y-a.y)<5&&e.x>a.x).sort((x,y)=>x.x-y.x).map(e=>e.text).join(' ').trim();};
    const mrn=labelled('MRN:')||combined.match(/\bMRN:\s*(\d+)/i)?.[1]||'';
    const patientName=labelled('Patient Name:')||combined.match(/Patient Name:\s*([^\n]+?)(?=MRN:|Invoice Date:|$)/i)?.[1]?.trim()||'';
    const invoiceDate=labelled('Invoice Date:')||combined.match(/Invoice Date:\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1]||'';
    const header=items.find(t=>t.text==='Description'&&t.x<275);
    if(!header||!mrn) throw Error('Not a supported text-based SIS ledger (missing headers or MRN)');
    const tableTop=header.y, tableBottom=Math.max(0, (items.find(t=>/^Insurance Due$/i.test(t.text))?.y||tableTop-230));
    const ledgerRows=rows.filter(r=>r.y<tableTop-5 && r.y>tableBottom+12);
    const records=[];
    for(const line of ledgerRows){
      const first=line.items.find(t=>/^\d{2}\/\d{2}\/\d{4}$/.test(t.text)&&t.x<96);
      if(first) records.push({date:first.text, description:'',dxCode:'',charges:'',adjustments:'',balances:''});
      if(!records.length) continue;
      const rec=records.at(-1);
      for(const t of line.items){if(t===first)continue;const col=nearestColumn(t.x);if(col==='date')continue;rec[col]=[rec[col],t.text].filter(Boolean).join(' ').trim();}
    }
    const transactions=records.filter(r=>r.description&&(/^\d{2}\/\d{2}\/\d{4}$/.test(r.date)));
    const totals={};
    for(const key of ['Insurance Due','Patient Due','Total Balance']){
      const label=items.find(t=>t.text.trim()===key);if(!label)continue;
      const numeric=items.filter(t=>Math.abs(t.y-label.y)<5&&t.x>label.x&&money.test(t.text)).sort((a,b)=>b.x-a.x)[0];
      if(numeric)totals[key==='Insurance Due'?'insuranceDue':key==='Patient Due'?'patientDue':'totalBalance']=numeric.text;
    }
    if(!transactions.length)throw Error('No invoice transaction records were reconstructed');
    if(!('totalBalance' in totals))throw Error('The invoice total balance was not found');
    return {patientName,mrn,invoiceDate,statementsReceived:labelled('Statements Received:'),transactions,totals,notes:['Extracted from embedded PDF text. Verify prepayments and allocations separately; do not double count.'],sourceType:'SIS_PDF_BLOB',extractedAt:new Date().toISOString()};
  }
  async function parse(bytes){
    const raw=latin.decode(bytes);const streams=[];
    for(const m of raw.matchAll(/(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj/g)){
      const obj=m[2];let k=obj.indexOf('stream');if(k<0)continue;const header=obj.slice(0,k);
      const len=header.match(/\/Length\s+(\d+)\s+0\s+R/) || header.match(/\/Length\s+(\d+)\b/);if(!len)continue;
      const start=m.index+m[0].indexOf('stream')+6+(obj.slice(k+6).startsWith('\r\n')?2:obj.slice(k+6).startsWith('\n')?1:0);
      const indirect=header.match(/\/Length\s+(\d+)\s+0\s+R/); const length=indirect ? +(raw.match(new RegExp('(?:^|\\s)'+indirect[1]+'\\s+0\\s+obj\\s*(\\d+)'))?.[1]||0) : +len[1];
      if(!length)continue; let data=bytes.slice(start,start+length);
      if(/\/FlateDecode/.test(header)) {try{data=await inflate(data)}catch{continue}}
      const content=latin.decode(data);
      if(/\bBT\b/.test(content))streams.push(content);
    }
    if(!streams.length)throw Error('No readable PDF text streams (scanned/unsupported PDF)');
    const items=streams.flatMap(textItems);
    return extract(items);
  }
  return {parse};
})();
if(typeof module!=='undefined')module.exports=SISPdfLedger;
