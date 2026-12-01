import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {validateLog,matchLog,attachLogs,attachInternal,documentKey,submissionDay,mapLogRows,suggestColumns,parseLogCSV,parseMappingCSV,mergeMappings} from '../submissions-core.mjs';
import {SubmissionStore,submissionsRoute} from '../submissions.mjs';
import {deliverySummary} from '../midp-summary.mjs';
const name='M1-102-SAP-US1-05-BM003-BNM-XX-900001';
const entries=[{id:'one',name:name+'-R00',scopeId:'Island-A33',discipline:'ARCH',plannedDate:'2026-11-01'},{id:'two',name:'M1-102-SAP-US2-05-BM003-BNM-XX-900001',scopeId:'Island-A36'}];
const input=()=>({stage:'arxSapac',source:'review.xlsx',asOf:'2026-11-25',basis:'latest',baseRevision:0,rows:[{name:name+'-R00.rvt',date:'2026-11-10',reference:'1',status:'Revise and resubmit',workflowStatus:'CLOSED'},{name:name+'-R01.rvt',date:'2026-11-20',reference:'2',status:'Approved',workflowStatus:'CLOSED'},{name:name+'-R01.nwc',date:'2026-11-20',reference:'2',status:'Approved',workflowStatus:'CLOSED'}]});
const sqlFixture=()=>{const db=new DatabaseSync(':memory:');return {db,sql:{exec:(s,...a)=>{const rows=db.prepare(s).all(...a);return {toArray:()=>rows};}}};};
test('Excel dates, named months and explicit numeric date order',()=>{assert.equal(submissionDay('Nov 25, 2026, 2:04 PM'),'2026-11-25');assert.equal(submissionDay('04/05/2026','DMY'),'2026-05-04');assert.throws(()=>submissionDay('04/05/2026'));assert.throws(()=>submissionDay('2026-02-30'));assert.equal(submissionDay(46351),'2026-11-25');});
test('ACC columns and grouped file entries map without inventing dates across reviews',()=>{const matrix=[['ID','Status','Created on','File name','Review status'],['1','CLOSED','2026-11-10',name+'.rvt','Approved'],['','','',name+'.nwc','Approved'],['2','OPEN','',entries[1].name+'.rvt','']];const r=mapLogRows(matrix,0,suggestColumns(matrix[0]),'ISO',true);assert.equal(r[1].date,'2026-11-10');assert.equal(r[2].date,null);assert.equal(r[2].reference,'2');assert.throws(()=>mapLogRows(matrix,0,{name:-1,date:2},'ISO'));});
test('CSV supports quotes and revisions/formats share one identity without fuzzy joins',()=>{assert.deepEqual(parseLogCSV('File name,Submission date\n"a,b",2026-11-01'),[['File name','Submission date'],['a,b','2026-11-01']]);assert.equal(documentKey(name+'-R00.rvt'),documentKey(name+'-R01.nwc'));assert.notEqual(documentKey(name),documentKey(name.replace('SAP','ARX')));});
test('latest dates drive curves; ordinal history collapses model formats, not submissions',()=>{const p=validateLog(input()),m=matchLog(entries,p);assert.equal(m.matched,1);assert.equal(m.byId.one.date,'2026-11-20');assert.equal(m.byId.one.first,'2026-11-10');assert.equal(m.byId.one.history.length,2);const s=deliverySummary(attachLogs({entries},[p]).entries,'2026-11-25');assert.equal(s.arxSapac,1);assert.equal(s.curve.at(-1).date,'2026-11-20');assert.equal(s.sapacMace,0);});
test('voids and duplicate entries excluded, missing dates remain explicitly missing',()=>{const p=input();p.rows.push({...p.rows[0]},{name:'void.pdf',date:'2026-11-01',workflowStatus:'VOID'},{name:entries[1].name,date:null});const v=validateLog(p);assert.equal(v.voidCount,1);assert.equal(v.duplicateCount,1);assert.equal(v.missingDates,1);assert.equal(matchLog(entries,v).byId.two.date,null);});
test('ambiguous MIDP duplicates do not receive dates, and current MIDP renames re-evaluate matches',()=>{const p=validateLog(input());const m=matchLog([...entries,{...entries[0],id:'duplicate'}],p);assert.equal(m.matched,0);assert.equal(m.ambiguous.length,3);assert.equal(attachLogs({entries:[entries[1]]},[p]).submissionLogs[0].unmatched,3);});
test('stages never combine and internal review start stays outside the main curve',()=>{const p=validateLog(input()),q=validateLog({...input(),stage:'sapacMace',rows:[{name,date:'2026-11-24'}]});let snap=attachLogs({entries},[p,q]);snap=attachInternal(snap,[{id:'internal',status:'OPEN',created:Date.parse('2026-11-02T21:30:00Z'),files:[{name:name+'.rvt',version:'1'}]}]);assert.equal(snap.entries[0].internalSubmission.date,'2026-11-03');const s=deliverySummary(snap.entries,'2026-11-25');assert.equal(s.arxSapac,1);assert.equal(s.sapacMace,1);assert.equal(s.total,2);assert(!s.curve.some(d=>d.date==='2026-11-03'));});
test('replacement updates shared log without append inflation and rejects stale/older writes',()=>{const {db,sql}=sqlFixture();try{const store=new SubmissionStore(sql),p=input();assert.equal(store.save(p,entries).revision,1);assert.throws(()=>store.save(p,entries),/changed/);p.baseRevision=1;assert.throws(()=>store.save({...p,asOf:'2026-11-24'},entries),/older/);p.rows=p.rows.slice(1);store.save(p,entries);assert.equal(store.list().length,1);assert.equal(store.list()[0].rows.length,2);assert.equal(matchLog(entries,store.list()[0]).byId.one.history.length,1);}finally{db.close();}});
test('validation rejects future, empty, invalid-stage and oversized inputs',()=>{assert.throws(()=>validateLog({...input(),stage:'bad'}));assert.throws(()=>validateLog({...input(),rows:[]}));assert.throws(()=>validateLog({...input(),rows:[{name,date:'2030-01-01'}]}));assert.throws(()=>validateLog({...input(),rows:[{name:'a'.repeat(501),date:'2026-11-01'}]}));});
test('unauthorized and cross-origin users cannot publish or read private logs',async()=>{const app={env:{},templates:{}};assert.equal((await submissionsRoute(app,new Request('https://api.test/api/submissions/workspace'),false)).status,403);assert.equal((await submissionsRoute(app,new Request('https://api.test/api/submissions/import',{method:'POST',headers:{Origin:'https://evil.test'},body:'{}'}),true)).status,403);assert.equal((await submissionsRoute(app,new Request('https://api.test/admin/submissions'),false)).status,303);});

