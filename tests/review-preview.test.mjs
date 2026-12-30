import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {ReviewSessions,pruneReviewSessions,sessionSeconds} from '../review-sessions.mjs';
function sessionEnv(){
 const db=new DatabaseSync(':memory:');
 return {M1_LOGIN_CLIENT_ID:'test',M1_LOGIN_CLIENT_SECRET:'test',SQL:{exec(q,...args){
  const rows=db.prepare(q).all(...args);return {toArray:()=>rows}
 }}};
}
import assert from 'node:assert/strict';
import {TeamPreview,isTeamPreview} from '../review-preview.mjs';
import {prepare} from '../review-pilot.mjs';
import {accLink,ReviewAPS} from '../review-pilot-aps.mjs';
import {OperationsAPS} from '../operations-aps.mjs';
const base='https://test.local',prefix='/api/review-preview/';
const post=(op,data,Origin=base)=>new Request(base+prefix+op,{method:'POST',headers:{Origin},body:JSON.stringify(data)});
const link=accLink('urn:adsk.wipemea:fs.folder:co.test');
test('team form needs no owner session, cannot write or read private records',async()=>{
 const api=new TeamPreview({},'Form');
 assert.equal(await (await api.run(new Request(base+'/submit'))).text(),'Form');
 assert.deepEqual(await (await api.run(new Request(base+prefix+'status'))).json(),{connected:false});
 for(const action of ['stage','part','upload-urls','upload-finish','begin','submit','check','members','preview/../submit'])assert.equal((await api.run(post(action,{}))).status,401);
 const form=await api.run(new Request(base+'/submit'));
 assert.match(form.headers.get('Content-Security-Policy'),/connect-src 'self' https:\/\/\*\.amazonaws\.com;/);
 assert.equal((await api.run(post('preview',{link}))).status,401);
 assert.equal((await api.run(post('preview',{},'https://bad.example'))).status,403);
 assert.equal(isTeamPreview(new URL(base+'/api/review-pilot/submit')),false);
 assert.equal(isTeamPreview(new URL(base+'/api/forma/callback?state=editor_01')),false);
});
test('a public link preview uses the tester account, never the service reader',async()=>{
 const name='M1-102-SAP-USA-42-ST200-DWG-XX-000001';
 const env={readProject:async key=>key==='midp'?{entries:[{name,scopeId:'Island-A33',discipline:'STR',formats:['.pdf']}]}:{current:{reviews:[{status:'CLOSED'}]}}};
 const w={id:'a',status:'ACTIVE',name:'ARX_STR_REVIEW',steps:[],copyFilesOptions:{enabled:false},privateField:'secret'};
 const service={workflows:async()=>[w],workflow:async()=>w,inputs:async()=>assert.fail('no service reader')};
 const preview={reader:{sourceInfo:async()=>({discipline:'STR'}),inputs:async()=>[{name:name+'-R00.pdf',sourceVersion:'secret?version=1',sourceId:'secret'}]}};
 const fields={company:'ARX',description:'Gatehouse'};
 const plan=await prepare(env,service,{...fields,link},preview);
 assert.equal(plan.name,'04_102_ARX_USA_STR_Gatehouse_R00');
 assert.equal(plan.plan.documents.length,1);
 assert.equal(plan.routes[0].types.Drawings.name,'Drawings');
 assert.equal(plan.routes[1].actual[1],'4.2_Approved_Review');
 assert.equal(plan.signature,undefined);
 assert.equal(plan.recipients,undefined);
 assert.ok(!JSON.stringify(plan).includes('secret'));
 const local=await prepare(env,service,{...fields,files:[{name:name+'-R00.pdf',size:123}]},{reader:null});
 assert.deepEqual(local.plan.issues,[]);
 assert.equal(local.checks[0].issue,'');
});
test('team sign-in requests delegated file and review access and rejects callback without its own verifier',async()=>{
 const api=new TeamPreview({M1_LOGIN_CLIENT_ID:'test',M1_LOGIN_CLIENT_SECRET:'test'},'');
 const response=await api.run(new Request(base+prefix+'login'));
 const url=new URL(response.headers.get('location'));
 assert.equal(url.searchParams.get('scope'),'user-profile:read data:read data:write data:create');
 assert.equal(url.searchParams.get('code_challenge_method'),'S256');
 const callback=await api.run(new Request(base+'/api/forma/callback?state='+url.searchParams.get('state')+'&code=test'));
 assert.equal(callback.headers.get('location'),'/submit?acc=failed');
});
test('ordinary M1 members can sign in without workflow read access and see only public workflow fields',async t=>{
 const api=new TeamPreview(sessionEnv(),'');
 const user={sub:'user-1',email:'Member@example.test',email_verified:true};
 t.mock.method(globalThis,'fetch',async url=>{
  if(url.endsWith('/token'))return Response.json({access_token:'user-token',expires_in:3600});
  if(url.endsWith('/userinfo'))return Response.json(user);
  assert.fail('unexpected request '+url);
 });
 let roster=[];
 t.mock.method(OperationsAPS.prototype,'members',async()=>roster);
 t.mock.method(ReviewAPS.prototype,'workflows',async function(){
  assert.equal(this.env,api.env);
  return [{id:'1',status:'ACTIVE',name:'ARX_STR_REVIEW',privateMemberInfo:true}];
 });
 async function login(){
  const start=await api.run(new Request(base+prefix+'login'));
  const state=new URL(start.headers.get('location')).searchParams.get('state');
  return api.run(new Request(base+'/api/forma/callback?state='+state+'&code=ok',{headers:{Cookie:start.headers.get('set-cookie').split(';')[0]}}));
 }
 for(const members of [[],[{email:user.email,status:'inactive'}],[{email:user.email,status:'active',autodeskId:'other'}]]){
  roster=members;
  assert.equal((await login()).headers.get('location'),'/submit?acc=denied');
 }
 for(const member of [{autodeskId:user.sub,status:'active'},{email:'member@example.test',status:'Active'}]){
  roster=[member];
  const callback=await login();
  assert.equal(callback.headers.get('location'),'/submit?acc=connected');
  const headers={Cookie:callback.headers.get('set-cookie').split(';')[0]};
  assert.equal((await (await api.run(new Request(base+prefix+'status',{headers}))).json()).connected,true);
  assert.deepEqual(await (await api.run(new Request(base+prefix+'workflows',{headers}))).json(),[{id:'1',name:'ARX_STR_REVIEW',rfi:false}]);
  assert.equal((await api.run(new Request(base+prefix+'alerts',{headers}))).status,403);
 }
 user.email='example@arx.ing';
 roster=[{status:'active',autodeskId:user.sub,email:user.email,name:'Kamran Shabbir'}];
 const headers={Cookie:(await login()).headers.get('set-cookie').split(';')[0]};
 assert.equal((await (await api.run(new Request(base+prefix+'status',{headers}))).json()).dc,true);
 assert.equal((await api.run(new Request(base+prefix+'alerts',{headers}))).status,200);
});
test('submission sign-in survives restart and renews once across tabs, with a hard 12 hour limit',async t=>{
 const env=sessionEnv();
 let now=Date.now(),renewals=0;
 t.mock.method(Date,'now',()=>now);
 t.mock.method(OperationsAPS.prototype,'members',async()=>[{status:'active',autodeskId:'alice'}]);
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  if(url.endsWith('/userinfo'))return Response.json({sub:'alice',email:'alice@example.test',email_verified:true});
  assert.ok(url.endsWith('/token'));
  if(opts.body.get('grant_type')==='refresh_token'){
   assert.equal(opts.body.get('refresh_token'),'refresh-'+renewals);
   renewals++;
  }
  return Response.json({expires_in:3600,access_token:'access-'+renewals,refresh_token:'refresh-'+renewals});
 });
 const api=new TeamPreview(env,'');
 const start=await api.run(new Request(base+prefix+'login'));
 const state=new URL(start.headers.get('location')).searchParams.get('state');
 const callback=await api.run(new Request(base+'/api/forma/callback?state='+state+'&code=test',{headers:{Cookie:start.headers.get('set-cookie').split(';')[0]}}));
 const session=callback.headers.get('set-cookie'),Cookie=session.split(';')[0];
 assert.match(session,/HttpOnly; SameSite=Lax; Max-Age=43200/);
 const handle=Cookie.split('=')[1],db=JSON.stringify(env.SQL.exec('SELECT * FROM review_sessions').toArray());
 assert.ok(!db.includes(handle)&&!db.includes('alice')&&!db.includes('refresh-0')&&!db.includes('access-0'));
 const resumed=new TeamPreview(env,'');
 const status=async()=> (await resumed.run(new Request(base+prefix+'status',{headers:{Cookie}}))).json();
 now+=3600000;
 const result=await Promise.all([status(),status()]);
 assert.ok(result.every(r=>r.connected));assert.equal(renewals,1);
 now+=3600000;
 assert.equal((await resumed.sessions.get(handle)).token,'access-2');
 now+=10*3600000;
 assert.equal((await status()).connected,false);
 pruneReviewSessions(env.SQL);
 assert.equal(env.SQL.exec('SELECT * FROM review_sessions').toArray().length,0);
});
test('disconnect during renewal cannot recreate a session and revoked access fails closed',async t=>{
 const env=sessionEnv(),s=new ReviewSessions(env),handle='a'.repeat(64);
 const account={id:'alice',email:'alice@example.test',expires:Date.now()+10000,token:'short',refresh:'rotate'};
 let roster=[{status:'active',autodeskId:'alice'}];
 t.mock.method(OperationsAPS.prototype,'members',async()=>roster);
 let mode='logout';
 t.mock.method(globalThis,'fetch',async()=>{
  if(mode==='reject')return new Response(null,{status:400});
  if(mode==='retry')return new Response(null,{status:503});
  assert.equal(mode,'logout');
  await s.end(handle);
  return Response.json({access_token:'next',refresh_token:'rotate2',expires_in:3600});
 });
 assert.equal(await s.create(handle,account),sessionSeconds);
 assert.equal(await s.get(handle),null);
 assert.equal(await s.get(handle),null);
 await s.create(handle,account);
 mode='retry';await assert.rejects(s.get(handle),/unavailable/);
 mode='reject';assert.equal(await s.get(handle),null);
 assert.equal(env.SQL.exec('SELECT * FROM review_sessions').toArray().length,0);
 await s.create(handle,account);
 roster=[];mode='removed';
 assert.equal(await s.get(handle),null);
});
