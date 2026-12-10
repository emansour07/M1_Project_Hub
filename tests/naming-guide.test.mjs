import test from 'node:test';import assert from 'node:assert/strict';
import {ref,filenameFields,fieldValues,comparisonRows} from '../naming-guide-core.mjs';
test('filename guide covers all segments with numeric scoped parcels and source codes',()=>{
 assert.equal(filenameFields.length,11);
 assert.deepEqual(fieldValues(filenameFields.find(f=>f.key==='parcel')).map(v=>v.code),['102','121','FXX','FYY']);
 const stages=fieldValues(filenameFields.find(f=>f.key==='stage'));
 for(const code of ['22','32','42','05'])assert(stages.some(v=>v.code===code));
 assert(fieldValues(filenameFields.find(f=>f.key==='asset')).every(v=>/^[A-Z0-9]+$/.test(v.code)));
 assert.equal(ref.groups[3].values.length,519);
 assert.equal(ref.groups[7].values.length,398);
});
test('owner-reviewed comparison retains missing codes, scope and confirmed unchanged matches',()=>{
 const rows=comparisonRows([{scopeId:'Subsea-SS1'},{scopeId:'Subsea-SS2'},{scopeId:'Island-A33'}]);
 assert.equal(rows.length,38);assert(!rows.some(r=>r.id==='Island-A51'||/PSS|DX[12]|Island-I01/.test(r.id)));
 assert.deepEqual(['Changed','Added in R01','Unchanged','Missing in both'].map(s=>rows.filter(r=>r.change===s).length),[8,12,13,5]);
 assert.equal(rows.find(r=>r.id==='Subsea-SS1SS2').quantity,2);
 assert.equal(rows.find(r=>r.id==='Mainland-SL1').change,'Unchanged');
 assert.equal(rows.find(r=>r.id==='Mainland-SL2').change,'Unchanged');
 assert.equal(rows.find(r=>r.id==='Mainland-WP1').r01,'-');
 assert.equal(rows.find(r=>r.id==='Mainland-VS1').r00,'VM2');
});
test('current codes include later confirmations without rewriting revision history',()=>{
 const rows=comparisonRows(),values=fieldValues(filenameFields.find(f=>f.key==='asset'));
 for(const [id,code] of Object.entries({'Island-EW-GRD':'ESC','Island-EW-ROD':'ERF','Island-EW-LAN':'ESH','Island-EW-UTL':'ESU','Mainland-WP1':'WP1'})){
  const row=rows.find(r=>r.id===id);
  assert.equal(row.r00,'-');assert.equal(row.r01,'-');assert.equal(row.current,code);
  assert(values.some(v=>v.code===code&&v.description.endsWith(row.name)));
 }
 assert.equal(rows.find(r=>r.id==='Subsea-SS1SS2').current,'SS1 / SS2');
});

test('R00 reads the linked reference Proposed Code column, not existing identifiers',()=>{
 assert.equal(ref.r00Source.name,'M1-MAC-ALL-GID-BIM-0014-R00.xlsx');
 assert.equal(ref.r00Source.column,'G');
 assert.equal(ref.r00Source.columnLabel,'Proposed Code');
 assert(ref.r00Source.url.includes('eyI6P0saTXiN3JqFuDZidg'));
 const rows=comparisonRows();
 for(const [id,code,row] of [['Island-A33','US1',356],['Mainland-WT2','WT2',373],['Island-DC1','DCP',387],['Mainland-SL1','SLS',466],['Mainland-SL2','SM5',445],['Mainland-VS1','VM2',465]]){
  const asset=rows.find(r=>r.id===id);assert.equal(asset.r00,code);assert.equal(asset.r00SourceRow,row);
 }
 assert.equal(rows.filter(r=>r.r00SourceRow).length,21);
 assert.equal(rows.find(r=>r.id==='Mainland-WT2').change,'Unchanged');
 assert.equal(rows.find(r=>r.id==='Island-A33').r01,'USA');
 assert.equal(rows.find(r=>r.id==='Mainland-WP1').current,'WP1');
});
