import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {TeamPreview} from '../review-preview.mjs';
import {isManager,trackApproval,scanApprovals,dispatchAlerts,manager} from '../review-alerts.mjs';

const account={email:'example@arx.ing',id:'director',dc:true};
const member={name:manager,autodeskId:account.id,status:'ACTIVE',email:account.email};
const directory={managers:async()=>[{key:manager,options:[account]}]};
const origin='https://example.test';
function setup(t){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 const env={SQL:{exec(q,...args){const result=db.prepare(q).all(...args);return {toArray:()=>result}}}};
 const app=new TeamPreview(env,'');
 app.sessions.get=async()=>account;
 const call=(payload,Origin=origin)=>app.run(new Request(origin+'/api/review-preview/alerts',
  payload?{method:'POST',headers:{Origin},body:JSON.stringify(payload)}:{}));
 const inbox=async()=> (await call()).json();
 const job={approvalConfirmed:true,approvedAt:new Date(Date.now()+5000).toISOString(),reviewId:'acc-one',number:1,
  name:'One',state:'review',workflow:{name:'Workflow'},files:[{},{}],target:'folder'};
 return {job,env,sql:env.SQL,app,inbox,call};
}
test('approval inbox requires verified active Kamran session, refuses cross-origin updates',async t=>{
 assert.ok(isManager([member],account));
 for(const members of [[],[member,member],[{...member,status:'inactive'}],[{...member,autodeskId:'x'}],[{...member,email:'wrong@arx.ing'}],[{...member,name:'Another Kamran'}]])assert.equal(isManager(members,account),false);
 const {call,app}=setup(t);
 assert.equal((await call({action:'read',id:'1'},'https://wrong.test')).status,403);
 app.sessions.get=async()=>({email:account.email,id:'other'});
 assert.equal((await call()).status,403);
 app.sessions.get=async()=>null;
 assert.equal((await call()).status,403);
});
test('one alert at full approval, dates before rollout ignored, later filing updates the same read notice',async t=>{
 const {inbox,job,call,sql}=setup(t);
 trackApproval(sql,{...job,approvalConfirmed:false});
 trackApproval(sql,{...job,approvedAt:'2025-01-01'});
 assert.equal((await inbox()).unread,0);
 trackApproval(sql,job);trackApproval(sql,job);
 const d=await inbox();
 assert.equal(d.unread,1);
 assert.equal(d.items[0].target,null);
 assert.match(d.items[0].review,/\/reviews\/acc-one$/);
 assert.equal(d.publicKey.length,65);
 await call({action:'read',id:job.reviewId});
 trackApproval(sql,{...job,state:'approved'});
 const after=await inbox();
 assert.equal(after.unread,0);assert.equal(after.items.length,1);assert.match(after.items[0].target,/folderUrn=folder/);
});
test('ACC sync checks all decisions and joins a dashboard review by id without overwriting filing',async t=>{
 const {sql,job,inbox}=setup(t);
 const read=async()=>['void','archived','rejected','missing','empty','acc-one','other'];
 const aps={review:async id=>({id,name:id,status:id==='void'?'VOID':'CLOSED',archived:id==='archived',approvedAt:job.approvedAt}),
  versions:async id=>id==='empty'?[]:[{urn:'1',approveStatus:{value:'APPROVED'}},{urn:'2',approveStatus:{value:id==='rejected'?'REJECTED':id==='missing'?null:'APPROVED'}}]};
 trackApproval(sql,job);
 await scanApprovals(sql,read,aps);
 const d=await inbox();
 assert.equal(d.unread,2);
 assert.deepEqual(d.items.map(n=>n.name).sort(),['One','other']);
});
async function subscription(){
 const key=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 return {action:'subscribe',endpoint:'https://fcm.googleapis.com/fcm/send/mock',keys:{
  p256dh:Buffer.from(await crypto.subtle.exportKey('raw',key.publicKey)).toString('base64url'),
  auth:Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url')}};
}
test('device alert encrypted, only sent once to the registered device, revoked subscriptions removed',async t=>{
 const {call,sql,env,job}=setup(t),s=await subscription();
 assert.equal((await call({...s,endpoint:'https://wrong.test/'})).status,400);
 assert.equal((await call(s)).status,200);
 trackApproval(sql,job);
 const sends=[];
 const transport=async (url,p)=>{sends.push({url,p});return {status:sends.length===1?201:410}};
 await dispatchAlerts(env,transport,directory);
 trackApproval(sql,{...job,state:'approved'});
 await dispatchAlerts(env,transport,directory);
 assert.equal(sends.length,1);assert.equal(sends[0].url,s.endpoint);
 assert.ok(new Headers(sends[0].p.headers).get('authorization').startsWith('vapid '));
 assert.equal(Buffer.from(sends[0].p.body).includes('acc-one'),false);
 trackApproval(sql,{...job,reviewId:'two'});
 await dispatchAlerts(env,transport,directory);
 assert.equal(sends.length,2);
 assert.equal(sql.exec('SELECT * FROM dc_devices').toArray().length,0);
});
test('manager changes and acknowledgments suppress queued push',async t=>{
 const {call,sql,env,job}=setup(t);
 await call(await subscription());
 trackApproval(sql,job);
 await call({action:'read',id:job.reviewId});
 const send=async()=>assert.fail('unexpected');
 await dispatchAlerts(env,send,directory);
 trackApproval(sql,{...job,reviewId:'second'});
 await dispatchAlerts(env,send,{managers:async()=>[{key:manager,options:[{...account,id:'next'}]}]});
 assert.equal(sql.exec('SELECT * FROM dc_queue').toArray().length,0);
});
