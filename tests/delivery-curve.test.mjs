import test from 'node:test';
import assert from 'node:assert/strict';
import {deliveryCurve,curveReadout} from '../delivery-curve.mjs';
import {buildDeliveryMonitor,filterDeliveryMonitor} from '../delivery-monitor-core.mjs';

const today='2026-12-17';
const logs=[{stage:'arxSapac',asOf:'2026-12-10'},{stage:'sapacMace',asOf:'2026-12-14'}];
const counts=c=>c.lines.map(l=>l.qty);
const entries=[
 {id:1,name:'M1-121-SAP-SW1-42-AR000-DWG-XX-000001',scopeId:'Mainland-SWR',discipline:'ARCH',plannedDate:'2026-12-02',
  submissions:{arxSapac:{history:[{date:'2026-12-01'},{date:'2026-12-05'},{date:'2027-01-01'}]},sapacMace:{date:'2026-12-12'}}},
 {id:2,name:'M1-121-SAP-SW1-42-AR000-DWG-XX-000001',scopeId:'Mainland-SWR',discipline:'ARCH',plannedDate:'2026-12-20',internalSubmission:{date:'2026-12-05'}},
 {id:3,name:'M1-102-SAP-USA-05-ST200-DWG-XX-000001',scopeId:'Island-A33',discipline:'STR',plannedDate:null,submissions:{sapacMace:{date:'2026-12-03'}}}
];
const {rows}=buildDeliveryMonitor({midp:{entries}},today);
test('cumulative submissions use the latest recorded date per gate, retain independent MACE records and exclude internal reviews',()=>{
 const c=deliveryCurve(rows,today,logs);
 assert.deepEqual(counts(c),[1,1,2]);
 assert.equal(c.undated,1);
 assert.deepEqual(curveReadout(c,'2026-12-01'),[0,0,0]);
 assert.deepEqual(curveReadout(c,'2026-12-03'),[1,0,1]);
 assert.deepEqual(curveReadout(c,'2026-12-05'),[1,1,1]);
 assert.deepEqual(curveReadout(c,'2026-12-12'),[1,null,2]);
 assert.deepEqual(curveReadout(c,today),[1,null,null]);
 assert.deepEqual(counts(deliveryCurve(rows,today,logs,true)),[2,1,2]);
});
test('combined delivery filters select the same deliverables on the curve and in the overview',()=>{
 const selected=filterDeliveryMonitor(rows,{region:['Mainland'],discipline:['ARCH'],stage:['42'],start:'2026-12-02',end:'2026-12-02'});
 assert.equal(selected.length,1);
 assert.deepEqual(counts(deliveryCurve(selected,today,logs,true)),[1,1,1]);
 const future=deliveryCurve([rows[1]],today,logs);
 assert.equal(future.showFull,true);
 assert.deepEqual(counts(future),[1,0,0]);
 const empty=deliveryCurve(filterDeliveryMonitor(rows,{discipline:['GEO']}),today,logs);
 assert.deepEqual(empty.points,[]);
});
test('empty and unavailable dates never produce artificial submissions',()=>{
 const c=deliveryCurve([{plannedDate:'2026-02-30',sapacDate:'2026-12-18',maceDate:'invalid',internalDate:today}],today);
 assert.equal(c.undated,1);
 assert.deepEqual(c.points,[]);
 assert.deepEqual(curveReadout(c,today),[0,null,null]);
});
