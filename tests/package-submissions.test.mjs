import test from 'node:test';
import assert from 'node:assert/strict';
import {readPackageTracker,reconcileReviews,savePackageTracker,getPackageTracker} from '../package-submissions.mjs';
import {packageEvidence,packageColumns,evidenceFilter,reviewTable} from '../package-evidence.mjs';
import {deliveryPackages,buildDeliveryMonitor,deliveryCounts} from '../delivery-monitor-core.mjs';
import {EXCLUDED_WORKFLOWS} from '../submissions-core.mjs';
import {createPackageWorkbook} from '../delivery-monitor-xlsx.mjs';

const head=['Area','Stage','Asset','Discipline','No. of Dwgs','No. of Models','No. of Report','ACC Ref#','Status','Sub Date','Receiving Date'];
const line=(ref='',status='Under Review',day='2026-11-26')=>['Island','RIBA 4','CRA','Structural',13,5,'N/A',ref,status,day,''];
const read=(...rows)=>readPackageTracker([{name:'M1-ACC (Reviews)',rows:[head,...rows]}],'2026-12-24');
const detailed={rows:[{reference:'6',date:'2026-11-21',workflowName:'Structural'},{reference:'6',date:'2026-11-21',workflowName:'Structural'},{reference:'7',date:'2026-11-24',workflowName:'Earthworks'}]};
const entry={name:'M1-102-SAP-CRA-42-ST201-DWG-XX-000011',id:'d',scopeId:'Island-A48',discipline:'STR'};
test('tracker checks both tabs, accepts no reference, and excludes undated and void entries',()=>{
 const t=readPackageTracker([{name:'M1-ACC (Reviews)',rows:[head,line(),line(),line('Review # 65','Voided'),line('Review # 2')]},{name:'ATM',rows:[[],head,line('Review # 44'),line('','Draft','')]}],'2026-12-24');
 assert.equal(t.duplicate,1);
 const out=reconcileReviews(t,{rows:[{reference:'2',workflowName:EXCLUDED_WORKFLOWS[0]}]});
 assert.deepEqual(out.rows.map(r=>r.reason),['','Voided','Excluded workflow','','No submission date']);
 assert.deepEqual(out.rows.filter(r=>!r.reason).map(r=>r.reference),['','44']);
 assert.throws(()=>read(line('bad','Under Review','77-12-2026')),/submission date/);
});
test('ACC date takes precedence by review ID, without changing earlier source records',()=>{
 const t=read(line('Review # 006'));
 const results=reconcileReviews(t,detailed);
 assert.equal(results.rows.length,2);
 assert.equal(results.rows[0].source,'Both');
 assert.equal(results.rows[0].date,'2026-11-21');
 assert.equal(results.rows[0].trackerDate,'2026-11-26');
 assert.equal(results.rows[1].source,'ACC');
 assert.equal(results.rows[1].reference,'7');
 assert.equal(t.rows[0].date,'2026-11-26');
});
test('tracker-only packages are searchable with and without reference and never change document status',()=>{
 const {rows}=buildDeliveryMonitor({midp:{entries:[entry]}});
 const original=structuredClone(rows);
 const t=reconcileReviews(read(line('TBC'),line('Review # 5'),line('Review # 8','Voided')),null);
 const {byCode,events}=packageEvidence(t,rows),items=byCode.get('M1-102-42-CRA-STR');
 assert.equal(items.length,2);
 for(const mode of ['submitted','withRef','withoutRef','trackerOnly'])assert.ok(evidenceFilter(items,mode));
 assert.equal(reviewTable(events)[1][1],'No reference');
 const data=packageColumns(deliveryPackages(rows),byCode,rows);
 assert.deepEqual(data.packages[0].cells.slice(11),['Submitted','No reference, #5','2026-11-26','Tracker']);
 assert.deepEqual(rows,original);assert.equal(deliveryCounts(rows).outstanding,1);
 const xml=createPackageWorkbook(data,'2026-12-24','Package tracker').files['xl/worksheets/sheet1.xml'];
 assert.ok(xml.includes('autoFilter ref="A3:O4"'));
 assert.ok(xml.includes('No reference, #5'));
});
test('one review can have several confirmed file packages, unknown stage stays unassigned',()=>{
 const a={...entry,submissions:{arxSapac:{date:'2026-11-21',history:[{date:'2026-11-21',reference:'6'}]}}};
 const {rows}=buildDeliveryMonitor({midp:{entries:[a,{...a,id:'b',discipline:'EWK',name:a.name.replace('ST201','CV606')}]}});
 const unknown=line('');unknown[1]='N/A';
 const {events}=packageEvidence(reconcileReviews(read(line('#6'),unknown),detailed),rows);
 assert.equal(events[0].keys.length,2);assert.equal(events[1].keys.length,0);
 assert.equal(events[0].note,'ACC date used');
});
test('package tracker replacement preserves other logs and refuses a stale preview',async()=>{
 const files=new Map(),env={BUCKET:{get:async k=>files.has(k)?{json:async()=>JSON.parse(files.get(k))}:null,put:async(k,v)=>files.set(k,v)}};
 await savePackageTracker(env,read(line('#2')),0);
 await assert.rejects(()=>savePackageTracker(env,read(line('#3')),0),/changed/);
 assert.equal((await getPackageTracker(env)).rows[0].reference,'2');assert.equal(files.size,1);
});
