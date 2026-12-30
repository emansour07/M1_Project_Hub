import test from 'node:test';
import assert from 'node:assert/strict';
import {accountClient} from '../review-preview.mjs';
import {packageRoute,verifyTransfers} from '../review-pilot.mjs';
import {ReviewAPS,accLink} from '../review-pilot-aps.mjs';
import {folderInfo,reviewDetails,workflowChoice} from '../review-routing.mjs';
const active=['ARX_ARCH_REVIEW','ATM_STR_REVIEW','ATM_STR_REPORT_REVIEW','ARX_MEP_REVIEW','MARINE_REVIEW','RFI_REVIEW'].map(name=>({name,id:name,status:'ACTIVE'}));
test('review names use package stage, company and actual destination discipline',()=>{
 const plan={asset:'USB',parcel:'102',revision:'R00',paths:[['root','4.1','stage','4.1.2.1_Architecture']],documents:[{type:'Drawings'}]};
 const p={company:'ARX',description:'  Control   rooms '};
 for(const [stage,expected] of [['22','02'],['32','03'],['42','04'],['05','05']]){
  plan.stage=stage;assert.equal(reviewDetails(plan,p).name,expected+'_102_ARX_USB_ARC_Control rooms_R00');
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
test('review errors distinguish initiator, application and file access without returning provider details',async()=>{
 const client=accountClient({id:'sender',token:'delegated',expires:Date.now()+10000});
 for(const [reason,category] of [['not an initiator','initiator'],['insufficient_scope','app'],['folder permissions','files'],['access denied',undefined]]){
  client.transport=async()=>Response.json({detail:reason+' private info'},{status:403});
  await assert.rejects(client.createReview({}),e=>e.status===403&&e.reviewAccess===category&&!JSON.stringify(e).includes('private info'));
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
test('only a verified M1 project admin inherits management rights without a discipline assignment',async()=>{
 const service=new ReviewAPS({});
 service.call=async()=>[];
 for(const member of [{accessLevels:{accountAdmin:true}},{accessLevels:{projectAdmin:'false'}},{roles:[{name:'Project Admin'}]}])
  assert.equal((await service.folderActions('folder',member)).size,0);
 assert.deepEqual(await service.folderActions('folder',{accessLevels:{projectAdmin:true}}),new Set(['VIEW','DOWNLOAD','PUBLISH']));
 service.call=async()=>{throw Error('ACC access denied')};
 await assert.rejects(service.folderActions('folder',{accessLevels:{projectAdmin:true}}),/access denied/);
});
test('file transfers require verified sender rights from the member, role or company and the exact 4.1 folder',async()=>{
 const a=new ReviewAPS({});
 a.activeSender=async()=>({id:'member',autodeskId:'u',companyId:'company',roles:[{id:'role'}]});
 const actual=['4.0_Review','4.1_Issued_For_Review','stage','discipline','CRA','R00'];
 a.route=async()=>({actual,id:'R00'});
 a.typeFolder=async()=>({id:'dest'});
 const j={source:'R00',actor:'u',plan:{aliases:[],revision:'R00'},routes:[{actual,types:{Models:{}}}]};
 const f={source:'dest',type:'Models',sourceId:'abc',sourceFolder:'original',sourceVersion:'v1'};
 const rights=[
  {subjectType:'ROLE',subjectId:'role',subjectStatus:'ACTIVE',inheritActions:['VIEW']},
  {subjectType:'USER',autodeskId:'u',subjectStatus:'ACTIVE',actions:['DOWNLOAD']},
  {subjectType:'COMPANY',subjectId:'company',subjectStatus:'ACTIVE',inheritActions:['PUBLISH']}
 ];
 a.call=async path=>path.includes('/original/')?[rights[0]]:rights;
 await verifyTransfers(a,j,[f]);
 await assert.rejects(verifyTransfers(a,{...j,routes:[{actual:actual.map(x=>x.replace('4.1_Issued_For_Review','4.2_Approved_Review'))}]},[f]),/Unverified/);
 await assert.rejects(verifyTransfers(a,j,[{...f,source:'elsewhere'}]),/changed/);
 rights[2].subjectStatus='INACTIVE';
 await assert.rejects(verifyTransfers(a,j,[f]),/upload access/);
 rights[2].subjectStatus='ACTIVE';rights[2].subjectId='other';
 await assert.rejects(verifyTransfers(a,j,[f]),/upload access/);
 rights[0].subjectId='other';
 await assert.rejects(verifyTransfers(a,j,[f]),/source folder/);
 a.activeSender=async()=>{throw Error('Inactive')};
 await assert.rejects(verifyTransfers(a,j,[f]),/Inactive/);
});
for(const mode of ['unlisted','copy','in place','local upload','denied','unknown'])test('team pilot hands off to ACC without starting a review · '+mode,async t=>{
 const unlisted=mode==='unlisted',inPlace=mode==='in place',local=mode==='local upload';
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
 const title='Architectural cover sheet';
 const otherReview={id:181,autodeskId:'other',status:'OPEN',name:'ARX_RIBA4_UTL_test 8',files:[{name:n+'.pdf'}]};
 const live={id:'other',sequenceId:181,status:'OPEN'};
 t.mock.method(ReviewAPS.prototype,'review',async()=>live);
 const env={SQL:sql,readProject:async key=>key==='midp'?{entries:[{name:unlisted?n.replace('000001','000099'):n,scopeId:'Island-A33',discipline:'ARCH',formats,description:title}]}:{current:{reviews:local?[otherReview]:[{status:'CLOSED'}]}}};
 const descriptions=[];
 t.mock.method(ReviewAPS.prototype,'describeStaged',async function(f,text){
  descriptions.push([f.item,f.version,f.source,text,this.scopes.includes('data:write')]);
 });
 const link=accLink('urn:adsk.wipemea:fs.folder:co.test');
 const p={company:'ARX',description:'Cover',link:local?'':link,files:local?[{name:n+'.pdf',size:3}]:[],revision:'R00',name:'Ignore manual name',workflow:'ARX_MEP_REVIEW'};
 const w={...active[3],steps:[{name:'Approver'}],copyFilesOptions:{enabled:false}};
 t.mock.method(ReviewAPS.prototype,'workflows',async()=>active);
 t.mock.method(ReviewAPS.prototype,'workflow',async id=>({...w,...active.find(item=>item.id===id)}));
 const sends=[],created=[],ready=new Set();
 let copied=false;
 t.mock.method(ReviewAPS.prototype,'route',async function(parts,aliases,create,expected){
  if(create){
   assert.ok(this.scopes.includes('data:create'));
   assert.deepEqual(expected.missing,parts.slice(4));
  }else assert.equal(parts[1],'4.1_Issued_For_Review');
  return {id:parts[1],actual:parts};
 });
 t.mock.method(ReviewAPS.prototype,'typeFolder',async function(dir,type,create){
  assert.equal(type,'Drawings');
  if(create){ready.add(dir);created.push(dir)}
  return {id:dir+'/'+type,name:type};
 });
 t.mock.method(ReviewAPS.prototype,'managers',async()=>['k','d'].map(key=>({key,options:[{email:key+'@example.test'}]})));
 t.mock.method(ReviewAPS.prototype,'activeSender',async id=>{assert.equal(id,'u');return {id}});
 t.mock.method(ReviewAPS.prototype,'folderActions',async()=>new Set(['VIEW','DOWNLOAD','PUBLISH']));
 t.mock.method(ReviewAPS.prototype,'copy',async function(dest,version){
  assert.ok(this.scopes.includes('data:create'));assert.ok(['unlisted','copy','denied','unknown'].includes(mode));assert.equal(version,'v1');
  assert.equal(dest,'4.1_Issued_For_Review/Drawings');copied=true;return {item:'copy',version:'v2'};
 });
 t.mock.method(ReviewAPS.prototype,'storage',async function(dest){assert.ok(this.scopes.includes('data:create'));assert.equal(dest,'4.1_Issued_For_Review/Drawings');return 'storage'});
 t.mock.method(ReviewAPS.prototype,'transfer',async()=>assert.fail('No local file bytes through Cloudflare'));
 t.mock.method(ReviewAPS.prototype,'directParts',async(s,first,count,key)=>{
  assert.equal(s,'storage');assert.equal(first,1);assert.equal(count,1);assert.equal(key,undefined);
  return {urls:['https://example.s3.amazonaws.com/test?partNumber=1&X-Amz-Signature=test'],uploadKey:'private-key'};
 });
 t.mock.method(ReviewAPS.prototype,'completeDirect',async(s,key,size)=>{
  assert.equal(s,'storage');assert.equal(key,'private-key');assert.equal(size,3);
 });
 t.mock.method(ReviewAPS.prototype,'findFile',async()=>null);
 t.mock.method(ReviewAPS.prototype,'commit',async()=>{copied=true;return {data:{id:'new'},included:[{type:'versions',id:'v2'}]}});
 t.mock.method(ReviewAPS.prototype,'createReview',async()=>assert.fail('service must never start a team review'));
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
  copy:async()=>assert.fail('project member should not need the copy endpoint'),
  createReview:async data=>{sends.push(data);assert.fail('member API must never start a review')}
 });
 const actor={id:'u',email:'tester@example.test',client};
 const submit=(op,data,user=actor)=>packageRoute(env,new Request('https://example.test/api/review-preview/'+op,{method:'POST',headers:{Origin:'https://example.test'},body:JSON.stringify(data)}),user);
 if(inPlace)saved={state:'attention',body:JSON.stringify({files:[{sourceId:'old'}],actor:'previous',message:'Autodesk did not confirm the operation (403).'})};
 if(unlisted){
  const start=await (await submit('preview',p)).json();
  assert.equal(start.needsDestination,true);
  assert.equal(start.guide.assets.length,1);
  assert.ok(start.guide.available['42'].some(v=>v.key==='ARCH'));
  p.destination=start.guide.assets[0].id+'/42/ARCH';
 }
 if(inPlace){
  const alt=await (await submit('preview',{...p,link:'',files:[{name:n+'.pdf',size:5}]})).json();
  assert.deepEqual(alt.reuse41.files,[{name:n+'.pdf',sourceVersion:'v1'}]);
  assert.match(alt.plan.issues[0],/already exist in 4.1/);
  assert.equal(copied,false);
  p.sourceVersions=alt.reuse41.files.map(f=>f.sourceVersion);
 }
 const preview=await(await submit('preview',p)).json();
 assert.equal(preview.name,'04_102_ARX_USA_ARC_Cover_R00');assert.ok(preview.signature);assert.equal(created.length,0);
 assert.equal(preview.suggested,'ARX_ARCH_REVIEW');
 assert.equal(preview.selected,w.id);
 assert.ok(preview.options.some(item=>item.id===w.id));
 const confirm={...p,confirm:true,signature:preview.signature};
 if(local){
  assert.deepEqual(preview.plan.issues,[]);
  assert.equal(preview.plan.warnings[0].rule,'open-review');
  assert.equal(preview.plan.warnings[0].reviewNumber,'181');
  assert.equal((await submit('begin',confirm)).status,409);
  confirm.acknowledgeWarnings=preview.signature;
  for(const status of ['VOID','CLOSED']){
   live.status=status;
   const closed=await (await submit('preview',p)).json();
   assert.deepEqual(closed.plan.warnings,[]);
   assert.notEqual(closed.signature,preview.signature);
  }
  live.status='OPEN';
 }
 if(unlisted){
  assert.equal(preview.plan.warnings[0].issue,'Not in the MIDP');
  assert.equal((await submit('begin',confirm)).status,409);
  confirm.acknowledgeWarnings=preview.signature;
 }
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
 assert.equal(descriptions.length,0);
 assert.equal(preview.files[0].midpTitle,unlisted?'':title);
 const query='?signature='+preview.signature;
 assert.equal((await submit('stage'+query,{}, {...actor,id:'other'})).status,409);
 if(local){
  const url='upload-urls'+query+'&index=0&first=1';
  assert.equal((await submit(url,{}, {...actor,id:'other'})).status,409);
  assert.equal((await submit('part'+query+'&index=0&part=1',{})).status,404);
  const response=await submit(url,{});
  assert.equal(response.status,200);
  const grant=await response.json();
  assert.deepEqual(Object.keys(grant).sort(),['chunkSize','urls']);
  assert.equal(grant.urls.length,1);assert.equal(copied,false);
  assert.ok(!saved.body.includes('X-Amz-Signature'));
  assert.equal((await submit('upload-finish'+query+'&index=0',{})).status,200);
  assert.ok(!saved.body.includes('private-key'));
 }
 else assert.equal((await submit('stage'+query,{})).status,200);
 assert.deepEqual(descriptions,unlisted?[]:[[inPlace?'abc':local?'new':'copy',inPlace?'v1':'v2','4.1_Issued_For_Review/Drawings',title,true]]);
 if(['denied','unknown'].includes(mode)){
  // Previously saved jobs have no new handoff flag. Recover only a confirmed denial.
  const old=JSON.parse(saved.body);
  old.state='attention';
  if(mode==='denied')old.failure='reviewDenied';
  saved={body:JSON.stringify(old),state:old.state};
 }else{
  const response=await submit((inPlace?'submit':'handoff')+query,{});
  assert.equal(response.status,200);
  assert.equal((await response.json()).job.state,'awaitingACC');
 }
 const status=async id=>(await packageRoute(env,new Request('https://example.test/api/review-preview/status'),{id})).json();
 const result=await status('u');
 assert.equal((await status('other')).reserved,true);
 assert.equal((await status('other')).ready,undefined);
 if(mode!=='unknown'){
   assert.equal(result.job,null);
   assert.equal(result.ready.native,true);
   assert.equal(result.ready.recap.files[0].name,n+'.pdf');
   assert.equal(result.ready.recap.files[0].staged,true);
   assert.equal(result.ready.recap.name,preview.name);
   assert.match(result.ready.recap.source,/4\.1_Issued_For_Review/);
   assert.match(result.ready.recap.target,/4\.2/);
   assert.equal(result.ready.recap.workflow,w.name);
   assert.deepEqual(Object.keys(result.ready.recap.files[0]).sort(),['descriptionStatus','name','staged','type']);
   assert.equal(result.ready.recap.files[0].descriptionStatus,unlisted?'skipped':'verified');
   assert.equal(result.ready.denied,mode==='denied');
   assert.deepEqual(result.ready.files,[n+'.pdf']);
   assert.equal(result.ready.name,preview.name);
   assert.equal(result.ready.link,accLink('4.1_Issued_For_Review/Drawings'));
   const linkReview={attempt:result.ready.attempt,number:88};
   const record={name:preview.name,sequenceId:88,id:'native',workflowId:w.id,createdAt:new Date(Date.now()+1000).toISOString(),createdBy:{autodeskId:'u'},status:'OPEN'};
   t.mock.method(ReviewAPS.prototype,'list',async path=>{assert.match(path,/sequenceId%5D=88/);return [{id:'partial',sequenceId:881},record]});
   t.mock.method(ReviewAPS.prototype,'review',async id=>{assert.equal(id,'native');return record});
   let urn='wrong';
   t.mock.method(ReviewAPS.prototype,'versions',async()=>[{urn}]);
   let enabled=true;
   t.mock.method(ReviewAPS.prototype,'call',async path=>{assert.ok(path.endsWith('/reviews/native/workflow'));return {copyFilesOptions:{enabled}}});
   assert.equal((await submit('link-review',linkReview,{...actor,id:'other'})).status,409);
   assert.equal((await submit('link-review',{...linkReview,attempt:4})).status,409);
   for(const [key,value] of Object.entries({name:'another',createdBy:{autodeskId:'other'},createdAt:'2020-01-01',status:'VOID',archived:true,workflowId:'elsewhere'})){
    const original=record[key];record[key]=value;
    assert.match((await (await submit('link-review',linkReview)).json()).error,/sender/);
    record[key]=original;
   }
   assert.match((await (await submit('link-review',linkReview)).json()).error,/versions/);
   urn=inPlace?'v1':'v2';
   assert.match((await (await submit('link-review',linkReview)).json()).error,/4.2/);
   enabled=false;
   const linked=await (await submit('link-review',linkReview)).json();
   assert.equal(linked.job.number,88);assert.equal(linked.job.state,'review');
   assert.equal((await submit('link-review',linkReview)).status,409);
 }else assert.equal(result.job.state,'attention');
 assert.equal((await submit('submit'+query,{})).status,400);
 assert.equal(sends.length,0);
});
test('team members navigate the M1 review tree with the service account but read their source and start reviews as themselves',async()=>{
 const seen=[];
 const nav=new ReviewAPS({});
 nav.token=async()=>'service';
 nav.transport=async(url,opts)=>{seen.push(['service',url,opts.method]);return Response.json({data:[{id:'f1',type:'folders',attributes:{name:'4.0_Review'}}]});};
 const client=accountClient({id:'sender',token:'delegated',expires:Date.now()+10000},{},nav);
 client.transport=async(url,opts)=>{
  assert.equal(opts.headers.Authorization,'Bearer delegated');
  seen.push(['sender',url,opts.method]);
  return url.endsWith('/reviews')?Response.json({id:'r1'}):Response.json({data:[{id:'i1',type:'items',attributes:{displayName:'A.pdf'},relationships:{tip:{data:{id:'v1'}}}}]});
 };
 assert.equal((await client.contents('urn:adsk.wipemea:fs.folder:co.root'))[0].name,'4.0_Review');
 assert.equal((await client.typeFolder('urn:adsk.wipemea:fs.folder:co.root','4.0_Review')).id,'f1');
 assert.equal((await client.inputs('urn:adsk.wipemea:fs.folder:co.source'))[0].sourceVersion,'v1');
 assert.equal((await client.createReview({})).id,'r1');
 assert.deepEqual(seen.map(([who,url])=>who+' '+decodeURIComponent(url).split('/').slice(-2).join('/').split('?')[0]),[
  'service urn:adsk.wipemea:fs.folder:co.root/contents','service urn:adsk.wipemea:fs.folder:co.root/contents','sender urn:adsk.wipemea:fs.folder:co.source/contents','sender '+'e80ed581-2f73-4b70-a8d1-f100b9b95f4d/reviews'
 ]);
 await assert.rejects(client.route(['4.0_Review'],[],true),/service account/);
 await assert.rejects(client.typeFolder('p','Drawings',true),/service account/);
});
import {unlistedGuide,packagePlan} from '../review-pilot-core.mjs';
test('unlisted MVS AR002 with a placeholder sequence guides Architecture even for a general parcel',()=>{
 const entries=[{scopeId:'Island-SG1',discipline:'STR',name:'M1-102-SAP-MVS-42-ST100-DWG-MP-000001'}];
 const files=[{name:'M1-FXX-SAP-MVS-42-AR002-DWG-MP-7XXXXX-R00.pdf'}];
 const guide=unlistedGuide(entries,files);
 assert.equal(guide.suggestedAsset,'Island-SG1');
 assert.equal(guide.suggestion.key,'ARCH');
 const p={company:'ATM',description:'Marine Drawings'};
 const catalog=[...active,{id:'arch',name:'ATM_ARCH_REVIEW',status:'ACTIVE'}];
 const plan=packagePlan(entries,files,'R00',{},'Island-SG1/42/ARCH');
 assert.equal(reviewDetails(plan,p).name,'04_102_ATM_MVS_ARC_Marine Drawings_R00');
 assert.equal(workflowChoice(catalog,plan,p,'ARC').suggested,'arch');
 assert.equal(workflowChoice(active,plan,p,'ARC').suggested,null);
 const wrong=packagePlan(entries,files,'R00',{},'Island-SG1/42/STR');
 assert.ok(wrong.warnings.some(w=>w.rule==='discipline'));
 assert.equal(workflowChoice(catalog,wrong,p,'STR').suggested,null);
 assert.equal(workflowChoice(catalog,wrong,{...p,workflow:'ATM_STR_REVIEW'},'STR').id,'ATM_STR_REVIEW');
 assert.ok(!unlistedGuide(entries,[...files,{name:files[0].name.replace('AR002','ST001')}]).suggestion);
});
