import test from 'node:test';
import assert from 'node:assert/strict';
import PptxGenJS from 'pptxgenjs';
import {unzipSync,strFromU8} from 'fflate';
import {deliveryState,buildDeliveryMonitor,deliveryCounts,filterDeliveryMonitor,deliveryGroups,progressExportPlan,deliveryPath,deliverySplit,deliveryValue,incomingStage,contractualStage,deliveryRates,deliveryAssetCodes} from '../delivery-monitor-core.mjs';
import {createDeliveryPpt} from '../delivery-monitor-ppt.mjs';
import {createDeliveryWorkbook,EXPORT_SECTIONS,EXPORT_SPLITS} from '../delivery-monitor-xlsx.mjs';
import {withDisciplineRules,disciplineName,tidpDisciplineName} from '../delivery-core.mjs';
import {chilledWaterElsewhere,disciplineCodeCheck,DISCIPLINE_CODES,SHARED_CODES,deliveryHighlights,deliveryProgressPage,INFRA_DISCIPLINES,vendorGroup,progressDiscipline,VENDOR_DISCIPLINES,VENDOR_ASSETS} from '../delivery-monitor-core.mjs';
import {read as readBook,utils as bookUtils} from 'xlsx';
import {zipSync,strToU8} from 'fflate';
const name='M1-102-SAP-US1-05-BM010-BNM-XX-900001-R00',entry=(id='one')=>({id,name,scopeId:'Island-A33',scopeAsset:'US1',scopeName:'Accommodation',discipline:'ARCH',category:'Models',plannedDate:'2026-12-01'}),asOf='2026-11-28';
const log=(date,status)=>({date,status,history:[{date,statuses:status?[status]:[],reference:'R1'}]});
const scope={rows:[{id:'Island-A33',code:'A33',proposed:'US1',zone:'Island',parcel:'102',aliases:['A33','US1','USA']}]};

test('delivery labels show the latest R01 code then the contractual code without changing grouping or document numbers',()=>{
 assert.equal(deliveryAssetCodes('Island-A33',scope.rows[0]),'USA / A33');
 assert.equal(deliveryAssetCodes('Island-SG1'),'MVS / SG1');
 assert.equal(deliveryAssetCodes('Mainland-VS1'),'SVS / VS1');
 assert.equal(deliveryAssetCodes('Island-DC1'),'DC1 / DC1');
 assert.equal(deliveryAssetCodes('Mainland-EW-UTL'),'ESU / –');
 assert.equal(deliveryAssetCodes('Island-EW-UTL'),'ESU / –');
 assert.equal(deliveryAssetCodes('Mainland-WP1'),'WP1 / WP1');
 const r=buildDeliveryMonitor({midp:{source:{},entries:[entry()]},scope},asOf).rows[0];
 assert.equal(r.assetLabel,'USA / A33 · Accommodation');assert.equal(r.name,name);assert.equal(deliveryValue(r,'asset'),'Island-A33');
 assert.equal(filterDeliveryMonitor([r],{asset:['Island-A33']}).length,1);
});
test('all four approved outcomes use latest round and later resubmission clears orange',()=>{
 for(const status of ['approved','approved w/ comments','Approved with comments',''])assert.equal(deliveryState({...entry(),submissions:{arxSapac:log('2026-11-10',status)}},[],[],asOf).state,'submitted');
 for(const status of ['revise and resubmit','rejected','Revise & Resubmit'])assert.equal(deliveryState({...entry(),submissions:{arxSapac:log('2026-11-10',status)}},[],[],asOf).state,'returned');
 const s=log('2026-11-10','Rejected');s.history.push({date:'2026-11-20',statuses:[],reference:'R2'});s.date='2026-11-20';s.status='';assert.equal(deliveryState({...entry(),submissions:{arxSapac:s}},[],[],asOf).state,'submitted');
});
test('MACE returns apply to current round, not a superseded round; onward log alone is not SAPAC credit',()=>{
 const r={...entry(),submissions:{arxSapac:log('2026-11-10','Approved'),sapacMace:log('2026-11-12','Rejected')}};
 assert.equal(deliveryState(r,[],[],asOf).state,'returned');r.submissions.arxSapac=log('2026-11-20','');assert.equal(deliveryState(r,[],[],asOf).state,'submitted');
 delete r.submissions.arxSapac;assert.equal(deliveryState(r,[],[],asOf).state,'returned');
});
test('nothing recorded is outstanding; tracker submitted is not evidence of SAPAC issue',()=>{
 assert.equal(deliveryState(entry(),[{log:0,loi:null,fields:{}}],[],asOf).state,'outstanding');assert.equal(deliveryState(entry(),[],[],asOf).evidence,'No activity or submission recorded');
 assert.equal(deliveryState(entry(),[{fields:{deliveryStatus:'Not started'}}],[],asOf).state,'outstanding');
 assert.equal(deliveryState(entry(),[{log:20,fields:{deliveryStatus:'Not started'}}],[],asOf).state,'progress');
 assert.equal(deliveryState(entry(),[{fields:{X:'Submitted'}}],[{key:'X',label:'Status'}],asOf).state,'progress');
 assert.equal(deliveryState({...entry(),internalSubmission:log('2026-11-02','Rejected')},[],[],asOf).state,'progress');
 assert.equal(deliveryState({...entry(),submissions:{arxSapac:log('2027-01-01','Approved')}},[],[],asOf).state,'outstanding');
});
test('one TIDP row each, no duplicate credit, no cross-stage matching, all categories retained with no cross-category tracker credit',()=>{
 const one=entry(),two={...entry('two'),name:name.replace('-05-','-42-')},excluded={...entry('a51'),scopeId:'Island-A51'},report={...entry('report'),name:name.replace('-BNM-','-RPT-')};
 const data={midp:{source:{checkedAt:1},entries:[one,two,excluded,report]},tracker:{rows:[{name:name.replace('-102-SAP-US1-','-FXX-ARX-A33-'),scopeId:'Island-A33',log:40}],columns:[]},scope};
 let r=buildDeliveryMonitor(data,asOf);assert.equal(r.rows.length,3);assert.deepEqual(r.rows.map(r=>r.state),['progress','outstanding','outstanding']);
 data.midp.entries.push({...one,id:'duplicate'});r=buildDeliveryMonitor(data,asOf);assert.equal(r.rows.length,4);assert(r.rows.every(r=>r.state==='outstanding'));assert.equal(r.ambiguousTracker,1);
});
test('formats and submission histories never inflate deliverable quantities; scopes and dates cascade',()=>{
 const entries=[{...entry(),formats:['rvt','nwc','ifc','dwfx'],submissions:{arxSapac:log('2026-11-10','Rejected')}},{...entry('drawing'),name:name.replace('BNM','DWG'),plannedDate:null}];
 const r=buildDeliveryMonitor({midp:{source:{},entries},scope},asOf),c=deliveryCounts(r.rows);assert.equal(c.total,2);assert.equal(c.models,1);assert.equal(c.drawings,1);assert.equal(c.returned,1);
 assert.equal(filterDeliveryMonitor(r.rows,{start:'2026-12-01',end:'2026-12-01'}).length,1);assert.equal(filterDeliveryMonitor(r.rows,{stage:['42']}).length,0);assert.equal(filterDeliveryMonitor(r.rows,{state:['returned']}).length,1);
 for(const level of ['region','asset','discipline','stage'])assert.equal(deliveryGroups(r.rows,level).reduce((n,g)=>n+g.counts.total,0),2);
 assert.equal(progressExportPlan(r.rows).length,4);
});
test('PPTX contains editable charts, source dates, return colour and reconciled native chart data',async()=>{
 const rows=['outstanding','progress','submitted','returned','mace'].map((state,i)=>({...entry(String(i)),state,region:'Island',assetLabel:'A33 · Accommodation',stage:'05'}));
 const ppt=createDeliveryPpt(PptxGenJS,{rows,report:{asOf,sources:{midp:1,tracker:1,logs:[]}},depth:'stage'}),bytes=await ppt.write({outputType:'uint8array'}),zip=unzipSync(bytes);
 assert.equal(Object.keys(zip).filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).length,5);
 const charts=Object.keys(zip).filter(n=>/^ppt\/charts\/chart\d+\.xml$/.test(n));assert.equal(charts.length,5);
 for(const file of charts){const xml=strFromU8(zip[file]);assert.match(xml,/E38A27/i);assert.match(xml,/externalData/);assert.match(xml,/Returned/);}
 assert(Object.keys(zip).some(n=>/embeddings\/.*\.xlsx$/.test(n)));
 assert.match(strFromU8(zip['ppt/slides/slide1.xml']),/2026-11-28/);
});


