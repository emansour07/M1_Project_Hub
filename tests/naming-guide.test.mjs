import test from 'node:test';import assert from 'node:assert/strict';
import {ref,filenameFields,fieldValues,comparisonRows} from '../naming-guide-core.mjs';
test('filename guide covers all segments with numeric scoped parcels and source codes',()=>{
 assert.equal(filenameFields.length,11);
 assert.deepEqual(fieldValues(filenameFields.find(f=>f.key==='parcel')).map(v=>v.code),['102','121']);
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
