import test from 'node:test';
import assert from 'node:assert/strict';
import {logFromSheets} from '../submission-sync-core.mjs';
import {validateLog} from '../submissions-core.mjs';
const data={stage:'sapacMace',source:'ACC.xlsx',asOf:'2026-12-24'};
const sheet=(name,label,id,rev,date='2026-12-20')=>({name,rows:[
 ['CRS Number',label,rev],['','','Date','WF.No','Response','Code'],
 [id,'Same schedule',date,'333','','B']
]});
test('MACE variant headings, distinct source references, all revision labels and invalid dates are accounted for',()=>{
 const out=logFromSheets([
  sheet('PMN','Document Number & Description','ref1','First Revision'),
  sheet('ITP','Document Number & Item Description','ref2','First Revision'),
  sheet('PCT','Item Description','ref3','Five Revision'),
  sheet('Design Drawing','Item Description','ref4','SIX Revision'),
  sheet('HSE','Document Number & Item Description','ref5','Sixth Rev','77-12-2026'),
  {name:'Minutes',rows:[['Description','Received Date'],['memo','2026-12-20']]}
 ],data);
 assert.equal(out.table.coverage.length,6);
 assert.deepEqual(out.table.invalid,[{sheet:'HSE',row:3,column:3}]);
 assert.deepEqual(out.table.coverage.map(s=>s.kind),['register','register','register','register','register','other']);
 assert.deepEqual(validateLog(out).rows.map(r=>r.sourceRef),['ref1','ref2','ref3','ref4']);
 assert.equal(out.rows[2].reference,'333');
});
test('all flat and register tabs read together without carrying a reference into the next sheet',()=>{
 const tab=(name,id)=>({name,rows:[['File name','Created on','ID'],[name+'.pdf','2026-12-11',id]]});
 const log=logFromSheets([tab('A','55'),sheet('Design','Item Description','ABC','First Revision'),tab('B','')],data);
 assert.deepEqual(log.rows.map(r=>[r.sourceSheet,r.reference]),[['A','55'],['Design','333'],['B','']]);
 assert.equal(log.table.dateOrder,'mixed');
});