test('all MIDP categories reconcile with the project total and category filters',()=>{
 const types=['BNM','DWG','RPT','CAL','SPE','SCH','ZZZ'];
 const entries=types.map((type,i)=>({...entry(String(i)),name:name.replace('BNM',type),category:type==='ZZZ'?'Custom deliverables':undefined,submissions:{arxSapac:log('2026-11-10',i===2?'Rejected':'Approved')}}));
 const report=buildDeliveryMonitor({midp:{source:{},entries},scope},asOf),counts=deliveryCounts(report.rows);
 assert.equal(counts.total,types.length);
 assert.equal(Object.values(counts.categories).reduce((a,b)=>a+b,0),types.length);
 assert.equal(counts.categories.Reports,1);assert.equal(counts.categories['Custom deliverables'],1);
 assert.equal(counts.returned,1);assert.equal(counts.submitted,6);
 assert.equal(filterDeliveryMonitor(report.rows,{category:['Reports','Calculations']}).length,2);
 for(const level of ['region','asset','discipline','stage'])assert.equal(deliveryGroups(report.rows,level).reduce((n,g)=>n+g.counts.total,0),types.length);
});

test('selection path follows single choices from the top; exports start below the selection',()=>{
 assert.deepEqual(deliveryPath({}),[]);assert.deepEqual(deliveryPath({region:['Island'],asset:['Island-A33'],stage:['05']}),['region','asset']);
 assert.deepEqual(deliveryPath({region:['Island','Mainland'],asset:['Island-A33']}),[]);assert.deepEqual(deliveryPath({asset:['Island-A33']}),[]);
 const entries=[['ARCH','05'],['ARCH','42'],['STR','05']].map(([discipline,stage],i)=>({...entry(String(i)),discipline,name:name.replace('-05-','-'+stage+'-').replace('900001','90000'+i)}));
 const rows=buildDeliveryMonitor({midp:{source:{},entries},scope},asOf).rows;
 assert.deepEqual(progressExportPlan(rows,'view',0).map(p=>p.level),['region']);
 assert.deepEqual(progressExportPlan(rows,'view',2).map(p=>p.level),['discipline']);
 assert.deepEqual(progressExportPlan(rows,'view',4).map(p=>p.level),['stage']);
 assert.deepEqual(progressExportPlan(rows,'stage',1).map(p=>p.level),['asset','discipline','stage']);
 assert.deepEqual(progressExportPlan(rows,'region',2).map(p=>p.level),['region']);
 // Asset → discipline → RIBA stage keeps every deliverable exactly once at each level.
 const stages=progressExportPlan(rows,'stage',1).at(-1).groups;assert.equal(stages.length,3);assert.equal(stages.reduce((n,g)=>n+g.counts.total,0),3);
 assert.deepEqual(stages.map(g=>[g.path.asset,g.path.discipline,g.path.stage]),[['Island-A33','ARCH','05'],['Island-A33','ARCH','42'],['Island-A33','STR','05']]);
});
test('unassigned deliverables stay selectable and counted under their displayed group',()=>{
 const rows=buildDeliveryMonitor({midp:{source:{},entries:[entry(),{...entry('loose'),scopeId:'',discipline:''}]},scope},asOf).rows,loose=rows.find(r=>r.id==='loose');
 assert.equal(deliveryValue(loose,'asset'),'Asset not assigned');assert.equal(deliveryValue(loose,'discipline'),'Unclassified');assert.equal(deliveryValue(loose,'responsibility'),'ARX');
 assert.equal(filterDeliveryMonitor(rows,{asset:['Asset not assigned']}).length,1);assert.equal(filterDeliveryMonitor(rows,{asset:['Island-A33']}).length,1);
 assert.equal(deliveryGroups(rows,'asset').reduce((n,g)=>n+g.counts.total,0),2);
});
test('PPTX for a selection starts below it, carries the selection text and keeps native charts',async()=>{
 const rows=['progress','submitted','mace'].map((state,i)=>({...entry(String(i)),state,region:'Island',assetLabel:'A33 · Accommodation',stage:i?'05':'42'}));
 const ppt=createDeliveryPpt(PptxGenJS,{rows,report:{asOf,sources:{midp:1,tracker:1,logs:[]}},depth:'view',start:2,title:'A33 delivery status',context:'Whole project › Island › A33 | 3 of 9 project deliverables'}),zip=unzipSync(await ppt.write({outputType:'uint8array'}));
 assert.equal(Object.keys(zip).filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).length,2);
 const first=strFromU8(zip['ppt/slides/slide1.xml']);assert.match(first,/A33 delivery status/);assert.match(first,/3 of 9 project deliverables/);
 assert.equal(Object.keys(zip).filter(n=>/^ppt\/charts\/chart\d+\.xml$/.test(n)).length,2);
});
test('PPTX stage columns: one native chart per RIBA stage, same rows, no separate stage pages, totals reconcile',async()=>{
 const rows=[['ARCH','22','progress'],['ARCH','42','submitted'],['STR','42','mace'],['STR','05','returned']].map(([discipline,stage,state],i)=>({...entry(String(i)),discipline,stage,state,region:'Island',assetLabel:'A33 · Accommodation'}));
 const plan=progressExportPlan(rows,'stage',0,true);assert.deepEqual(plan.map(p=>p.level),['region','asset','discipline']);assert.deepEqual(plan[0].stages,['22','42','05']);
 assert.deepEqual(progressExportPlan(rows,'stage',0,false).map(p=>p.level),['region','asset','discipline','stage']);
 assert.deepEqual(progressExportPlan(rows,'view',3,true).map(p=>[p.level,p.stages]),[['stage',null]]);
 assert.equal(progressExportPlan(rows.filter(r=>r.stage==='42'),'stage',0,true)[0].stages,null);
 for(const page of plan)for(const g of page.groups)assert.equal(page.stages.reduce((n,c)=>n+g.rows.filter(r=>r.stage===c).length,0),g.counts.total);
 const ppt=createDeliveryPpt(PptxGenJS,{rows,report:{asOf,sources:{midp:1,tracker:1,logs:[]}},depth:'stage',stageColumns:true}),zip=unzipSync(await ppt.write({outputType:'uint8array'}));
 assert.equal(Object.keys(zip).filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).length,4);
 const charts=Object.keys(zip).filter(n=>/^ppt\/charts\/chart\d+\.xml$/.test(n));assert.equal(charts.length,1+3*3);
 const xml=charts.map(n=>strFromU8(zip[n]));for(const x of xml)assert.match(x,/externalData/);
 for(const name of ['RIBA 2 · 100%','RIBA 4 · 42','RIBA 5'])assert.equal(xml.filter(x=>x.includes(name+'  |  ')).length,3);
 assert.match(strFromU8(zip['ppt/slides/slide3.xml']),/by RIBA stage/);
});
test('two reported positions: Submitted to SAPAC from the ARX log, Submitted to MACE for MIDP items in the SAPAC log',()=>{
 const sapac=log('2026-11-10','Approved'),mace=log('2026-11-12','Approved');
 // ARX log only: with SAPAC. Both logs: the later MACE round is the position. MACE log only: still reported as with MACE.
 assert.equal(deliveryState({...entry(),submissions:{arxSapac:sapac}},[],[],asOf).state,'submitted');
 assert.deepEqual(deliveryState({...entry(),submissions:{arxSapac:sapac,sapacMace:mace}},[],[],asOf),{maceOnly:false,state:'approved',evidence:'SAPAC–MACE log · Approved',sapacDate:'2026-11-10',maceDate:'2026-11-12',outcome:'Approved',reference:'R1'});
 assert.deepEqual(deliveryState({...entry(),submissions:{sapacMace:mace}},[{fields:{deliveryStatus:'Not started'}}],[],asOf),{maceOnly:true,state:'approved',evidence:'SAPAC–MACE log · Approved · MACE record only; no ARX–SAPAC record',sapacDate:null,maceDate:'2026-11-12',outcome:'Approved',reference:'R1'});
 // Returns by either party stay orange; a later ARX resubmission to SAPAC supersedes the MACE round.
 assert.equal(deliveryState({...entry(),submissions:{sapacMace:log('2026-11-12','Revise and resubmit')}},[],[],asOf).state,'returned');
 assert.equal(deliveryState({...entry(),submissions:{arxSapac:log('2026-11-20','Approved'),sapacMace:log('2026-11-12','Rejected')}},[],[],asOf).state,'submitted');
 // A MACE entry dated after the snapshot is not yet a position.
 assert.equal(deliveryState({...entry(),submissions:{sapacMace:log('2027-01-01','Approved')}},[],[],asOf).state,'outstanding');
 const rows=buildDeliveryMonitor({midp:{source:{},entries:[entry(),{...entry('b'),submissions:{sapacMace:mace}},{...entry('c'),submissions:{arxSapac:sapac}}]},scope},asOf).rows,c=deliveryCounts(rows);
 assert.deepEqual([c.outstanding,c.progress,c.submitted,c.mace,c.approved,c.returned,c.total],[1,0,1,0,1,0,3]);assert.equal('unknown' in c,false);
 assert.equal(filterDeliveryMonitor(rows,{state:['approved']}).length,1);
});

