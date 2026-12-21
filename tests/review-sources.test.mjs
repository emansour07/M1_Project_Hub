import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { ReviewAPS } from '../review-pilot-aps.mjs';
import { stageFile, checkDecision } from '../review-pilot.mjs';
import { workflowChoice } from '../review-routing.mjs';

test('suggest the pilot only for mixed Architecture reviews and preserve a manual choice',()=>{
 const active=['ARX_ARCH_REVIEW','ARX_ARCH_REVIEW_MIXED','ARX_STR_REVIEW','ATM_ARCH_REVIEW'].map(name=>({name,id:name,status:'ACTIVE'}));
 const choose=(types,discipline='ARC',company='ARX',workflow)=>workflowChoice(active,{documents:types.map(type=>({type}))},{company,workflow},discipline);
 assert.equal(choose(['Models','Drawings','Reports']).id,'ARX_ARCH_REVIEW_MIXED');
 assert.equal(choose(['Models','Drawings'],'ARC','ARX','ARX_ARCH_REVIEW').id,'ARX_ARCH_REVIEW');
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