const aliasScope=[{id:'Island-A33',code:'A33',proposed:'US1',parcel:'102',aliases:['A33','US1']},{id:'Island-A36',code:'A36',proposed:'US2',parcel:'102',aliases:['A36','US2']}];
test('title numbers, old asset/parcel/originator codes and PDF/DWG count once',()=>{
 const old=name.replace('-102-SAP-US1-','-FXX-ARX-A33-');
 const report={rows:[{name:'Package cover.pdf',title:'Drawing: '+old+'-R02 — issued title',date:'2026-11-10',reference:'1'},{name:old+'-R02 title.dwg',date:'2026-11-10',reference:'1'}]};
 const m=matchLog(entries,report,aliasScope);assert.equal(m.matched,1);assert.equal(m.byId.one.entries,2);assert.equal(m.byId.one.history.length,1);
 assert.equal(documentKey('Report '+name+'-R00_Description.pdf'),name);
 assert.equal(matchLog(entries,{rows:[{name:name.replace('-102-','-121-'),date:'2026-11-10'}]},aliasScope).matched,0);
});
test('conflicting title, changed stage/serial and reused old asset codes never silently receive credit',()=>{
 assert.equal(matchLog(entries,{rows:[{name,title:entries[1].name}]},aliasScope).ambiguous.length,1);
 for(const n of [name.replace('-05-','-42-'),name.replace('900001','900002')])assert.equal(matchLog(entries,{rows:[{name:n}]},aliasScope).matched,0);
 const scope=aliasScope.map(a=>({...a,aliases:[...a.aliases,'OLD']}));assert.equal(matchLog(entries,{rows:[{name:name.replace('US1','OLD')}]},scope).matched,0);
 assert.equal(matchLog([...entries,{...entries[0],id:'copy'}],{rows:[{name:name.replace('-102-','-FXX-')}]},aliasScope).ambiguous.length,1);
});
test('owner mapping survives formats and code updates but stale target and duplicates stay unresolved',()=>{
 const source=name.replace('900001','955011');const p=validateLog({...input(),mappings:[{source,target:name}],rows:[{name:source+'-R00.pdf',date:'2026-11-10'},{name:source+'-R01.dwg',date:'2026-11-20'}]});
 const m=matchLog(entries,p,aliasScope);assert.equal(m.matched,1);assert.equal(m.byId.one.date,'2026-11-20');assert.deepEqual(m.byId.one.matchReasons,['Owner-saved match']);
 assert.equal(matchLog([{...entries[0],name:name.replace('-102-SAP-US1-','-FXX-ARX-A33-')}],p,aliasScope).matched,1);
 assert.equal(matchLog([{...entries[0],name:name.replace('900001','900003')}],p,aliasScope).unmatched.length,2);
 assert.equal(matchLog([...entries,{...entries[0],id:'copy'}],p,aliasScope).ambiguous.length,2);
 assert.throws(()=>validateLog({...input(),mappings:[{source,target:name},{source,target:name}]}));
 const {db,sql}=sqlFixture();try{const store=new SubmissionStore(sql);store.save({...p,baseRevision:0},entries,aliasScope);assert.deepEqual(store.list()[0].mappings,p.mappings);}finally{db.close();}
});
test('optional title column supports a drawing number without a file-name column',()=>{
 const data=[['Document title','Submission date'],['Issued '+name+'-R00 title','2026-11-10']];const r=mapLogRows(data,0,suggestColumns(data[0]),'ISO');assert.equal(matchLog(entries,{rows:r}).matched,1);
});