test('contractual scope follows the MIDP summary: stages after the incoming stage, unknown assets unmarked',()=>{
 assert.equal(incomingStage('Island-DC1'),'RIBA 3');assert.equal(incomingStage('Island-A33'),'RIBA 4');assert.equal(incomingStage('Island-NEW'),null);
 assert.deepEqual(['22','32','42','05'].map(s=>contractualStage('Island-G01',s)),[false,false,true,true]);
 assert.deepEqual(['42','05','Not provided'].map(s=>contractualStage('Mainland-EW-GRD',s)),[false,true,false]);
 assert.equal(contractualStage('Mainland-SIO','42'),true);assert.equal(contractualStage('Island-NEW','05'),null);
 const rows=buildDeliveryMonitor({midp:{source:{},entries:[entry(),{...entry('b'),name:name.replace('-05-','-42-')}]},scope},asOf).rows;assert.deepEqual(rows.map(r=>[r.stage,r.contractual]),[['05',true],['42',false]]);
});
test('MACE position: under review is Submitted to MACE, codes A and B are Approved by MACE; completion and approval reconcile',()=>{
 const state=status=>deliveryState({...entry(),submissions:{arxSapac:log('2026-11-10','Approved'),sapacMace:log('2026-11-12',status)}},[],[],asOf).state;
 assert.deepEqual(['Under review','','Code X1','Approved','Approved w/ comments','approved with comments','Revise and resubmit','Rejected'].map(state),['mace','mace','mace','approved','approved','approved','returned','returned']);
 // SAPAC's own approval of an ARX submission is not MACE approval.
 assert.equal(deliveryState({...entry(),submissions:{arxSapac:log('2026-11-10','Approved')}},[],[],asOf).state,'submitted');
 const rows=['outstanding','outstanding','progress','submitted','submitted','mace','approved','returned'].map((s,i)=>({...entry(String(i)),state:s})),rate=deliveryRates(deliveryCounts(rows));
 assert.deepEqual([rate.completed,rate.approved,rate.total],[4,1,8]);assert.equal(rate.completion,.5);assert.equal(rate.approval,.125);
 assert.deepEqual(deliveryRates(deliveryCounts([])),{completed:0,approved:0,total:0,completion:0,approval:0});
});

