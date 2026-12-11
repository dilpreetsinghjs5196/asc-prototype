const fs=require('fs'),assert=require('assert');
const parser=require('./pdf-ledger.js');
(async()=>{
 const p=process.argv[2];if(!p)throw Error('Pass path to an authorized PDF sample');
 const result=await parser.parse(fs.readFileSync(p));
 assert.equal(result.mrn,'2252');
 assert.equal(result.transactions.length,5);
 assert.equal(result.transactions[1].charges,'$18,289.74');
 assert.equal(result.transactions[2].adjustments,'-$16,489.74');
 assert.equal(result.transactions[3].adjustments,'-$1,800.00');
 assert.equal(result.totals.totalBalance,'$0.00');
 assert(result.transactions[1].description.includes('AUGMENTATION WITH IMPLANT'));
 console.log('PASS: MRN, 5 rows, CPT, charge, write-off, allocation, and final balance');
})().catch(e=>{console.error(e);process.exit(1)})