test('checked CSV mappings merge atomically and guard against changed MIDP titles',()=>{
 const source=name.replace('900001','700001'),target=name;
 const imported=parseMappingCSV('source,target,targetDescription\n'+source+','+target+',Foundation plan');
 const rules=mergeMappings([],imported);assert.equal(rules[0].targetDescription,'Foundation plan');
 assert.throws(()=>mergeMappings(rules,[{source,target:name.replace('900001','900002')}]),/Conflicting/);
 assert.equal(rules[0].target,target);
 const p=validateLog({...input(),mappings:rules,rows:[{name:source+'.pdf',date:'2026-11-10'}]});
 assert.equal(matchLog([{...entries[0],description:'FOUNDATION PLAN'}],p).matched,1);
 assert.equal(matchLog([{...entries[0],description:'Roof plan'}],p).matched,0);
 assert.match(matchLog([{...entries[0],description:'Roof plan'}],p).unmatched[0].reason,/title changed/);
 assert.throws(()=>parseMappingCSV('old,new\na,b'),/source and target/);
 const aliasSource=source.replace('-102-SAP-US1-','-FXX-ARX-A33-');
 assert.equal(matchLog([{...entries[0],description:'Roof plan'}],{...p,rows:[{...p.rows[0],name:aliasSource}]},aliasScope).matched,0);
});

