import test from 'node:test';
import assert from 'node:assert/strict';
import {submissionRenumberings} from '../submission-renumbering-data.mjs';
import {matchLog} from '../submissions-core.mjs';
import {enrichMidpEntries} from '../midp-metadata.mjs';
import {buildDeliveryMonitor} from '../delivery-monitor-core.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const fixture=r=>({entries:[{id:'current',scopeId:r.scopeId,name:r.target,description:r.description}],report:{rows:[{name:r.source+'.pdf',date:'2026-11-21'}],mappings:[{source:r.source,target:r.priorTarget,targetDescription:r.priorDescription}]}});
test('standalone import pages include the renumbering data used by their matching code',()=>{
 for(const file of ['cloudflare/submissions.html','company/hub/templates/hub/submissions.html']){
  const html=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),start=html.indexOf('const NEW_ASSET_CODES'),end=html.indexOf('const titleKey',start),stop=html.indexOf('\n',html.indexOf('export function',end));
  assert(html.includes('const submissionRenumberings ='),file);
  const core=html.slice(start,html.indexOf('function parseMappingCSV',end));
  const x=fixture(submissionRenumberings[0]);const matched=vm.runInNewContext(core+'\nmatchLog(entries,report).matched',{entries:x.entries,report:x.report});assert.equal(matched,1,file);
 }
});
test('verified renumbered saved matches retain submission evidence on the current deliverable only',()=>{
 for(const r of submissionRenumberings){const {entries,report}=fixture(r),m=matchLog(entries,report);assert.equal(m.matched,1,r.source);assert.equal(m.byId.current.date,'2026-11-21');assert.deepEqual(m.byId.current.matchReasons,[r.allowWithoutSavedMatch?'Verified submitted drawing title':'Verified renumbering of saved match']);}
});
test('verified potable-water aliases never credit reused document numbers',()=>{
 for(const r of submissionRenumberings.filter(x=>x.allowWithoutSavedMatch)){
  const x=fixture(r);x.report.mappings=[];x.entries.push({id:'wastewater',scopeId:r.scopeId,name:r.priorTarget,description:r.priorDescription});
  assert.deepEqual(Object.keys(matchLog(x.entries,x.report).byId),['current']);
  x.entries[0].description='Wrong title';assert.equal(matchLog(x.entries.slice(0,1),x.report).matched,0);
 }
});
test('a different title, stage, asset, duplicate target or changed owner mapping cannot use the migration',()=>{
 const r=submissionRenumberings[0];
 for(const change of [x=>x.entries[0].description='Different document',x=>x.entries[0].name=x.entries[0].name.replace('-05-','-32-'),x=>x.entries[0].scopeId='Another-asset',x=>x.entries.push({...x.entries[0],id:'duplicate'}),x=>x.report.mappings[0].target='M1-121-SAP-OTHER-05-ST200-DWG-XX-000001',x=>x.report.mappings[0].targetDescription='Different saved title']){
  const x=fixture(r);change(x);assert.equal(matchLog(x.entries,x.report).matched,0);
 }
});
test('16 December renumbering preserves 17 stage 05 submissions across 31 submitted numbers',()=>{
 const rules=submissionRenumberings.filter(r=>r.basis.startsWith('16 Dec 2026'));
 const entries=[...new Map(rules.map(r=>[r.target,{...fixture(r).entries[0],id:r.target}])).values()];
 const rows=rules.flatMap(r=>['pdf','dwg'].map(ext=>({name:r.source+'.'+ext,date:'2026-11-30'})));
 const mappings=rules.filter(r=>!r.allowWithoutSavedMatch).map(r=>fixture(r).report.mappings[0]);
 const result=matchLog(entries,{rows,mappings});
 assert.equal(rules.length,31);
 assert.equal(result.matched,17);
 assert.equal(result.matchedRows.length,rows.length);
 assert.equal(entries.filter(e=>e.name.includes('-ESU-05-WU630-')).length,16);
 assert.ok(result.byId['M1-102-SAP-MVS-05-BM012-BNM-ZZ-900001']);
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
