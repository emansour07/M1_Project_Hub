import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { ReviewAPS } from '../review-pilot-aps.mjs';
import { stageFile, checkDecision, prepare } from '../review-pilot.mjs';

test('mixed preview does not need live folder access and signed-in preflight checks the revision root',async()=>{
 const entries=['AR000-DWG-XX-000001','BM010-BNM-XX-900001'].map((part,i)=>({
  name:'M1-102-SAP-CRA-42-'+part,scopeId:'Island-A48',discipline:'ARCH',formats:[i?'.rvt':'.pdf']
 }));
 const env={readProject:async k=>k==='midp'?{entries}:{current:{reviews:[{status:'CLOSED'}]}}};
 const p={company:'ARX',description:'Preview',files:entries.map(e=>({name:e.name+'-R00'+e.formats[0],size:100}))};
 const workflow={id:'a',name:'ARX_ARCH_REVIEW',status:'ACTIVE',steps:[],copyFilesOptions:{enabled:true,allowOverride:true}};
 const a={workflows:async()=>[workflow],workflow:async()=>workflow};
 const preview=await prepare(env,a,p,{});
 assert.equal(preview.plan?.sortByDC,true,preview.reason);assert.deepEqual(preview.plan.issues,[]);
 Object.assign(a,{route:async parts=>({actual:parts,id:parts[1],missing:[]}),typeFolder:async()=>null,
  contents:async id=>id.startsWith('4.2')?[{name:p.files[0].name}]:[],
  managers:async()=>['a','b'].map(key=>({key,options:[{email:key+'@example.test'}]}))});
 const checked=await prepare(env,a,p);
 assert.match(checked.plan.issues[0],/4.2 revision folder/);
});
import { workflowChoice } from '../review-routing.mjs';
import { reviewPayload } from '../review-pilot-core.mjs';

test('normal mixed workflow sorts exact receipts from the revision folder and leaves other files alone',async()=>{
 const files=['Drawings','Models','Reports'].map((type,i)=>({type,target:'revision/'+type,name:type+'-file',version:'v'+i}));
 const j={workflow:{id:'normal',copyFilesOptions:{enabled:true,allowOverride:true}},target:'revision',plan:{sortByDC:true},files,recipients:[],state:'review'};
 const post=reviewPayload(j);
 assert.equal(post.workflowId,'normal');assert.equal(post.workflowOptions.copyFilesOptions.folderUrn,j.target);
 assert.equal(post.fileVersions.length,3);
 const actual=['4.0_Review','4.2_Approved_Review','RIBA4','Architecture','CRA','R00'];
 j.plan.revision='R00';j.routes=[null,{actual,types:Object.fromEntries(files.map(f=>[f.type,{}]))}];
 const folders=files.map(f=>({type:'folders',name:f.type,id:f.target}));
 const root=[...folders,{name:'unrelated.pdf',version:'other'},...files.map(f=>({name:f.name,version:'copy-'+f.version}))];
 const moved=new Map();let count=0;
 const a={review:async()=>({status:'CLOSED',approvedAt:'2026-12-20'}),
  route:async()=>({actual,id:j.target}),
  versions:async()=>files.map((f,i)=>({urn:f.version,approveStatus:{value:'APPROVED'},copiedFileVersionUrn:i<count?'copy-'+f.version:null})),
  contents:async folder=>folder===j.target?root:[...moved.values()].filter(x=>x.target===folder),
  moveApproved:async(item,from,target,receipt,name)=>{
   assert.equal(from,j.target);assert.equal(receipt,item.version);assert.equal(item.name,name);
   assert.equal(target,'revision/'+name.split('-')[0]);assert.ok(!moved.has(name));
   root.splice(root.indexOf(item),1);moved.set(name,{...item,target});
  },copy:()=>assert.fail('No duplicate copy')};
 await checkDecision(j,a,()=>{});assert.equal(moved.size,0);assert.equal(j.state,'review');
 count=2;await checkDecision(j,a,()=>{});assert.deepEqual(j.missingCopies,['Reports-file']);
 count=3;await checkDecision(j,a,()=>{});assert.equal(j.state,'approved');
 assert.equal(moved.size,3);assert.equal(root.at(-1).name,'unrelated.pdf');
 j.workflow.copyFilesOptions={enabled:true,allowOverride:false,folderUrn:'wrong'};
 assert.throws(()=>reviewPayload(j),/locked/);
});
test('move requires the exact new 4.2 copy and a confirmed final parent, with no overwrite or deletion',async()=>{
 for(const mode of ['ok','wrong tip','collision','not moved','already removed','previous versions']){
  const api=new ReviewAPS({}),version='urn:test?version='+(mode==='previous versions'?2:1);
  const item={id:'lineage',name:'plan.pdf',version,type:'items'};
  let folder='revision',writes=0;
  api.findFile=async()=>mode==='collision'?{}:null;
  api.call=async(path,method,body)=>{
   assert.ok(path.endsWith('/items/lineage'));
   if(method){
    assert.equal(method,'PATCH');writes++;
    assert.deepEqual(body.data.relationships.parent.data,{type:'folders',id:'Drawings'});
    if(mode==='ok')folder='Drawings';
    return {};
   }
   return {data:{id:item.id,type:'items',attributes:{displayName:item.name,hidden:mode==='already removed'},
    relationships:{tip:{data:{id:mode==='wrong tip'?'changed':version}},parent:{data:{id:folder}}}}};
  };
  const act=()=>api.moveApproved(item,'revision','Drawings',version,item.name);
  if(mode==='ok')await act();else await assert.rejects(act());
  assert.equal(writes,['ok','not moved'].includes(mode)?1:0);
 }
});
test('mixed and single packages use the same regular workflow and preserve manual selection',()=>{
 const active=['ARX_ARCH_REVIEW','ARX_ARCH_REVIEW_MIXED','ARX_STR_REVIEW','ATM_ARCH_REVIEW'].map(name=>({name,id:name,status:'ACTIVE'}));
 const choose=(types,discipline='ARC',company='ARX',workflow)=>workflowChoice(active,{documents:types.map(type=>({type}))},{company,workflow},discipline);
 assert.equal(choose(['Models','Drawings','Reports']).id,'ARX_ARCH_REVIEW');
 assert.equal(choose(['Models','Drawings'],'ARC','ARX','ARX_STR_REVIEW').id,'ARX_STR_REVIEW');
 assert.ok(choose(['Models','Drawings'],'ARC','ARX','ARX_ARCH_REVIEW_MIXED').invalid);
 assert.equal(choose(['Models','Models']).id,'ARX_ARCH_REVIEW');
 assert.equal(choose(['Drawings','Models'],'STR').id,'ARX_STR_REVIEW');
 assert.equal(choose(['Drawings','Models'],'ARC','ATM').id,'ATM_ARCH_REVIEW');
 assert.ok(choose(['Models'],'ARC','ARX','ARX_ARCH_REVIEW_MIXED').invalid);
});
test('mixed handover verifies the hierarchy before copying, then resumes without overwriting or duplicating',async()=>{
 const path=['4.0_Review','4.2_Approved_Review','RIBA4','Architecture','CRA','R00'];
 const types=['Drawings','Models','Reports'];
 const files=Array.from({length:7},(_,i)=>({type:types[i%3],version:'v'+i,name:'file'+i,target:'revision/'+types[i%3]}));
 const j={state:'review',files,target:'revision',workflow:{copyFilesOptions:{enabled:false}},plan:{revision:'R00',aliases:[]},
  routes:[null,{actual:path,types:Object.fromEntries(types.map(t=>[t,{}]))}],recipients:[]};
 const copies=[];
 let moved=true;
 const a={review:async()=>({status:'CLOSED',approvedAt:'2026-12-20'}),versions:async()=>files.map(f=>({urn:f.version,approveStatus:{value:'APPROVED'}})),
  contents:async id=>copies.filter(c=>c.target===id),route:async()=>({id:'revision',actual:path}),
  typeFolder:async(id,t)=>({id:moved&&t==='Reports'?'elsewhere':id+'/'+t}),
  copy:async(target,source,name)=>{const entry={target,source,version:'new-'+source,name};copies.push(entry);return entry}};
 const run=()=>checkDecision(j,a,()=>{});
 await assert.rejects(run(),/Reports folder changed/);
 assert.equal(copies.length,0);
 moved=false;
 copies.push({...files[6],version:'conflict'});
 await assert.rejects(run(),/Destination has changed/);
 assert.equal(copies.length,1);copies.pop();
 await run();assert.equal(copies.length,5);assert.equal(j.state,'review');
 await run();assert.equal(j.state,'approved');assert.deepEqual(j.missingCopies,[]);
 await run();assert.deepEqual(copies.map(c=>[c.target,c.source]),files.map(f=>[f.target,f.version]));
});