test('dashboard exposes ARX-SAPAC gap details without adding deliverables or leaking mappings or MACE extras',()=>{
 const p=validateLog({...input(),rows:[...input().rows,{name:'UNMAPPED-001',title:'Missing drawing',date:'2026-11-22',sourceRow:7}]});
 const mace=validateLog({...input(),stage:'sapacMace',rows:[{name:'MACE-EXTRA',date:'2026-11-23'}]});
 const data=attachLogs({entries},[p,mace]);
 assert.equal(data.entries.length,entries.length);
 assert.equal(data.submissionGaps.rows.length,1);
 assert.equal(data.submissionGaps.rows[0].name,'UNMAPPED-001');
 assert.equal(data.submissionGaps.rows[0].reason,'No matching document number in the current MIDP');
 assert.equal(data.submissionGaps.rows[0].sourceRow,7);
 assert.equal(data.submissionGaps.source,'review.xlsx');
 assert.equal(data.submissionGaps.asOf,'2026-11-25');
 assert.equal(data.submissionGaps.mappings,undefined);
 assert.equal(attachLogs({entries},[mace]).submissionGaps,null);
 const corrected=attachLogs({entries:[...entries,{id:'fixed',name:'UNMAPPED-001'}]},[p]);
 assert.equal(corrected.submissionGaps.rows.length,0);
 assert.equal(corrected.entries.find(r=>r.id==='fixed').submissions.arxSapac.date,'2026-11-22');
});

test('confirmed external-works code updates retain full historical identities and reject ambiguity',()=>{
 const rows=[{id:'u',scopeId:'Mainland-EW-UTL',name:'M1-121-SAP-ESU-05-WU630-DWG-XX-000001'},{id:'r',scopeId:'Mainland-EW-ROD',name:'M1-121-SAP-ERF-05-RD605-DWG-XX-000001'}];
 const log={rows:[{name:'M1-FXX-ARX-XXX-05-WU630-PDF-XX-000001-R00.pdf',date:'2026-11-01'}]};
 assert.equal(matchLog(rows,log).matched,1);assert.ok(matchLog(rows,log).byId.u);
 for(const name of ['M1-102-SAP-XXX-05-WU630-DWG-XX-000001','M1-121-SAP-XXX-42-WU630-DWG-XX-000001','M1-121-SAP-XXX-05-WU630-DWG-XX-700001'])assert.equal(matchLog(rows,{rows:[{name}]}).matched,0);
 const collision={id:'other',scopeId:'Mainland-EW-UTL',name:'M1-121-SAP-ESU-05-WU630-DWG-XX-000001'};
 assert.equal(matchLog([...rows,collision],log).ambiguous.length,1);
});

