import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {OperationsStore} from '../operations.mjs';
import {PROJECT} from '../operations-aps.mjs';
import {dasRoute} from '../review-direct.mjs';
import {handle} from '../cloudflare/das/worker.mjs';
import {findNativeReview} from '../review-pilot.mjs';

const base='https://m1-project-api.eslam-mansour.workers.dev';
const email='pilot@example.org';
const actor={email,id:'member',session:'signed-in-session'};
const workflowId=crypto.randomUUID(),name='ARX_RIBA4_ARC_Test',folder='urn:adsk.wipemea:fs.folder:co.dest';
const versions=[1,2,3,4].map(i=>({urn:'urn:adsk.wipemea:fs.file:vf.model'+i+'?version=1'}));
const sample={project:PROJECT,email,actor:actor.id,state:'d'.repeat(64),verifier:'a'.repeat(64),code:'example',
 body:{workflowId,name,notes:'Test',fileVersions:versions}};
const secrets={CLD_ID:'fake',CLD_SECRET:'fake',M1_DAS_EMAIL:email};
const authReq=d=>new Request('https://internal/finish',{method:'POST',body:JSON.stringify(d)});
test('private worker enforces M1, Das and approved input shapes before any transport',async()=>{
 let calls=0;
 for(const diff of [{project:crypto.randomUUID()},{email:'else@example.test'},{body:{...sample.body,fileVersions:[{urn:'bad'}]}}]){
  const resp=await handle(authReq({...sample,...diff}),secrets,()=>{calls++});
  assert.equal((await resp.json()).result,'denied');
 }
 assert.equal(calls,0);
});
function setup(mode){
 const id=crypto.randomUUID();
 const review={id,sequenceId:51,createdBy:{autodeskId:'member'},createdAt:new Date().toISOString(),name,workflowId,status:'OPEN'};
 const db=new DatabaseSync(':memory:');
 const store=new OperationsStore({exec:(q,...args)=>{const a=db.prepare(q).all(...args);return {toArray:()=>a}}});
 const job={kind:'reviewPilot',email,actor:actor.id,state:'awaitingACC',created:1,id:'job',name,signature:'sig',notes:'Test',
 workflow:{id:workflowId,copyFilesOptions:{enabled:true,allowOverride:true}},files:versions.map(v=>({version:v.urn,target:folder}))};
 store.put(job);
 const posts=[];
 const transport=async(url,opts)=>{
  if(url.endsWith('/token')){
   assert.equal(opts.body.get('grant_type'),'authorization_code');
   assert.equal(opts.body.get('redirect_uri'),base+'/api/review-preview/das-callback');
   return Response.json({access_token:'fake personal',refresh_token:'discard'});
  }
  if(url.endsWith('/userinfo'))return Response.json({email,sub:mode==='wrong'?'other':actor.id,email_verified:true});
  posts.push({url,opts});
  if(mode==='timeout')throw Error('timeout');
  if(mode==='403')return Response.json({},{status:403});
  return Response.json({id});
 };
 const env={M1_DAS_PILOT:'enabled',M1_DAS_EMAIL:email,M1_DAS_REVIEW:{fetch:(url,opts)=>handle(new Request(url,opts),secrets,transport)}};
 const reader={list:async path=>path.includes('sequenceId%5D=')||mode==='duplicate'?[review]:[],review:async()=>review,
  versions:async()=>mode==='partial'?versions.slice(0,1):versions,call:async()=>({copyFilesOptions:{enabled:true,folderUrn:folder}})};
 const request=(req,who=actor)=>dasRoute({request:req,actor:who,env,store,key:'job',reader,
  awaiting:j=>j?.state==='awaitingACC',validate:async()=>{if(mode==='changed')throw Error('versions changed')},verify:findNativeReview});
 const start=(who=actor)=>request(new Request(base+'/api/review-preview/das-start',{method:'POST',headers:{Origin:base},body:JSON.stringify({attempt:1,name,confirm:true})}),who);
 const login=async()=>{
  const r=await start();
  const url=new URL((await r.json()).url);
  assert.equal(url.searchParams.get('scope'),'user-profile:read data:write');
  return new Request(url.searchParams.get('redirect_uri')+'?code=example&state='+url.searchParams.get('state'));
 };
 env.SQL=store.sql;
 return {env,review,start,login,request,posts,read:()=>store.get('job')};
}
test('team mode supports a second verified M1 sender and rejects a different Autodesk login',async()=>{
 const member={...sample,email:'someone@example.test',actor:'another'};
 const team={...secrets,M1_TEAM_REVIEWS:'enabled'};
 for(const [overrides,expected] of [[{},'created'],[{email},'identity'],[{sub:'member'},'identity'],[{email_verified:false},'identity']]){
  let posts=0;
  const res=await handle(authReq(member),team,async url=>{
   if(url.endsWith('/token'))return Response.json({access_token:'fake'});
   if(url.endsWith('/userinfo'))return Response.json({sub:member.actor,email:member.email,email_verified:true,...overrides});
   assert.equal(url,'https://developer.api.autodesk.com/construction/reviews/v1/projects/'+PROJECT+'/reviews');
   posts++;return Response.json({id:crypto.randomUUID()});
  });
  assert.equal((await res.json()).result,expected);
  assert.equal(posts,expected==='created'?1:0);
 }
 const wrong=await handle(authReq({...member,project:crypto.randomUUID()}),team,()=>assert.fail('wrong project'));
 assert.equal((await wrong.json()).result,'denied');
});
test('other project members cannot take over an existing sender’s package',async()=>{
 const t=setup();
 assert.equal((await t.start({...actor,email:'member@example.org'})).status,403);
 t.env.M1_DAS_PILOT='disabled';
 assert.equal((await t.start()).status,403);
});
test('an explicit approval can create just one M1 review, verified under the original sender',async()=>{
 const t=setup();
 const req=await t.login();
 await t.request(req,{...actor,session:'new session'});
 assert.equal(t.posts.length,0);
 await Promise.all([t.request(req),t.request(req)]);
 assert.equal(t.posts.length,1);
 const {url,opts}=t.posts[0];
 assert.equal(url,'https://developer.api.autodesk.com/construction/reviews/v1/projects/'+PROJECT+'/reviews');
 assert.equal(opts.headers.Authorization,'Bearer fake personal');
 assert.equal(JSON.parse(opts.body).workflowOptions.copyFilesOptions.folderUrn,folder);
 assert.deepEqual(JSON.parse(opts.body).fileVersions,versions);
 assert.equal(t.read().state,'review');
 assert.equal(t.read().updates[0].event,'submitted');
 assert.equal(t.read().invitation.state,'pending');
 assert.doesNotMatch(JSON.stringify(t.read()),/verifier|fake personal|discard|signed-in-session/);
});
test('verified submit posts a single reviewer request even if the callback is repeated',async ctx=>{
 const {OperationsAPS}=await import('../operations-aps.mjs');
 ctx.mock.method(OperationsAPS.prototype,'members',async()=>[{autodeskId:'assigned',status:'active'}]);
 const t=setup(),login=await t.login();
 t.review.nextActionBy={candidates:{users:[{autodeskId:'assigned'}]}};
 await t.request(login);await t.request(login);
 assert.equal(t.read().invitation.state,'posted');
 assert.equal(t.posts.length,1);
 assert.deepEqual(t.env.SQL.exec('SELECT account FROM review_notices').toArray().map(r=>r.account),['assigned']);
});
for(const mode of ['wrong','timeout','403','duplicate','partial','changed']){
 test('fail safely on '+mode,async()=>{
  const t=setup(mode),req=await t.login();
  await t.request(req);await t.request(req);
  assert.equal(t.posts.length,['wrong','duplicate','changed'].includes(mode)?0:1);
  assert.equal(t.read().reviewId,undefined);
  assert.equal(t.read().updates,undefined);
  if(['timeout','partial','duplicate'].includes(mode))assert.equal((await t.start()).status,403);
 });
}
