import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDeliveryMonitor,filterDeliveryMonitor} from '../delivery-monitor-core.mjs';
import {EXCLUDED_WORKFLOWS} from '../submissions-core.mjs';
const doc='M1-102-SAP-ESU-42-DU631-DWG-MP-004001';
const entry={name:doc,id:'first',scopeId:'Island-EW-UTL',discipline:'DRT'};
const review={id:'12',name:'Design review',status:'CLOSED',files:[{name:doc+'.dwg'},{name:doc+'-R01.pdf'}]};
const filter=(entries,reviews,source='forma')=>filterDeliveryMonitor(buildDeliveryMonitor({midp:{entries},arxSnapshot:{reviews,source}}).rows,{inArxReviews:['yes']});
test('the ARX filter uses APS files irrespective of internal or external submission indicators',()=>{
 const external={...entry,submissions:{arxSapac:{date:'2025-11-12'}},internalSubmission:{date:'2025-11-11'}};
 assert.equal(filter([external],[]).length,0);
 assert.equal(filter([external],[review],'upload').length,0);
 assert.equal(filter([external],[review]).length,1);
 const [row]=filter([entry],[review,{...review,id:'13',status:'OPEN'}]);
 assert.deepEqual(row.arxReviews.map(r=>r.id),['12','13']);
 assert.equal(row.arxReviews[0].files.length,2);
});
test('void, excluded and ambiguous workflow documents do not count',()=>{
 assert.equal(filter([entry],[{...review,status:'VOID'},{...review,name:EXCLUDED_WORKFLOWS[0]}]).length,0);
 assert.equal(filter([entry,{...entry,id:'duplicate'}],[review]).length,0);
});