test('Island external works retain submissions after confirmed placeholder asset codes change',()=>{
 const specs=[['ROD','ERF','XXX','RD608'],['GRD','ESC','YYY','CV601'],['LAN','ESH','XXX','LS001'],['UTL','ESU','XXX','WU630']];
 const rows=specs.map(([id,code,,discipline])=>({id,scopeId:'Island-EW-'+id,name:`M1-102-SAP-${code}-05-${discipline}-DWG-XX-000001`}));
 const report={rows:specs.map(([,code,old,discipline])=>({name:`M1-102-SAP-${old}-05-${discipline}-DWG-XX-000001-R00.pdf`,date:'2026-11-26'}))};
 assert.equal(matchLog(rows,report).matched,4);
 assert.equal(matchLog(rows,{rows:report.rows.map(r=>({...r,name:r.name.replace('-102-SAP-','-FXX-ARX-').replace('-DWG-','-PDF-')}))}).matched,4);
 for(const name of ['M1-121-SAP-XXX-05-RD608-DWG-XX-000001','M1-102-SAP-XXX-42-RD608-DWG-XX-000001','M1-102-SAP-XXX-05-RD608-DWG-XX-000002'])assert.equal(matchLog(rows,{rows:[{name}]}).matched,0);
 const collision={...rows[0],id:'second'};
 assert.equal(matchLog([...rows,collision],{rows:[report.rows[0]]}).ambiguous.length,1);
});
test('combined binders are omitted from unmatched entries without hiding numbered drawings or schedules',()=>{
 const names=['00-MAINLAND STORMWATER PDF BINDER.pdf','PW-BIND.pdf','MAINLAND_ROADS_BINDER.pdf','BAR BENDING SCHEDULE IWT.xlsx','CRS IWT.xlsx','M1-121-SAP-ESU-05-WU630-DWG-XX-999999_Binder.pdf'];
 const m=matchLog([],{rows:names.map(name=>({name}))});assert.deepEqual(m.unmatched.map(r=>r.name),[names[3],names[5]]);
});
test('supporting checklists and CRS stay outside submission quantities while bar-bending schedules remain',()=>{
 const excluded=['M1-MAC-ALL-CHK-BIM-0015-R00_M1_MAINLAND.xlsx','M1-MAC-ALL-CHK-BIM-0015-R01_M1_ISLAND.xlsx','CRS A55 - 2DAYS STORAGE IRRIGATION WATER TANK.xlsx','CRS_VS1- Sewage Vacuum_18.11.2026_ARX_STR_Answer.xlsx'];
 const kept=['Bar Bending Schedule IWT.xlsx','Bar Bending Schedule-SVS.xlsx','Unknown attachment.xlsx','M1-102-SAP-IWT-05-ST200-DWG-XX-000001_CRS.pdf'];
 const rows=[...excluded,...kept].map(name=>({name,date:'2026-11-30'}));
 assert.deepEqual(matchLog([],{rows}).unmatched.map(r=>r.name),kept);
 const entries=rows.map((r,i)=>({id:String(i),name:r.name}));
 assert.equal(matchLog(entries,{rows}).matched,kept.length);
 assert.equal(rows.length,8);
});

test('excluded Araner workflows persist through grouped rows and never exclude another DC1 workflow',()=>{
 const electrical='DC1 (DCP) - Design Drawings (RIBA 3) Electrical workflow - Araner', mechanical=electrical.replace('Electrical','Mechanical');
 const headers=['ID','Workflow','Created on','File name'];
 const matrix=[headers,['A',electrical,'2026-11-30',name+'.pdf'],['','','',name+'.dwg'],['B',mechanical,'2026-11-30','unknown.pdf'],['C','','2026-11-30','other.pdf'],['D',electrical.replace('RIBA 3','RIBA 4'),'2026-11-30',name+'.pdf']];
 const rows=mapLogRows(matrix,0,suggestColumns(headers),'ISO',true);assert.equal(rows[1].workflowName,electrical);assert.equal(rows[3].workflowName,'');
 const report=validateLog({...input(),asOf:'2026-11-30',rows});assert.equal(report.rows[0].workflowName,electrical);
 const m=matchLog(entries,report);assert.equal(m.matched,1);assert.equal(m.byId[entries[0].id].entries,1);assert.deepEqual(m.unmatched.map(r=>r.name),['other.pdf']);
 assert.equal(matchLog(entries,{rows:[{name,workflowName:'  dc1   (DCP) \u2013 Design Drawings (RIBA 3) Electrical workflow \u2013 Araner  '}]}).matched,0);
 assert.equal(matchLog(entries,{rows:[{name,workflowName:electrical.replace('Araner','ARX')}]}).matched,1);
});
test('federation attachments stay supplementary across formats while discipline models and BBS remain',()=>{
 const federation='M1-FXX-SAP-MVS-05-BM100-BFM-XX-900018';const rows=['.nwd','.nwc','.ifc'].map(x=>({name:federation+x}));rows.push({name:'Bar Bending Schedule IWT.xlsx'},{name});
 const m=matchLog(entries,{rows});assert.equal(m.matched,1);assert.deepEqual(m.unmatched.map(r=>r.name),['Bar Bending Schedule IWT.xlsx']);
});
