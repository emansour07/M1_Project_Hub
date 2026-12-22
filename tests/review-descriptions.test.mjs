import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stagedTitle} from '../review-pilot.mjs';
import {ReviewAPS} from '../review-pilot-aps.mjs';
import {packagePlan} from '../review-pilot-core.mjs';

const number='M1-102-SAP-USA-42-AR000-DWG-XX-000001',title='Elevation & section A – North';
const file={name:number+'-R00.pdf',item:'urn:123',source:'models',version:'v2'};
test('4.1 only uses the unique MIDP description for the file, including aliases and revisions',()=>{
 const row={name:number,scopeId:'Island-A33',discipline:'ARCH',formats:['.pdf'],description:title};
 const plan=packagePlan([row],[{name:file.name}],'R00');
 assert.equal(stagedTitle(plan,file.name),title);
 assert.equal(stagedTitle(plan,number.replace('-DWG-','-PDF-')+'-R01.pdf'),title);
 assert.equal(stagedTitle(plan,number.replace('AR000','AR001')+'.pdf'),'');
 assert.equal(stagedTitle({...plan,rfi:true},file.name),'');
 assert.equal(stagedTitle({...plan,documents:[...plan.documents,...plan.documents]},file.name),'');
 for(const blank of ['','—',' - ','\n',undefined,null]){
  assert.equal(stagedTitle({documents:[{number,title:blank}]},file.name),'');
 }
 const model='M1-102-SAP-CRA-42-BM010-BNM-XX-900001';
 for(const ext of ['rvt','ifc','nwc','dwfx']){
  const name=(ext==='rvt'?model.replace('BNM','BGM'):model)+'-R00.'+ext;
  assert.equal(stagedTitle({documents:[{number:model,title:'Model'}]},name),'Model');
 }
});
function mock(){
 const a=new ReviewAPS({},true);
 const item={id:file.item,type:'items',attributes:{displayName:file.name,extension:{data:{description:''}}},
  relationships:{tip:{data:{id:file.version}},parent:{data:{id:file.source}}}};
 const writes=[];
 a.call=async(path,method,data)=>{
  assert.ok(path.endsWith('/items/urn%3A123'));
  if(method==='PATCH'){
   writes.push(data);
   item.attributes.extension.data.description=data.data.attributes.extension.data.description;
  }
  return {data:structuredClone(item)};
 };
 return {a,item,writes};
}
test('only the Description is written and read back, repeated staging is idempotent',async()=>{
 const {a,writes}=mock();
 await a.describeStaged(file,title);
 await a.describeStaged(file,title);
 assert.deepEqual(writes,[{jsonapi:{version:'1.0'},data:{id:file.item,type:'items',attributes:{extension:{data:{description:title}}}}}]);
});
test('no change to moved, hidden, renamed, replaced or superseded items',async()=>{
 for(const change of [x=>x.relationships.parent.data.id='4.2',x=>x.attributes.hidden=true,x=>x.attributes.displayName='other',x=>x.id='other',x=>x.relationships.tip.data.id='v3']){
  const {a,item,writes}=mock();
  change(item);
  await assert.rejects(a.describeStaged(file,title),/changed/);
  assert.equal(writes.length,0);
 }
});
test('an unconfirmed write is flagged and a timeout after success is verified without replaying the PATCH',async()=>{
 const {a,writes}=mock(),call=a.call;
 a.call=async (path,method,data)=>method==='PATCH'?{}:call(path,method,data);
 await assert.rejects(a.describeStaged(file,title),/not confirmed/);
 a.call=async (path,method,data)=>{
  const r=await call(path,method,data);
  if(method==='PATCH')throw Error('timed out');
  return r;
 };
 await a.describeStaged(file,title);
 assert.equal(writes.length,1);
});
