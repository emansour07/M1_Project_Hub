import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {ReviewAPS} from '../review-pilot-aps.mjs';
import {packageRoute,checkDecision,pilotTick} from '../review-pilot.mjs';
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
 const enablePilot=()=>Object.assign(env,{M1_DAS_PILOT:'enabled',M1_DAS_EMAIL:actor.email,M1_DAS_REVIEW:{fetch:()=>assert.fail('no new review during reset')}});
 return {job,store,call,status,old,review,contents,reviews,enablePilot,env};
}
test('team mode isolates simultaneous senders, checks and history while preserving existing jobs',async t=>{
 const {call,store,env,status,job,enablePilot}=setup(t);
 enablePilot();env.M1_TEAM_REVIEWS='enabled';
 const other={id:'new-user',email:'other@example.test',name:'Second member'};
 const get=async()=> (await call('status',null,other)).json();
 assert.equal((await status()).ready.direct,true);
 const empty=await get();
 assert.equal(empty.personalPilot,true);assert.equal(empty.job,null);assert.equal(empty.ready,undefined);assert.ok(!empty.reserved);
 assert.equal((await call('edit-package',{attempt:job.created},other)).status,409);
 const second={...job,id:'review-member-v1:new-user',actor:other.id,email:other.email,name:'ARX_RIBA4_ARC_New',created:999};
 store.put(second);
 assert.equal((await get()).ready.direct,true);
 assert.equal((await get()).ready.name,second.name);
 assert.equal((await status()).ready.name,job.name);
 assert.equal((await call('edit-package',{attempt:999},other)).status,200);
 assert.equal((await get()).draft.description,job.notes);
 assert.equal((await status()).ready.name,job.name);
 const tracked={...second,state:'review',reviewId:'new-review',number:325};
 store.put(tracked);store.put({...job,state:'review',reviewId:'first-review',number:321});
 const seen=[];ReviewAPS.prototype.review.mock.mockImplementation(async id=>{seen.push(id);return {status:'OPEN'}});
 await call('check',{},other);assert.deepEqual(seen,['new-review']);
 const next=(await get()).next;
 assert.equal((await call('new-package',{...next,confirm:true},other)).status,200);
 assert.deepEqual((await get()).earlier.map(h=>h.number),[325]);assert.deepEqual((await status()).earlier,[]);
 const prior=(await get()).earlier[0];
 assert.equal((await call('check-previous',{id:prior.id})).status,404);
 store.put({...store.get(prior.id),checked:1});seen.length=0;
 await pilotTick(env);assert.deepEqual(seen.sort(),['first-review','new-review']);
});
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
 assert.equal(preview.name,'04_102_ARX_CRA_ARC_Changed_R00',preview.reason||preview.error);
 assert.equal(preview.files.length,4);assert.ok(preview.files.every(f=>f.inPlace));
 const keep=preview.files.slice(1).map(f=>f.sourceVersion);
 const reduced=await (await call('preview',{...p,sourceVersions:keep})).json();
 assert.deepEqual(reduced.files.map(f=>f.sourceVersion),keep);
 assert.notEqual(reduced.signature,preview.signature);
 for(const sourceVersions of [[],['not-a-version'],[keep[0],keep[0]]]){
  assert.equal((await call('preview',{...p,sourceVersions})).ok,false);
 }
 assert.deepEqual(preview.plan.issues,[]);
 reviews.push({...reviews[0],id:'170',autodeskId:'other'});
 const conflict=await (await call('preview',p)).json();
 assert.deepEqual(conflict.plan.issues,[]);
 assert.match(conflict.plan.warnings.find(w=>w.rule==='open-review').issue,/#170/);
 assert.equal(conflict.plan.warnings.filter(w=>w.rule==='open-review').length,1);
 assert.ok(conflict.signature);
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
test('approved review 172 keeps checking 4.2 independently of the next package',async t=>{
 const {job,store,call,status,review,reviews,enablePilot,env}=setup(t);
 enablePilot();
 reviews.length=0;reviews.push({status:'CLOSED'});
 Object.assign(review,{status:'CLOSED',approvedAt:new Date().toISOString(),sequenceId:172,id:'r172'});
 const prior={...job,recipients:['a@example.test','b@example.test'],state:'review',reviewId:'r172',number:172,workflow:{...workflow,copyFilesOptions:{enabled:true}}};
 store.put(prior);
 t.mock.method(ReviewAPS.prototype,'versions',async()=>job.files.map(f=>({urn:f.version,approveStatus:{value:'APPROVED'}})));
 let found=1;
 t.mock.method(ReviewAPS.prototype,'contents',async()=>job.files.slice(0,found));
 t.mock.method(ReviewAPS.prototype,'copy',async()=>assert.fail('ACC handles its own copies'));
 const checked=await (await call('check',{})).json();
 assert.equal(checked.job.approved,true);
 assert.equal(checked.job.missing.length,3);
 assert.equal(checked.next.action,'next');
 const request={...checked.next,confirm:true};
 assert.equal((await call('new-package',request)).status,200);
 assert.equal((await call('new-package',request)).status,409);
 const fresh=await status();
 assert.equal(fresh.earlier[0].number,172);
 assert.equal(fresh.job,null);
 assert.ok(fresh.freshId);
 assert.equal((await call('check-previous',{id:key})).status,404);
 const sourceLink='https://acc.autodesk.eu/docs/files/projects/e80ed581-2f73-4b70-a8d1-f100b9b95f4d?folderUrn='+encodeURIComponent(source);
 const p={company:'ARX',workflow:'a',description:'Next',link:sourceLink,freshId:fresh.freshId};
 assert.equal((await call('preview',{...p,freshId:'stale'})).ok,false);
 const local={...p,link:'',files:[{name:doc.replace('900001','900002')+'-R00.ifc',size:12}]};
 const guide=await (await call('preview',local)).json();
 assert.equal(guide.needsDestination,true);
 assert.equal(guide.guide.assets[0].id,'Island-A48');
 local.destination='Island-A48/42/ARCH';
 const preview=await (await call('preview',local)).json();
 assert.ok(preview.signature,preview.reason||preview.error);
 assert.ok(preview.plan.warnings.some(w=>w.rule==='model'));
 assert.ok(preview.plan.warnings.some(w=>w.rule==='federation'));
 assert.equal((await call('begin',{...local,confirm:true,signature:preview.signature})).status,409);
 const record=store.get(fresh.earlier[0].id);
 assert.equal(record.directAuth,undefined);
 found=4;store.put({...record,checked:1});
 await pilotTick(env);
 const after=await status();
 assert.equal(after.earlier[0].state,'approved');
 assert.deepEqual(after.earlier[0].missing,[]);
 assert.equal(after.freshId,fresh.freshId);
 assert.equal((await call('check-previous',{id:record.id})).status,200);
 const confirm={...local,confirm:true,signature:preview.signature,acknowledgeWarnings:preview.signature};
 t.mock.method(ReviewAPS.prototype,'activeSender',async()=>({id:'u'}));
 t.mock.method(ReviewAPS.prototype,'route',async actual=>({id:actual[1],actual}));
 t.mock.method(ReviewAPS.prototype,'typeFolder',async()=>({id:source}));
 t.mock.method(ReviewAPS.prototype,'folderActions',async()=>new Set(['VIEW','DOWNLOAD','PUBLISH']));
 const next=await call('begin',confirm);
 assert.equal(next.status,200,JSON.stringify(await next.json()));
 assert.equal(store.get(key).state,'staging');
 assert.equal(store.get(key).reviewId,undefined);
 assert.equal((await status()).earlier[0].number,172);
 assert.equal((await call('begin',confirm)).ok,false);
});
test('discard a staged or edited draft only as the pilot sender and invalidate old callbacks',async t=>{
 const {job,store,call,status,enablePilot}=setup(t);
 const discard={action:'discard',attempt:job.created,confirm:true};
 assert.equal((await call('new-package',discard)).status,403);
 enablePilot();
 assert.equal((await call('new-package',discard,{id:'other'})).status,409);
 for(const state of ['checking','busy']){
  store.put({...job,state});assert.equal((await call('new-package',discard)).status,409);
 }
 store.put({...job,directUncertain:true});assert.equal((await call('new-package',discard)).status,409);
 store.put(job);
 assert.equal((await call('edit-package',{attempt:job.created})).status,200);
 assert.equal((await call('new-package',discard)).status,409);
 const editing=await status();
 assert.equal((await call('new-package',{...editing.next,confirm:true})).status,200);
 assert.equal((await status()).earlier.length,0);
 assert.equal(store.get(key).directAuth,undefined);
 assert.equal((await call('cancel-edit',{editId:editing.next.editId})).status,409);
 store.put(job);
 assert.equal((await call('new-package',discard)).status,200);
 assert.ok((await status()).freshId);
 assert.equal(store.list('reviewPilotAttempt').length,2);
});
test('after ACC approval only missing versions are copied to the checked 4.2 folder, once',async t=>{
 const {job}=setup(t);
 const path=['4.0_Review','4.2_Approved_Review','RIBA 4','Architecture','CRA','R00'];
 const j={...job,number:172,reviewId:'r172',state:'review',recipients:[],routes:[{}, {actual:path}],
  workflow:{...workflow,copyFilesOptions:{enabled:true}}};
 const review={id:'r172',sequenceId:172,workflowId:workflow.id,status:'CLOSED',approvedAt:'2021-01-01T00:00:00Z'};
 const results=j.files.map(f=>({urn:f.version,approveStatus:{value:'APPROVED'}}));
 const inTarget=[{name:j.files[0].name,version:'native-v1'}];
 results[0].copiedFileVersionUrn='native-v1';
 const copies=[];
 const a={review:async()=>review,versions:async()=>results,contents:async folder=>folder===source?j.files:inTarget,
  route:async actual=>({id:j.target,actual}),typeFolder:async()=>({id:'approved'}),
  copy:async (folder,version,name)=>{
   assert.equal(folder,'approved');assert.ok(!inTarget.some(f=>f.name===name));
   copies.push(version);const item={name,version:'copy-'+version};inTarget.push(item);return item;
  }};
 const save=()=>{};
 const wrong={...a,typeFolder:async()=>({id:'wrong'})};
 await assert.rejects(checkDecision(structuredClone(j),wrong,save),/folder changed/);
 assert.equal(copies.length,0);
 const stale={...a,contents:async folder=>folder===source?[]:inTarget};
 await assert.rejects(checkDecision(structuredClone(j),stale,save),/4.1 version changed/);
 assert.equal(copies.length,0);
 await checkDecision(j,a,save);
 assert.equal(j.state,'approved');
 assert.deepEqual(copies,j.files.slice(1).map(f=>f.version));
 assert.deepEqual(j.missingCopies,[]);
 await checkDecision(j,a,save);
 assert.equal(copies.length,3);
});
test('ACC copy receipts in a deleted folder stop retries without resurrecting files or notifying DC',async t=>{
 const {job}=setup(t);
 const j={...job,number:172,state:'review',reviewId:'r172',workflow:{...workflow,copyFilesOptions:{enabled:true}}};
 const api=new ReviewAPS({});
 api.review=async()=>({id:'r172',sequenceId:172,status:'CLOSED',approvedAt:'2021-01-01'});
 api.versions=async()=>j.files.map(f=>({urn:f.version,approveStatus:{value:'APPROVED'},copiedFileVersionUrn:'copy-'+f.version}));
 api.contents=async()=>[];
 api.copy=async()=>assert.fail('no duplicate copies');
 api.call=async path=>{
  const id=path.split('/').pop();
  return path.includes('/versions/')?{data:{id,relationships:{item:{data:{id:'item-'+id}}}}}:
   {data:{id,attributes:{hidden:true},relationships:{parent:{data:{id:'approved'}}}}};
 };
 await checkDecision(j,api,()=>{});
 assert.equal(j.state,'removed');assert.match(j.message,/copied all 4/);
 assert.equal(j.notifications,undefined);
 assert.equal(j.missingCopies.length,4);
});