test('internal-only filter requires an ACC review and excludes either external submission, while retaining separate TIDP rows',()=>{
 const internal=log('2026-11-02','');
 const entries=[{...entry('internal'),internalSubmission:internal},{...entry('duplicate'),internalSubmission:internal},
 {...entry('sapac'),internalSubmission:internal,submissions:{arxSapac:log('2026-11-10','Rejected')}},
 {...entry('mace'),internalSubmission:internal,submissions:{sapacMace:log('2026-11-12','Approved')}},
 {...entry('future'),internalSubmission:log('2027-01-01','')},entry('none')];
 const report=buildDeliveryMonitor({midp:{source:{},entries},scope},asOf);
 const filtered=filterDeliveryMonitor(report.rows,{internalOnly:['yes']});
 assert.deepEqual(filtered.map(r=>r.id),['internal','duplicate']);
 assert.equal(deliveryCounts(filtered).total,2);
 assert.equal(filterDeliveryMonitor(report.rows,{internalOnly:['yes'],region:['Mainland']}).length,0);
 assert.equal(filterDeliveryMonitor(report.rows,{internalOnly:['yes'],start:'2026-12-02'}).length,0);
 assert.equal(filterDeliveryMonitor(report.rows,{internalOnly:['yes'],state:['submitted']}).length,0);
 assert.equal(filterDeliveryMonitor(report.rows,{internalOnly:[]}).length,6);
 assert.equal(report.rows.find(r=>r.id==='sapac').internalDate,'2026-11-02');
 const trackerOnly=deliveryState(entry(),[{fields:{deliveryStatus:'Submitted'}}],[],asOf);
 assert.equal(filterDeliveryMonitor([{...entry(),...trackerOnly}],{internalOnly:['yes']}).length,0);
});
test('executive Excel export follows the selection and the chosen parts, with editable charts that read the cells',()=>{
 const make=(id,scopeId,region,discipline,stage,state,contractual)=>({id,name:'DOC-'+id,description:'=cmd',scopeId,assetLabel:scopeId,region,discipline,stage,state,contractual,category:'Drawings'});
 const rows=[make(1,'Island-A33','Island','ARCH','05','submitted',true),make(2,'Island-A33','Island','STR','05','outstanding',true),make(3,'Mainland-P01','Mainland','STR','42','mace',false),make(4,'Mainland-P01','Mainland','STR','05','approved',true),make(5,'Subsea-SS1','Subsea','MAR','05','returned',false)];
 const report={asOf,rows:[...rows,make(6,'Island-A36','Island','ARCH','05','outstanding',true)]},pngBytes=new Uint8Array([137,80,78,71]);
 const open=book=>readBook(zipSync(Object.fromEntries(Object.entries(book.files).map(([n,v])=>[n,typeof v==='string'?strToU8(v):v]))),{type:'array'}),grid=(wb,n)=>bookUtils.sheet_to_json(wb.Sheets[n],{header:1,raw:true,defval:null});
 const full=createDeliveryWorkbook({rows,report,include:{register:true,highlights:true},context:'Whole project | 5 of 6 project deliverables',logos:{arx:{bytes:pngBytes,width:200,height:100}}}),wb=open(full);
 assert.deepEqual(full.sheets,['Summary','Progress & vendor-dependent','Disciplines','Assets','RIBA stages','Deliverables']);assert.deepEqual(wb.SheetNames,full.sheets);assert.equal(full.fileName,'M1_Delivery_Status_'+asOf+'.xlsx');
 const summary=grid(wb,'Summary'),line=label=>summary.find(r=>r[0]===label);
 assert.deepEqual(line('Submitted to SAPAC').slice(0,3),['Submitted to SAPAC',1,.2]);assert.deepEqual(line('Total').slice(0,3),['Total',5,1]);
 assert.deepEqual(line('Mainland'),['Mainland',2,0,0,0,1,1,0,1,.5]);assert.deepEqual(line('Subsea'),['Subsea',1,0,0,0,0,0,1,0,0]);
 const key=summary.findIndex(r=>r[0]==='DELIVERABLES IN THIS SELECTION');assert.deepEqual([summary[key+1][0],summary[key+1][1],summary[key+1][3]],[5,.6,.2]);assert.equal(summary[key+2][0],'of 6 project deliverables');assert.equal(summary[key+3][0],'3 in the contractual scope');
 assert.ok(summary.some(r=>/not engineering completion percentages/.test(r[0]||'')));assert.ok(summary.some(r=>r[9]==='SAPAC'),'SAPAC is written as text until its logo file is supplied');
 assert.deepEqual(grid(wb,'Disciplines').filter(r=>['ARCH','MAR','STR','Total'].includes(r[0])).map(r=>[r[0],r[1],r[8]]),[['ARCH',1,1],['MAR',1,0],['STR',3,2/3],['Total',5,.6]]);
 assert.deepEqual(grid(wb,'Assets').filter(r=>/-/.test(r[0]||'')&&typeof r[1]==='number').map(r=>r[0]),['Island-A33','Mainland-P01','Subsea-SS1']);
 const list=grid(wb,'Deliverables');assert.equal(list.filter(r=>/^DOC-/.test(r[0]||'')).length,5);assert.equal(list.find(r=>r[0]==='DOC-1')[7],'Submitted to SAPAC');
 // Charts: overall ring + one per region on the summary, one bar chart per breakdown; each reads the sheet beside it.
 const pageCharts=(full.files['xl/drawings/drawing2.xml'].match(/<c:chart /g)||[]).length;assert.equal(pageCharts,6,'Island: overall, excluding vendor-dependent, STR, vendor-dependent (the RIBA 5 ARCH deliverable); Mainland: overall, STR');
 const charts=Object.keys(full.files).filter(n=>/^xl\/charts\//.test(n));assert.equal(charts.length,7+pageCharts);
 assert.equal(charts.filter(n=>full.files[n].includes('<c:doughnutChart>')).length,4+pageCharts);assert.equal(charts.filter(n=>full.files[n].includes('percentStacked')).length,3);
 const ring=full.files['xl/charts/chart1.xml'],at=+Object.keys(wb.Sheets.Summary).find(k=>/^A[0-9]+$/.test(k)&&wb.Sheets.Summary[k].v==='Outstanding').slice(1);assert.ok(ring.includes("'Summary'!$B$"+at+':$B$'+(at+5)));assert.ok(ring.includes('B5367A')&&ring.includes('7CC243'));
 assert.ok(full.files['xl/drawings/drawing1.xml'].includes('ARX logo'));assert.equal(full.files['xl/media/image1.png'],pngBytes);assert.ok(!Object.values(full.files).some(v=>typeof v==='string'&&/<f>/.test(v)),'no formulas are written');
 // Choices: only the ticked parts are written; the list is off unless asked for.
 const few=createDeliveryWorkbook({rows,report,include:{overall:false,regions:false,highlights:false,assets:false,stages:false}});assert.deepEqual(few.sheets,['Summary','Disciplines']);assert.equal(Object.keys(few.files).filter(n=>/^xl\/charts\//.test(n)).length,1);
 const lean=grid(open(few),'Summary');assert.ok(!lean.some(r=>r[0]==='Island'||r[0]==='Status'));assert.ok(lean.some(r=>r[0]==='Key figures'));assert.ok(lean.some(r=>r[0]==='ARX'));
 assert.deepEqual(EXPORT_SECTIONS.map(x=>x[0]),['overall','completion','regions','disciplines','assets','stages','register']);
});
test('highest progress ranks disciplines on the other deliverables and reports vendor-dependent deliverables apart',async()=>{
 const make=(id,discipline,state,scopeId='Island-A33',stage='05')=>({id,name:'DOC-'+id,scopeId,assetLabel:scopeId,region:'Island',discipline,stage,state,category:'Drawings'});
 const rows=[make(1,'STR','submitted'),make(2,'STR','outstanding'),make(3,'CVL','approved'),make(4,'CVL','mace','Island-A36'),make(5,'WUT','returned'),make(6,'ARCH','submitted'),make(7,'MECH','outstanding'),make(8,'GEO','progress')];
 // Rule: RIBA 5 of ARCH and building services; RIBA 3 and 4 of the STP, DCP, SWRO and switchgear in any discipline.
 assert.deepEqual(VENDOR_DISCIPLINES,['ARCH','MECH','ELE','PLU','FFI','FLS','ELV','BMS','MEP']);assert.deepEqual(VENDOR_ASSETS,{'Island-ST1':'STP','Island-DC1':'DCP','Island-SG1':'Switchgear','Mainland-SG2':'Switchgear','Mainland-SWR':'SWRO'});
 for(const [discipline,scopeId,stage,expected] of [['ARCH','Island-A33','05','discipline'],['FLS','Island-A33','05','discipline'],['ARCH','Island-A33','42',null],['STR','Island-A33','05',null],['STR','Island-ST1','42','STP'],['CVL','Island-DC1','32','DCP'],['ELE','Island-SG1','42','Switchgear'],['STR','Mainland-SG2','32','Switchgear'],['CVL','Mainland-SWR','42','SWRO'],['STR','Island-ST1','05',null],['STR','Island-ST1','22',null],['ELE','Island-ST1','05','discipline'],['CVL','Mainland-SIO','42',null]])assert.equal(vendorGroup({discipline,scopeId,stage}),expected,[discipline,scopeId,stage].join(' '));
 // The TIDP tab is the reference: a chilled-water code on a civil tab stays civil, and only its number code is flagged.
 const chilled=stage=>({...make(90,'CVL','outstanding','Island-G01',stage),name:'M1-102-SAP-G01-'+stage+'-CW601-DWG-XX-000001-R00'});
 assert.equal(progressDiscipline(chilled('42')),'Infra');for(const d of ['CVL','WUT','DUT','EWK'])assert.equal(progressDiscipline({discipline:d,name:'M1-102-SAP-G01-42-CV601-DWG-XX-000001-R00'}),'Infra',d+' is reported inside Infra');assert.equal(progressDiscipline({discipline:'STR',name:'M1-102-SAP-G01-42-ST201-DWG-XX-000001-R00'}),'STR');assert.deepEqual(INFRA_DISCIPLINES,['WUT','DUT','CVL','EWK']);assert.equal(vendorGroup(chilled('05')),null);assert.equal(vendorGroup(chilled('42')),null);assert.equal(disciplineCodeCheck(chilled('42')).result,'wrong');
 assert.deepEqual(deliveryHighlights([chilled('42'),make(91,'CVL','submitted')]).ranked.map(g=>[g.label,g.counts.total]),[['Infra',2]]);
 const top=deliveryHighlights(rows);assert.equal(top.openCounts.total,6);assert.deepEqual(top.ranked.map(g=>[g.label,g.rate.completed,g.rate.completion]),[['Infra',2,2/3],['STR',1,.5],['GEO',0,0]]);
 assert.deepEqual(top.vendor.map(g=>g.label),['ARCH','MECH']);assert.equal(top.vendorCounts.total,2);assert.deepEqual(top.vendorParts,{discipline:2});
 // Excel: one page, Island and Mainland apart, each with completion doughnuts that print percentages.
 const more=[...rows,make(9,'CVL','submitted','Mainland-P01'),make(10,'ELE','outstanding','Mainland-P01'),make(11,'MAR','outstanding','Subsea-SS1'),make(12,'ARCH','outstanding','Island-A33','42'),make(13,'STR','outstanding','Island-ST1','42'),make(14,'STR','outstanding','Island-ST1','05'),make(15,'CVL','outstanding','Mainland-SWR','32')].map(r=>({...r,region:r.scopeId.split('-')[0]}));
 const report={asOf,rows:more,sources:{midp:1,tracker:1,logs:[]}},book=createDeliveryWorkbook({rows:more,report,include:{highlights:true,split:{disciplines:'asset',assets:'nonsense'}}});
 const wb=readBook(zipSync(Object.fromEntries(Object.entries(book.files).map(([n,v])=>[n,typeof v==='string'?strToU8(v):v]))),{type:'array'}),grid=n=>bookUtils.sheet_to_json(wb.Sheets[n],{header:1,raw:true,defval:null}),first=n=>grid(n).map(r=>r[0]);
 const page=grid('Progress & vendor-dependent'),at=label=>page.findIndex(r=>r[0]===label),island=at('Island · 11 deliverables'),mainland=at('Mainland · 3 deliverables');assert.ok(island>0&&mainland>island);
 const block=from=>page.slice(from).filter(r=>typeof r[1]==='number').slice(0,7).map(r=>r.slice(0,6)),held=from=>{const i=page.findIndex((r,k)=>k>from&&r[0]==='Vendor-dependent deliverables');return [page[i].slice(1,5),page[i+1].slice(0,5),page[i+2][0]];};
 // The ranking uses only the deliverables that are not vendor-dependent: RIBA 4 ARCH is ranked, RIBA 5 ARCH is not.
 assert.deepEqual(block(island).slice(0,6),[['All disciplines',11,4,7,4/11,1],['Excluding vendor-dependent',8,3,5,3/8,8/11],['1.  Infra',3,2,1,2/3,3/11],['2.  STR',3,1,2,1/3,3/11],['3.  ARCH',1,0,1,0,1/11],['4.  GEO',1,0,1,0,1/11]]);
 assert.deepEqual(block(mainland).slice(0,3),[['All disciplines',3,1,2,1/3,1],['Excluding vendor-dependent',1,1,0,1,1/3],['1.  Infra',1,1,0,1,1/3]]);
 // Vendor-dependent deliverables as a share of the whole parcel, submitted or not.
 assert.deepEqual(held(island),[['Quantity','Rest of parcel','Share of parcel','Submitted'],['Deliverables',3,8,3/11,1],'Made up of: RIBA 5 ARCH, MEP, FLS, BMS 2 · RIBA 3 and 4 STP 1']);
 assert.deepEqual(held(mainland),[['Quantity','Rest of parcel','Share of parcel','Submitted'],['Deliverables',2,1,2/3,0],'Made up of: RIBA 5 ARCH, MEP, FLS, BMS 1 · RIBA 3 and 4 SWRO 1']);
 const names=page.map(r=>r[0]||'');assert.ok(names.includes('Subsea (1 deliverable) is not on this page.'));assert.ok(names.includes('Vendor-dependent % = vendor-dependent deliverables ÷ all deliverables in the parcel.'));
 assert.ok(names.includes('Vendor-dependent deliverables = all RIBA 5 of ARCH, MEP, FLS and BMS (ARCH, MECH, ELE, PLU, FFI, FLS, ELV, BMS, MEP), plus all RIBA 3 and 4 of the STP, DCP, SWRO and switchgear.'));assert.ok(!names.some(v=>/lockage|locked/.test(v)));
 const rings=Object.values(book.files).filter(v=>typeof v==='string'&&v.includes("'Progress &amp; vendor-dependent'!"));assert.equal(rings.length,10,'Island: overall, excluding vendor-dependent, three leaders, vendor-dependent; Mainland: overall, excluding, one leader, vendor-dependent');assert.equal(rings.filter(v=>v.includes('Excl. vendor-dependent · ')).length,2);assert.ok(rings.some(v=>v.includes('Excl. vendor-dependent · 37.5%')));
 assert.ok(rings.every(v=>v.includes('<c:doughnutChart>')&&v.includes('<c:showPercent val="1"/>')));assert.equal(rings.filter(v=>v.includes('B3261E')).length,2);assert.ok(rings.some(v=>v.includes('Vendor-dependent · 27.3%')));assert.ok(rings.some(v=>v.includes('Vendor-dependent · 66.7%')));
 // The dashboard panel reads the same figures: the vendor-dependent share is taken out and progress is measured on what remains.
 const view=deliveryProgressPage(more);assert.deepEqual(view.parcels.map(p=>[p.name,p.all.total,p.all.submitted,p.remaining.total,p.remaining.submitted,p.remaining.completion,p.remaining.share,p.vendor.total,p.vendor.share,p.vendor.submitted]),[['Island',11,4,8,3,3/8,8/11,3,3/11,1],['Mainland',3,1,1,1,1,1/3,2,2/3,0]]);
 assert.equal(view.other,1);assert.deepEqual(view.parcels[0].leaders.map(l=>l.label),['1.  Infra','2.  STR','3.  ARCH','4.  GEO']);assert.deepEqual(view.parcels[0].vendor.parts,[{label:'RIBA 5 ARCH, MEP, FLS, BMS',total:2},{label:'RIBA 3 and 4 STP',total:1}]);
 assert.equal(deliveryProgressPage(rows.filter(r=>r.discipline==='STR')).parcels[0].remaining,null);assert.deepEqual(deliveryProgressPage([make(1,'STR','submitted','Subsea-SS1')].map(r=>({...r,region:'Subsea'}))),{parcels:[],other:1});
 // On its own, the page is the whole workbook.
 assert.deepEqual(createDeliveryWorkbook({rows:more,report,include:{highlights:true,overall:false,completion:false,regions:false,disciplines:false,assets:false,stages:false}}).sheets,['Progress & vendor-dependent']);
 // Withheld during the discipline review: not offered, and not built unless asked for explicitly.
 assert.deepEqual(createDeliveryWorkbook({rows:more,report}).sheets,['Summary','Disciplines','Assets','RIBA stages']);
 // Split further: each discipline again with its assets underneath; an unknown split is ignored.
 const split=grid('Disciplines'),from=split.findIndex(r=>r[0]==='Each discipline split by asset');assert.ok(from>0);
 assert.deepEqual(split.slice(from+2).filter(r=>r[0]).slice(0,4).map(r=>[r[0],r[1]]),[['ARCH',2],['      Island-A33',2],['CVL',4],['      Island-A33',1]]);
 assert.ok(!first('Assets').some(v=>/^Each asset split/.test(v||'')));assert.deepEqual(Object.keys(EXPORT_SPLITS),['disciplines','assets','stages']);
 // PowerPoint: one closing slide, only when asked for.
 const slides=async highlights=>Object.keys(unzipSync(await createDeliveryPpt(PptxGenJS,{rows,report,depth:'view',highlights}).write({outputType:'uint8array'}))).filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).length;
 assert.equal(await slides(true),await slides(false)+1);
 const zip=unzipSync(await createDeliveryPpt(PptxGenJS,{rows,report,depth:'view',highlights:true}).write({outputType:'uint8array'})),last=Object.keys(zip).filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a,b)=>parseInt(a.match(/\d+/)[0])-parseInt(b.match(/\d+/)[0])).at(-1),xml=strFromU8(zip[last]);
 assert.ok(xml.includes('Highest progress by discipline'));assert.ok(xml.includes('VENDOR-DEPENDENT DELIVERABLES'));assert.ok(xml.includes('Not ranked.'));
});
test('discipline code check: the TIDP tab is the reference and only the code in the number is judged',()=>{
 const check=(discipline,code)=>disciplineCodeCheck({discipline,name:'M1-102-SAP-G01-42-'+code+'-DWG-XX-000001-R00',description:'ANY TITLE ABOUT HVAC'});
 assert.deepEqual(check('CVL','CW601'),{code:'CW',result:'wrong',belongs:['MECH','CHW'],note:'Number carries CW (MECH / CHW) but sits on the CVL tab'});
 assert.equal(check('MECH','CW601').result,'ok');
 assert.equal(chilledWaterElsewhere({discipline:'CVL',scopeId:'Island-G01',name:'M1-102-SAP-G01-42-CW601-DWG-XX-000001-R00'}),true);assert.equal(chilledWaterElsewhere({discipline:'WUT',scopeId:'Island-EW-UTL',name:'M1-102-SAP-XXX-42-CW602-DWG-XX-000001-R00'}),false);
 // FF, PL, CW and WS are mechanical sub-disciplines; FF, PL and WS stay correct on their own tabs too.
 for(const [tab,code] of [['MECH','FF344'],['MECH','PL321'],['MECH','WS604'],['FFI','FF344'],['PLU','PL321'],['WUT','WS604']])assert.equal(check(tab,code).result,'ok',tab+' '+code);assert.equal(check('CVL','WS604').result,'wrong');
 // Chilled water outside a building asset is a utility, not mechanical.
 const water=(discipline,scopeId)=>disciplineCodeCheck({discipline,scopeId,name:'M1-102-SAP-XXX-42-CW602-DWG-XX-000001-R00'}).result;
 for(const id of ['Island-EW-UTL','Mainland-EW-GRD','Subsea-SS1']){assert.equal(water('WUT',id),'ok',id);assert.equal(water('MECH',id),'wrong',id);}
 assert.equal(water('MECH','Island-G01'),'ok');assert.equal(water('WUT','Island-G01'),'wrong');assert.equal(water('CVL','Island-G01'),'wrong');assert.equal(check('LAN','AR014').result,'wrong');assert.equal(check('ARCH','SW721').result,'ok');assert.equal(check('SIGN','SW721').result,'ok');assert.equal(check('ELE','SW721').result,'wrong');assert.equal(check('ARCH','AR014').result,'ok');
 // Codes that serve more than one tab, and codes every discipline uses.
 assert.equal(check('EWK','CV606').result,'ok');assert.equal(check('CVL','CV606').result,'ok');assert.equal(check('STR','CV605').result,'ok');assert.equal(check('STR','CV606').result,'ok');assert.equal(check('STR','CV603').result,'wrong');assert.equal(disciplineCodeCheck({discipline:'STR',scopeId:'Island-EW-GRD',name:'M1-102-SAP-XXX-05-CV605-DWG-XX-000001-R00'}).result,'wrong');assert.equal(check('LAN','LS500').result,'ok');assert.equal(check('LAND','LS500').result,'ok');
 for(const code of ['BM010','GEXXX','CS000','GB001'])assert.equal(check('ELE',code).result,'shared',code);assert.equal(check('MECH','FD600').result,'unknown');
 assert.equal(disciplineCodeCheck({discipline:'WUT',name:'M1---------'}).result,'none');assert.equal(disciplineCodeCheck({discipline:'WUT'}).result,'none');assert.ok(SHARED_CODES.every(c=>!DISCIPLINE_CODES[c]));
 // The dashboard rows carry the result, the discipline stays the tab, and the filter keeps only wrong codes.
 const item=(id,discipline,code)=>({id,name:'M1-102-SAP-US1-05-'+code+'-DWG-XX-00000'+id+'-R00',scopeId:'Island-A33',scopeAsset:'US1',scopeName:'Accommodation',discipline,sheet:discipline,category:'Drawings'});
 const report=buildDeliveryMonitor({midp:{source:{checkedAt:1},entries:[item(1,'CVL','CW601'),item(2,'MECH','CW603'),item(3,'ARCH','BM010')]},tracker:{rows:[]},scope},asOf);
 assert.deepEqual(report.rows.map(r=>[r.discipline,r.codeCheck]),[['MECH','wrong'],['MECH','ok'],['ARCH','shared']]);
 // Building chilled water listed elsewhere counts as MECH, keeps its listed tab and stays highlighted.
 assert.equal(report.rows[0].listedTab,'CVL');assert.equal(report.rows[0].sheet,'CVL');assert.equal(report.rows[0].codeNote,'Chilled water counted as MECH; listed on the CVL tab of the TIDP');assert.equal(report.rows[1].listedTab,undefined);
 assert.deepEqual(filterDeliveryMonitor(report.rows,{codeWrong:['yes']}).map(r=>r.id),[1]);assert.equal(filterDeliveryMonitor(report.rows,{codeWrong:['yes'],discipline:['CVL']}).length,0);assert.equal(filterDeliveryMonitor(report.rows,{}).length,3);
});
test('utilities rule: dry utilities show as DUT like wet utilities as WUT, while the TIDP tab keeps its name',()=>{
 const item={id:1,name:'M1-121-SAP-XXX-05-DU631-DWG-XX-000001-R00',scopeId:'Mainland-EW-UTL',discipline:'DRT',sheet:'DRT',category:'Drawings'},midp={source:{checkedAt:1},entries:[item,{...item,id:2,discipline:'WUT',sheet:'WUT',name:'M1-121-SAP-XXX-05-WU601-DWG-XX-000001-R00'}]};
 assert.deepEqual(withDisciplineRules(midp).entries.map(e=>[e.discipline,e.sheet]),[['DUT','DRT'],['WUT','WUT']]);assert.equal(midp.entries[0].discipline,'DRT','the source data is not changed');assert.deepEqual(withDisciplineRules(withDisciplineRules(midp)),withDisciplineRules(midp));
 const report=buildDeliveryMonitor({midp,tracker:{rows:[]},scope},asOf);assert.deepEqual(report.rows.map(r=>[r.discipline,r.codeCheck]),[['DUT','ok'],['WUT','ok']]);
 assert.equal(filterDeliveryMonitor(report.rows,{discipline:['DUT']}).length,1);assert.equal(filterDeliveryMonitor(report.rows,{discipline:['DRT']}).length,0);
 assert.equal(disciplineName('DRT'),'DUT');assert.equal(tidpDisciplineName('DUT'),'DRT');assert.equal(tidpDisciplineName('STR'),'STR');assert.equal(withDisciplineRules(undefined),undefined);
});



