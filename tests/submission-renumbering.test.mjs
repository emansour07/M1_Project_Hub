import test from 'node:test';
import assert from 'node:assert/strict';
import {submissionRenumberings} from '../submission-renumbering-data.mjs';
import {matchLog} from '../submissions-core.mjs';
import {enrichMidpEntries} from '../midp-metadata.mjs';
import {buildDeliveryMonitor} from '../delivery-monitor-core.mjs';
const fixture=r=>({entries:[{id:'current',scopeId:r.scopeId,name:r.target,description:r.description}],report:{rows:[{name:r.source+'.pdf',date:'2026-11-21'}],mappings:[{source:r.source,target:r.priorTarget,targetDescription:r.priorDescription}]}});
test('verified renumbered saved matches retain submission evidence on the current deliverable only',()=>{
 for(const r of submissionRenumberings){const {entries,report}=fixture(r),m=matchLog(entries,report);assert.equal(m.matched,1,r.source);assert.equal(m.byId.current.date,'2026-11-21');assert.deepEqual(m.byId.current.matchReasons,['Verified renumbering of saved match']);}
});
test('a different title, stage, asset, duplicate target or changed owner mapping cannot use the migration',()=>{
 const r=submissionRenumberings[0];
 for(const change of [x=>x.entries[0].description='Different document',x=>x.entries[0].name=x.entries[0].name.replace('-05-','-32-'),x=>x.entries[0].scopeId='Another-asset',x=>x.entries.push({...x.entries[0],id:'duplicate'}),x=>x.report.mappings[0].target='M1-121-SAP-OTHER-05-ST200-DWG-XX-000001',x=>x.report.mappings[0].targetDescription='Different saved title']){
  const x=fixture(r);change(x);assert.equal(matchLog(x.entries,x.report).matched,0);
 }
});
test('the SG1 structural model is credited at its submitted stage 05, never at stage 42 or 32',()=>{
 const r=submissionRenumberings.find(x=>x.priorTarget.includes('-42-BM012-')),x=fixture(r);
 x.entries.push({...x.entries[0],id:'stage42',name:x.entries[0].name.replace('-05-','-42-')},{...x.entries[0],id:'stage32',name:x.entries[0].name.replace('-05-','-32-')});
 const m=matchLog(x.entries,x.report);assert.deepEqual(Object.keys(m.byId),['current']);
});
test('General region is reserved for general records; known geography and genuinely unknown assets remain distinct',()=>{
 const raw=[{scopeId:'Project-GEN',name:'M1-YYY-SAP-XXX-42-GB001-RPR-XX-000001'},{scopeId:'Project-ATM-GEN',name:'M1-FXX-SAP-ESC-42-GS902-DWG-XX-700102'},{scopeId:'Project-ATM-GEN',name:'M1-121-SAP-XXX-42-GEXXX-RPR-XX-700001'},{scopeId:'Unmapped',name:'M1-FXX-SAP-ABC-42-GEXXX-RPR-XX-700001'}];
 const entries=enrichMidpEntries(raw,{rows:[]},null),rows=buildDeliveryMonitor({midp:{entries}}).rows;
 assert.deepEqual(rows.map(x=>x.region),['General','General','Mainland','Region not confirmed']);
 assert.deepEqual(entries.map(x=>x.name),raw.map(x=>x.name));
});
