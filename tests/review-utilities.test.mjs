import assert from 'node:assert/strict';
import test from 'node:test';
import {packagePlan,reviewPayload,fileChecks} from '../review-pilot-core.mjs';
import {reviewDetails,folderInfo,workflowChoice} from '../review-routing.mjs';
import {verifiedRevision} from '../review-utilities.mjs';
import {ensureReviewFolders,prepare} from '../review-pilot.mjs';
const make=(description,discipline='WUT',area='Island',num='000123')=>({
 scopeId:area+'-EW-UTL',discipline,description,formats:['.pdf'],
 name:'M1-'+(area==='Island'?'102':'121')+'-SAP-ESU-42-'+(discipline==='WUT'?'WU630':'DU631')+'-DWG-XX-'+num
});
const file=e=>({name:e.name.replace(/[\r\n]/g,'')+'-R01.pdf',size:1024});
const plan=(entries,utility)=>packagePlan(entries,[file(entries[0])],null,{},'',undefined,utility);
const w={id:'utl',name:'ARX_UTL_REVIEW',status:'ACTIVE',steps:[],copyFilesOptions:{enabled:true,allowOverride:true}};
test('both review roots use parcel then network then revision, including the dry utilities tab',async()=>{
 for(const [entry,network] of [
  [make('Fire Fightingnetwork - General plan'),'Fire Fighting'],
  [make('STORMWATER NETWORK - STANDARD DETAILS SHEET 05 OF 10 - POND-01'),'Storm Water'],
  [make('CHILLED WATER NETWORK - LONGITUDINAL PROFILE'),'Chilled Water'],
  [make('SEWAGE NETWORK - CIVIL 3D MODEL'),'Waste Water'],
  [make('MAINLAND ELECTRICAL LOW VOLTAGE','DRT','Mainland'),'Low Voltage'],
  [make('MAINLANDTELECOM - PHASE 1','DRT','Mainland'),'Telecom'],
  [make('STL NETWORK - COVER','DUT'),'Street Lighting'],
  [make('MV MODEL - PHASE 1','DRT'),'Medium Voltage']
 ]){
  const p=plan([entry]),sender={company:'ARX',description:'Test'};
  const details=reviewDetails(p,sender,folderInfo(['R01',network,p.area,'4.1.2.10_Utilities']));
  const net={'Fire Fighting':'FF','Storm Water':'SD','Chilled Water':'CW','Waste Water':'WW','Low Voltage':'LV',Telecom:'TE','Street Lighting':'SL','Medium Voltage':'MV'}[network];
  assert.equal(details.name,'04_'+p.parcel+'_ARX_ESU_'+net+'_Test_R01');
  assert.equal(workflowChoice([w],p,sender,details.discipline).suggested,w.id);
  for(const [i,path] of p.paths.entries()){
   assert.deepEqual(path.slice(3),['4.'+(i+1)+'.2.10_Utilities',p.area,network,'R01']);
   assert.ok(verifiedRevision(p,path,i));assert.ok(!verifiedRevision(p,path,1-i));
   assert.ok(!verifiedRevision(p,path.filter(n=>n!==network),i));
   const other=path.slice();other[4]=p.area==='Mainland'?'Island':'Mainland';
   assert.ok(!verifiedRevision(p,other,i));
   const existing=path.slice();existing[4]=existing[4].toUpperCase();
   const service={route:async(actual,aliases,create)=>{assert.ok(create);return {id:'revision',actual}},
    typeFolder:async(parent,name,create)=>{assert.ok(create);return {id:'type',name}}};
   const route={actual:existing,missing:existing.slice(5),types:{Drawings:{name:'Drawings'}}};
   assert.equal((await ensureReviewFolders(service,p,i,route)).types.Drawings,'type');
   await assert.rejects(ensureReviewFolders(service,p,i,{...route,actual:other}),/Unverified/);
  }
 }
});
test('only approved network names are allowed and one review cannot silently mix utilities',()=>{
 const a=make('STORMWATER NETWORK'),b=make('POTABLE WATER NETWORK','WUT','Island','000124');
 assert.throws(()=>packagePlan([a,b],[file(a),file(b)]),/Separate the utilities/);
 assert.throws(()=>plan([a],'ICT'),/identifies Storm Water/);
 const other=make('General Notes');
 assert.throws(()=>plan([other],'../DC1'),e=>e.utilities.includes('Storm Water')&&!e.utilities.includes('ICT'));
 assert.equal(plan([other],'Potable Water').utility,'Potable Water');
 assert.throws(()=>plan([a,{...a,description:'Feeding Water Network'}]),e=>e.utilities.length===2);
 assert.throws(()=>plan([{...a,name:a.name.replace('-42-','-43-')}]),/Invalid utility stage/);
});
test('wrapped TIDP sequence matches its filename, while ambiguous numbers stay flagged',()=>{
 const e=make('FIRE FIGHTING NETWORK','WUT','Island','\r\n000300');
 assert.equal(fileChecks([e],[file(e)])[0].issue,'');
 assert.equal(plan([e]).utility,'Fire Fighting');
 assert.equal(fileChecks([e,e],[file(e)])[0].issue,'Multiple MIDP entries');
});
test('mixed ESU preview uses utility revision for the ACC copy and keeps type subfolders',async()=>{
 const e=make('ICT NETWORK - COVER SHEET','DRT'),model={...e,name:e.name.replace('DU631-DWG-XX-000123','BM017-BNM-XX-900001'),formats:['.dwfx']};
 const env={readProject:async k=>k==='midp'?{entries:[e,model]}:{current:{reviews:[{status:'CLOSED'}]}}};
 const p=await prepare(env,{workflows:async()=>[w],workflow:async()=>w},{company:'ARX',description:'ICT',files:[file(e),{name:model.name+'-R01.dwfx',size:200}]},{});
 assert.equal(p.plan?.sortByDC,true,p.reason);assert.equal(p.workflow.name,w.name);
 assert.deepEqual(p.routes[1].actual.slice(4),['Island','ICT','R01']);
 assert.deepEqual(Object.keys(p.routes[1].types),['Drawings','Models']);
 const job={...p,workflow:w,target:'ict-revision',files:p.files.map(f=>({...f,target:f.type,version:f.name}))};
 assert.equal(reviewPayload(job).workflowOptions.copyFilesOptions.folderUrn,'ict-revision');
});
