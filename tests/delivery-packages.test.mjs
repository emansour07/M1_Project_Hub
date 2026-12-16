import test from 'node:test';
import assert from 'node:assert/strict';
import {deliveryPackages,filterDeliveryMonitor,COMPLETED_STATES} from '../delivery-monitor-core.mjs';
import {createPackageWorkbook} from '../delivery-monitor-xlsx.mjs';

function row(scopeId,category,state,extra={}){
 return {scopeId,region:'Island',name:'M1-102-SAP-USA-05-ST201-DWG-XX-000001',discipline:'STR',
  category,state,stage:'05',arxReviews:[{id:1},{id:2}],...extra};
}
const rows=[
 row('Island-A33','Drawings','submitted'),row('Island-A33','Drawings','mace'),
 row('Island-A36','Models','approved',{arxReviews:[]}),row('Island-A33','Reports','returned'),
 row('Island-A33','Specifications','outstanding'),row('Island-A33','Models','progress',{stage:'42',projectStage:'42'}),
 row('Island-A33','Drawings','submitted',{isUnmapped:true})];
test('packages count MIDP entries once regardless of formats, repeated numbers or multiple reviews',()=>{
 const all=deliveryPackages(rows);
 assert.equal(all.packages.length,3);
 assert.deepEqual(all.totals,[2,2,1,1,6]);
 const done=filterDeliveryMonitor(rows,{state:COMPLETED_STATES});
 const combined=deliveryPackages(done,true);
 assert.equal(combined.packages.length,1);
 assert.deepEqual(combined.totals,[2,1,0,0,3]);
 assert.deepEqual(deliveryPackages(filterDeliveryMonitor(done,{inArxReviews:['yes']})).totals,[2,0,0,0,2]);
 assert.deepEqual(deliveryPackages([]).totals,[0,0,0,0,0]);
});
test('combined packages and their drill-down keep area, parcel, stage and discipline separate',()=>{
 const src=[row('Subsea-SS1','Models','submitted',{region:'Subsea',actualParcel:'Unconfirmed'}),
  row('Subsea-SS1','Models','submitted',{region:'Subsea',name:'M1-FYY-SAP-SS1-05-BM012-BNM-ZZ-900001'}),
  row('Island-A33','Models','submitted',{discipline:'EWK'}),...rows.slice(0,-1)];
 const {packages}=deliveryPackages(src,true);
 assert.equal(packages.length,5);
 for(const g of packages)assert.equal(filterDeliveryMonitor(src,g.filters).length,g.cells.at(-1));
});
test('Excel packages use the same totals, filterable columns and frozen header',()=>{
 const book=createPackageWorkbook(deliveryPackages(rows),'2026-12-16','Completed');
 const xml=book.files['xl/worksheets/sheet1.xml'];
 assert.match(xml,/autoFilter ref="A3:I6"/);
 assert.match(xml,/SUBTOTAL\(109,I4:I6\)<\/f><v>6<\/v>/);
 assert.match(xml,/state="frozen"/);
 assert.ok(xml.includes('Structural (STR)'));
});