const html=readFileSync(new URL('../cloudflare/review-pilot.html',import.meta.url),'utf8');
const code=html.slice(html.indexOf('let localFiles='),html.indexOf('function removeControl('));
function directory(...batches){
 return {isDirectory:true,createReader:()=>({readEntries:ok=>ok(batches.shift()||[])})};
}
const item=(name,path)=>({isFile:true,fullPath:path+'/'+name,file:ok=>ok({name,size:100})});
test('local folder drop reads nested and loose files in all batches and keeps paths local',async()=>{
 assert.match(html,/webkitdirectory id="folderPicker"/);
 const {readDrop,localPaths}=new Script(code+';({readDrop,localPaths})').runInNewContext({});
 const files=await readDrop([directory([directory([item('M.rvt','/Package/Models')])],[item('D.pdf','/Package')]),item('R.pdf','')]);
 assert.equal(files.map(f=>f.name).join(','),'M.rvt,D.pdf,R.pdf');
 assert.equal(localPaths.get(files[0]),'Package/Models/M.rvt');
 assert.ok(!JSON.stringify(files).includes('Package'));
 await assert.rejects(readDrop([directory()]),/no files/);
 await assert.rejects(readDrop([item('file',''),null]),/Could not read/);
 await assert.rejects(readDrop(Array.from({length:101},(_,i)=>item(String(i),''))),/100 files/);
});
test('ACC revision link reuses sorted files while a loose source copies only to the intended 4.1 type folders',async()=>{
 const a=new ReviewAPS({});
 const files=['Drawings','Models','Reports'].map((name,i)=>({id:'id'+i,name:name+'.file',version:'v'+i,type:'items'}));
 const folders=files.map(f=>({id:'4.1/'+f.name.split('.')[0],name:f.name.split('.')[0],type:'folders'}));
 a.sourceContents=async id=>id==='R00'?folders:id==='loose'?files:[files[folders.findIndex(f=>f.id===id)]];
 const copies=[];
 const writer={copy:async(...values)=>{copies.push(values);return {version:'new'}}};
 for(const source of ['R00','loose']){
  const rows=await a.inputs(source);
  assert.equal(rows.length,3);
  for(const [i,row] of rows.entries()){
   row.source=folders[i].id;
   const staged=await stageFile(a,{},row,writer);
   assert.equal(staged.version,source==='R00'?files[i].version:'new');
  }
  assert.equal(copies.length,source==='R00'?0:3);
 }
 assert.deepEqual(copies,files.map((f,i)=>[folders[i].id,f.version,f.name]));
});
