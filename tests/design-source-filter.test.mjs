import test from 'node:test';
import assert from 'node:assert/strict';
import {designSources,withOriginalDesign,designAssignment,filterDeliverables,deliverableFacetCounts} from '../delivery-core.mjs';
import {filterDeliveryMonitor,packageRow} from '../delivery-monitor-core.mjs';
import {mainRegisterTable,filterMainRegister,buildMainRegister} from '../delivery-gaps-ui.mjs';

test('original designer is based on receipt evidence, separate from current company, and mixed assets count once',()=>{
 const record=(scopeId,code,workbookReceived=true)=>({scopeId,name:'M1-121-'+code+'-XXX',formats:{native:{workbookReceived}}});
 const id='Mainland-EW-ROD',other='Mainland-EW-UTL';
 const received={rows:[record(id,'PAR'),record(id,'SAP'),record(other,'HES'),record(other,'PAR',false),
  {...record(other,'PAR'),assetAssignmentPending:true},record('Island-EW-LAN','HES'),record('Island-EW-LAN','LKL')]};
 const sources=designSources(received,{rows:[{scopeId:id,matches:[{name:'M1-121-HES-XXX'}]}, {...record(other,'PAR'),matches:[]}]});
 assert.equal(designAssignment(other,sources).originalDesigner,'HESCO');
 assert.equal(designAssignment('Mainland-SL2',sources).originalDesigner,'HESCO');
 assert.equal(designAssignment('Island-DT1',sources).originalDesigner,'Parsons');
 assert.equal(designAssignment('Island-EW-LAN',sources).designBasis,'Received design · HESCO / LKL');
 assert.equal(designAssignment('Mainland-Unknown',sources).originalDesigner,'Unconfirmed');
 const {entries}=withOriginalDesign({entries:[id,other,'Island-A33','Project-ATM-GEN','Island-DT1'].map((scopeId,i)=>({scopeId,id:String(i),name:'M1-121-SAP-XXX-42-AR000-DWG-XX-000001',actualOriginator:'ATM',discipline:'ARCH',category:'Drawings'}))},sources);
 const selected={originalDesigner:['HESCO','Mixed'],actualOriginator:['ATM']};
 for(const rows of [entries,entries.map(packageRow)])assert.deepEqual(filterDeliveryMonitor(rows,selected).map(r=>r.id),['0','1','2']);
 assert.deepEqual(filterDeliverables(entries,selected).map(r=>r.id),['0','1','2']);
 assert.deepEqual(Object.fromEntries(deliverableFacetCounts(entries,selected).originalDesigner),{HESCO:2,Parsons:1,Mixed:1,General:1});
 const table=mainRegisterTable(filterMainRegister(buildMainRegister(entries,{}),{originalDesigner:['Mixed']}));
 assert.equal(table.length,2);assert.equal(table[0].length,table[1].length);
 assert.deepEqual(table[1].slice(table[0].indexOf('Original designer'),table[0].indexOf('Package code')+1),['Mixed','Received design · HESCO / Parsons','M1-121-42-ERF-ARCH']);
});
