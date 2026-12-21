import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {ReviewAPS} from '../review-pilot-aps.mjs';
import {packageRoute,checkDecision} from '../review-pilot.mjs';
import {OperationsStore} from '../operations.mjs';

const key='review-pilot-v1',origin='https://example.test';
const doc='M1-102-SAP-CRA-42-BM010-BNM-XX-900001';
const source='urn:adsk.wipemea:fs.folder:co.models';
const workflow={id:'a',name:'ARX_ARCH_REVIEW',status:'ACTIVE',steps:[{name:'Review'}],copyFilesOptions:{enabled:false}};
function setup(t){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 const SQL={exec(q,...args){const st=db.prepare(q),rows=/^SELECT|RETURNING/i.test(q)?st.all(...args):(st.run(...args),[]);return {toArray:()=>rows}}};
 const store=new OperationsStore(SQL);
 const files=['dwfx','ifc','nwc','rvt'].map(ext=>({name:doc+'-R00.'+ext,type:'Models',source,target:'approved',version:'v-'+ext}));
 const job={id:key,kind:'reviewPilot',created:101,state:'awaitingACC',workflow,actor:'u',email:'u@example.test',
  name:'ARX_RIBA4_ARC_sd',notes:'sd',signature:'old',plan:{revision:'R00',stage:'42',asset:'CRA',discipline:'ARCH'},
  source:'4.1',target:'4.2',files,directAuth:{verifier:'private'}};
 store.put(job);
 const contents=files.map(f=>({name:f.name,id:f.name,version:f.version}));
 contents.push({name:'unrelated.pdf',id:'other',version:'other'});
 const client=()=>({
  sourceInfo:async()=>({inReview:true,revision:'R00',discipline:'ARC'}),
  inputs:async()=>contents.map(f=>({name:f.name,sourceId:f.id,sourceVersion:f.version,sourceFolder:source})),
  route:async parts=>({actual:parts,id:parts[1],missing:[]}),
  typeFolder:async (id,type)=>({id:id.startsWith('4.1')?source:'approved',name:type}),
  contents:async id=>id===source?contents:[]
 });
 const actor={id:'u',email:job.email,client};
 const reviews=[{id:'169',autodeskId:'rev',status:'OPEN',files}];
 const env={SQL,readProject:async k=>k==='midp'?{entries:[{name:doc,discipline:'ARCH',scopeId:'Island-A48',formats:['.dwfx','.ifc','.nwc','.rvt']}]}:{current:{reviews}}};
 const call=(op,data,user=actor)=>packageRoute(env,new Request(origin+'/api/review-preview/'+op,data?{method:'POST',headers:{Origin:origin},body:JSON.stringify(data)}:{}),user);
 const status=async()=> (await call('status')).json();
 const old={...job,state:'attention',reviewId:'rev',number:169,message:'Review archived or void. No handover.'};
 const review={id:'rev',sequenceId:169,status:'VOID'};
 t.mock.method(ReviewAPS.prototype,'review',async()=>review);
 t.mock.method(ReviewAPS.prototype,'workflows',async()=>[workflow]);
 t.mock.method(ReviewAPS.prototype,'workflow',async()=>workflow);
 t.mock.method(ReviewAPS.prototype,'managers',async()=>['a','b'].map(key=>({key,options:[{email:key+'@example.test'}]})));
 return {job,store,call,status,old,review,contents,reviews};
}
test('editing retires outstanding confirmations and cancel restores the staged package',async t=>{
 const {job,store,call,status}=setup(t);
 const p={attempt:job.created};
 assert.equal((await status()).ready.editable,true);
 assert.equal((await call('edit-package',p,{id:'other'})).status,409);
 assert.equal((await call('edit-package',{attempt:102})).status,409);
 assert.equal((await call('edit-package',p)).status,200);
 const {draft}=await status();
 assert.equal(draft.description,'sd');
 assert.equal(store.get(key).directAuth,undefined);
 assert.equal((await call('link-review',{...p,number:169})).status,409);
 assert.equal((await call('cancel-edit',{editId:'stale'})).status,409);
 assert.equal((await call('cancel-edit',{editId:draft.editId})).status,200);
 assert.equal((await status()).ready.native,true);
 assert.equal(store.get(key).directAuth,undefined);
 assert.equal((await call('preview',{editId:draft.editId})).ok,false);
});
test('pending, uncertain, archived and mismatched review records cannot be reused',async t=>{
 const {job,store,call,status,old,review}=setup(t);
 for(const state of ['review','checking','busy','approved','complete','returned','attention']){
  store.put({...old,state});review.status='OPEN';review.archived=true;
  assert.equal((await status()).job.newDraft,undefined);
  assert.equal((await call('edit-package',{attempt:101})).status,409);
 }
 review.status='VOID';review.sequenceId=170;
 assert.equal((await call('edit-package',{attempt:101})).status,409);
 store.put({...job,directUncertain:true});
 assert.equal((await status()).ready.editable,false);
 assert.equal((await call('edit-package',{attempt:101})).status,409);
});
test('verified void makes a separate draft, pins selected 4.1 versions and archives the original on fresh confirmation',async t=>{
 const {old,store,status,call,contents,review,reviews}=setup(t);
 store.put(old);
 const {job}=await status();
 assert.equal(job.state,'voided');assert.equal(job.newDraft,101);
 review.status='OPEN';
 assert.equal((await call('edit-package',{attempt:101})).status,409);
 review.status='VOIDED';
 const {draft}=await (await call('edit-package',{attempt:101})).json();
 assert.equal(draft.number,169);assert.equal(draft.files.length,4);
 const p={editId:draft.editId,company:draft.company,description:'Changed',workflow:draft.workflowId,link:draft.link,selectedFiles:draft.files.map(f=>f.name)};
 const preview=await (await call('preview',p)).json();
 assert.equal(preview.name,'ARX_RIBA4_ARC_Changed',preview.reason||preview.error);
 assert.equal(preview.files.length,4);assert.ok(preview.files.every(f=>f.inPlace));
 assert.deepEqual(preview.plan.issues,[]);
 reviews.push({...reviews[0],id:'170',autodeskId:'other'});
 assert.match((await (await call('preview',p)).json()).plan.issues[0],/#170/);
 reviews.pop();
 assert.equal((await call('preview',{...p,selectedFiles:['unrelated.pdf']})).ok,false);
 assert.equal((await (await call('preview',{...p,selectedFiles:p.selectedFiles.slice(1)})).json()).files.length,3);
 const confirm={...p,signature:preview.signature,acknowledgeWarnings:preview.signature,confirm:true};
 assert.equal((await call('begin',{...confirm,signature:'old'})).ok,false);
 contents[0].version='changed';
 assert.equal((await call('begin',confirm)).ok,false);
 contents[0].version=old.files[0].version;
 const response=await call('begin',confirm);
 assert.equal(response.status,200,JSON.stringify(await response.json()));
 const history=store.get(key+'-history-'+draft.editId);
 assert.equal(history.number,169);assert.equal(history.state,'voided');assert.equal(history.notes,'sd');
 assert.equal(store.get(key).reviewId,undefined);
 assert.equal(store.get(key).state,'staging');
 assert.equal((await call('begin',confirm)).ok,false);
});
test('a void stops handover immediately',async t=>{
 const {job,review}=setup(t);
 const active={...job,state:'review',reviewId:'rev',number:169};
 await checkDecision(active,{review:async()=>review},()=>assert.fail('no transfer'));
 assert.equal(active.state,'voided');assert.equal(active.needsInitiator,false);
});