test('MIDP MACE-only submissions count once as completed and are labelled without inventing a SAPAC date',()=>{
 const entries=['Under review','Approved w/ comments','Rejected'].map((status,i)=>({...entry(String(i)),submissions:{sapacMace:log('2026-11-12',status)}}));
 const result=buildDeliveryMonitor({midp:{source:{},entries},scope},asOf);
 assert.deepEqual(result.rows.map(r=>r.maceOnly),[true,true,false]);
 assert.deepEqual(result.rows.map(r=>r.state),['mace','approved','returned']);
 assert.ok(result.rows.every(r=>r.sapacDate===null));
 assert.equal(deliveryRates(deliveryCounts(result.rows)).completed,2);
 assert.match(result.rows[0].evidence,/MACE record only/);
 const withBoth={...entries[0],submissions:{...entries[0].submissions,arxSapac:log('2026-11-10','')}};
 assert.equal(deliveryState(withBoth,[],[],asOf).maceOnly,false);
 assert.equal(deliveryState({...entry(),submissions:{sapacMace:log('2027-01-01','')}},[],[],asOf).maceOnly,undefined);
 const wb=createDeliveryWorkbook({rows:result.rows,report:result,include:{register:true}});
 const files=wb.files;
 assert.ok(Object.entries(files).some(([path,bytes])=>/worksheets\/sheet.*xml$/.test(path)&&String(bytes).includes('MACE record only')));
});


