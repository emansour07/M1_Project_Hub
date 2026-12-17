import test from 'node:test';
import assert from 'node:assert/strict';
import {accountClient} from '../review-preview.mjs';
import {packageRoute} from '../review-pilot.mjs';
import {ReviewAPS,accLink} from '../review-pilot-aps.mjs';
import {folderInfo,reviewDetails,workflowChoice} from '../review-routing.mjs';
const active=['ARX_ARCH_REVIEW','ATM_STR_REVIEW','ATM_STR_REPORT_REVIEW','ARX_MEP_REVIEW','MARINE_REVIEW','RFI_REVIEW'].map(name=>({name,id:name,status:'ACTIVE'}));
test('review names use package stage, company and actual destination discipline',()=>{
 const plan={paths:[['root','4.1','stage','4.1.2.1_Architecture']],documents:[{type:'Drawings'}]};
 const p={company:'ARX',description:'  Control   rooms '};
 for(const [stage,expected] of [['32',3],['42',4],['05',5]]){
  plan.stage=stage;assert.equal(reviewDetails(plan,p).name,'ARX_RIBA'+expected+'_ARC_Control rooms');
 }
 assert.deepEqual(folderInfo(['4.1.2_RIBA_4_Technical_Design','4.1.2.2_Structure','CRA','R00','Drawings']),{stage:'4',discipline:'STR',revision:'R00'});
 assert.throws(()=>reviewDetails(plan,p,{discipline:'STR'}),/source folder/);
 assert.throws(()=>reviewDetails(plan,{...p,company:'SAP'}),/ARX/);
 assert.equal(workflowChoice(active,plan,p,'ARC').id,'ARX_ARCH_REVIEW');
 assert.equal(workflowChoice(active,plan,p,'ELE').id,'ARX_MEP_REVIEW');
 assert.equal(workflowChoice(active,{documents:[{type:'Reports'}]},{company:'ATM'},'STR').id,'ATM_STR_REPORT_REVIEW');
 assert.equal(workflowChoice(active,plan,{company:'ATM'},'STR').id,'ATM_STR_REVIEW');
 const selected=workflowChoice(active,plan,{...p,workflow:'ARX_MEP_REVIEW'},'ARC');
 assert.equal(selected.id,'ARX_MEP_REVIEW');
 assert.equal(selected.suggested,'ARX_ARCH_REVIEW');
 for(const workflow of ['RFI_REVIEW','ATM_STR_REVIEW','nonexistent']){
  assert.equal(workflowChoice(active,plan,{...p,workflow},'ARC').invalid,true);
 }
 const unknown=workflowChoice(active,plan,p,'EWK');
 assert.ok(unknown.options.length>0&&!unknown.options.some(w=>w.name.startsWith('ATM')||w.name.includes('RFI')));
});
test('delegated APS client has no app token fallback, even on expiry',async()=>{
 const s={id:'tester',token:'delegated',expires:Date.now()+10000};
 const client=accountClient(s);
 client.transport=async(url,opts)=>{
  assert.equal(opts.headers.Authorization,'Bearer delegated');
  assert.match(url,/\/reviews$/);return Response.json({id:'abc'});
 };
 assert.equal((await client.createReview({})).id,'abc');
 s.expires=0;
 await assert.rejects(client.createReview({}),/expired/);
});
test('403 diagnostics distinguish ACC file copy from review creation and keep internal errors private',async()=>{
 const client=accountClient({id:'sender',token:'delegated',expires:Date.now()+10000});
 client.transport=async()=>new Response('internal response',{status:403,headers:{'x-request-id':'sample-1234'}});
 for(const [path,action] of [['/items?copyFrom=test','copying a linked file in ACC'],['/reviews','starting the ACC review']]){
  await assert.rejects(client.call(path,'POST',{}),e=>e.status===403&&e.operation===action&&e.reference==='sample-1234'&&!e.message.includes('internal'));
 }
});
test('only the sender sees the verified recovery folder and an incomplete copy stays reserved',async()=>{
 const folder='urn:adsk.wipemea:fs.folder:co.recovered';
 const job={state:'attention',actor:'sender',files:[{source:folder}],name:'ARX_RIBA4_ARC_Cover',notes:'Cover',plan:{revision:'R00'},workflow:{name:'ARX_ARCH_REVIEW'},transferCheck:{phase:'verified',verified:1}};
 const env={SQL:{exec:()=>({toArray:()=>[{state:job.state,body:JSON.stringify(job)}]})}};
 const status=async id=>(await packageRoute(env,new Request('https://example.test/api/review-preview/status'),{id})).json();
 const result=await status('sender');
 assert.equal(result.job,null);
 assert.equal(result.ready.link,accLink(folder));
 assert.equal((await status('another')).ready,undefined);
 job.transferCheck.phase='copying';
 assert.equal((await status('another')).reserved,true);
 assert.equal((await status('sender')).ready,undefined);
});
for(const inPlace of [false,true])test('live pilot binds confirmation and submits once · '+(inPlace?'4.1 link with MIDP warning':'copy from source'),async t=>{
 let saved;
 const attempts=[];
 const sql={exec(q,...a){
  const rows=[];
  if(q.startsWith('SELECT')&&saved)rows.push(saved);
  if(q.startsWith('INSERT INTO operations')){
   if(a[1]==='reviewPilotAttempt')attempts.push(JSON.parse(a[4]));
   else saved={body:a[4],state:a[2]};
  }
  if(q.startsWith('UPDATE operations')&&saved.state===a[3]){saved.state=a[0];rows.push({id:a[2]})}
  return {toArray:()=>rows};
 }};
 const n='M1-102-SAP-USA-42-AR000-DWG-XX-000001';
 const formats=inPlace?['.pdf','.dwg']:['.pdf'];
 const env={SQL:sql,readProject:async key=>key==='midp'?{entries:[{name:n,scopeId:'Island-A33',discipline:'ARCH',formats}]}:{current:{reviews:[{status:'CLOSED'}]}}};
 const link=accLink('urn:adsk.wipemea:fs.folder:co.test');
 const p={company:'ARX',description:'Cover',link,name:'Ignore manual name',workflow:'ARX_MEP_REVIEW'};
 const w={...active[3],steps:[{name:'Approver'}],copyFilesOptions:{enabled:false}};
 t.mock.method(ReviewAPS.prototype,'workflows',async()=>active);
 t.mock.method(ReviewAPS.prototype,'workflow',async id=>({...w,...active.find(item=>item.id===id)}));
 const sends=[],created=[],ready=new Set();
 let copied=false;
 t.mock.method(ReviewAPS.prototype,'route',async function(parts,aliases,create,expected){
  assert.ok(this.scopes.includes('data:create'));
  assert.equal(create,true);
  assert.deepEqual(expected.missing,parts.slice(4));
  return {id:parts[1],actual:parts};
 });
 t.mock.method(ReviewAPS.prototype,'typeFolder',async function(dir,type,create){
  assert.equal(create,true);assert.equal(type,'Drawings');
  ready.add(dir);created.push(dir);
  return {id:dir+'/'+type,name:type};
 });
 t.mock.method(ReviewAPS.prototype,'managers',async()=>['k','d'].map(key=>({key,options:[{email:key+'@example.test'}]})));
 const client=()=>({
  workflows:async()=>assert.fail('member cannot list workflows'),workflow:async()=>assert.fail('member cannot read workflow definitions'),
  sourceInfo:async()=>({discipline:'ARC',revision:'R00',inReview:inPlace}),
  inputs:async()=>[{name:n+'.pdf',sourceId:'abc',sourceVersion:'v1',sourceFolder:inPlace?'4.1_Issued_For_Review/Drawings':'source'}],
  route:async (parts,aliases,create)=>{
   assert.ok(!create,'sender must not create folders');
   const exists=inPlace||ready.has(parts[1]);
   return {actual:parts,id:exists?parts[1]:null,missing:exists?[]:parts.slice(4)};
  },
  typeFolder:async (dir,type,create)=>{assert.ok(!create);return dir?{id:dir+'/'+type,name:type}:null},
  contents:async id=>id==='source'||(inPlace||copied)&&id.startsWith('4.1')?[{id:'abc',name:n+'.pdf',version:copied?'v2':'v1'}]:[],
  tip:async()=>({id:'v1'}),copy:async()=>{assert.equal(inPlace,false);copied=true;return {item:'copy',version:'v2'}},
  createReview:async data=>{sends.push(data);return {id:'review',sequenceId:1}}
 });
 const actor={id:'u',email:'tester@example.test',client};
 const submit=(op,data,user=actor)=>packageRoute(env,new Request('https://example.test/api/review-preview/'+op,{method:'POST',headers:{Origin:'https://example.test'},body:JSON.stringify(data)}),user);
 if(inPlace)saved={state:'attention',body:JSON.stringify({files:[{sourceId:'old'}],actor:'previous',message:'Autodesk did not confirm the operation (403).'})};
 const preview=await(await submit('preview',p)).json();
 assert.equal(preview.name,'ARX_RIBA4_ARC_Cover');assert.ok(preview.signature);assert.equal(created.length,0);
 assert.equal(preview.suggested,'ARX_ARCH_REVIEW');
 assert.equal(preview.selected,w.id);
 assert.ok(preview.options.some(item=>item.id===w.id));
 const confirm={...p,confirm:true,signature:preview.signature};
 if(inPlace){
  assert.equal(preview.files[0].inPlace,true);
  assert.match(preview.plan.warnings[0].issue,/DWG/);
  assert.equal((await submit('begin',confirm)).status,409);
  assert.equal((await submit('begin',{...confirm,acknowledgeWarnings:'old'})).status,409);
  confirm.acknowledgeWarnings=preview.signature;
  formats.push('.dwfx');
  assert.equal((await submit('begin',confirm)).status,400);
  formats.pop();
  assert.equal(created.length,0);
 }
 assert.equal((await submit('begin',{...confirm,workflow:'ARX_ARCH_REVIEW'})).status,400);
 assert.equal((await submit('begin',{...confirm,description:'Changed'})).status,400);
 assert.equal((await submit('begin',confirm,{...actor,id:'another'})).status,400);
 assert.equal((await submit('begin',confirm)).status,200);
 assert.deepEqual(created,inPlace?[]:['4.1_Issued_For_Review','4.2_Approved_Review']);
 if(inPlace)assert.equal(attempts[0].actor,'previous');
 const query='?signature='+preview.signature;
 assert.equal((await submit('stage'+query,{}, {...actor,id:'other'})).status,409);
 assert.equal((await submit('stage'+query,{})).status,200);
 assert.equal((await submit('submit'+query,{})).status,200);
 assert.equal((await submit('submit'+query,{})).status,400);
 assert.equal(sends.length,1);
 assert.deepEqual(sends[0],{name:'ARX_RIBA4_ARC_Cover',notes:'Cover',workflowId:w.id,fileVersions:[{urn:inPlace?'v1':'v2'}]});
});