test('filtered assets and disciplines retain whole-project stage columns, including empty stages, in PPT',async()=>{
 const rows=[{...entry(),assetLabel:'A33',region:'Island',stage:'05',state:'progress'}];
 const stages=['22','32','42','05'];
 const plan=progressExportPlan(rows,'stage',1,true,stages);
 assert.deepEqual(plan.map(p=>p.level),['asset','discipline']);
 assert.ok(plan.every(p=>JSON.stringify(p.stages)===JSON.stringify(stages)));
 assert.equal(plan[0].groups[0].counts.total,1);
 assert.deepEqual(progressExportPlan(rows,'view',1,true,['05'])[0].stages,['05']);
 const report={asOf,sources:{logs:[]}};
 const ppt=createDeliveryPpt(PptxGenJS,{rows,report,depth:'asset',start:1,stageColumns:true,stageList:stages});
 const files=unzipSync(new Uint8Array(await ppt.write({outputType:'arraybuffer'})));
 const slide=Object.entries(files).filter(([p])=>/^ppt\/charts\/chart.*xml$/.test(p)).map(([,b])=>strFromU8(b)).join('');
 for(const stage of ['RIBA 2','RIBA 3','RIBA 4','RIBA 5'])assert.ok(slide.includes(stage),stage);
});


test('asset and discipline selections never auto-switch stage columns into stage rows',()=>{
 assert.equal(deliverySplit({asset:['a']}),'discipline');
 assert.equal(deliverySplit({discipline:['STR']}),'asset');
 assert.equal(deliverySplit({asset:['a'],discipline:['STR']}),'discipline');
 assert.equal(deliverySplit({asset:['a','b'],discipline:['STR']}),'asset');
 assert.equal(deliverySplit({asset:['a'],discipline:['STR']},false),'stage');
 assert.equal(deliverySplit({},true,'stage'),'stage');
});
