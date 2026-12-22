import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {TeamPreview} from '../review-preview.mjs';
import {invite,dispatchInvitations} from '../review-invitations.mjs';

function setup(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const env={SQL:{exec(q,...args){const result=db.prepare(q).all(...args);return {toArray:()=>result}}}};
 const app=new TeamPreview(env,'');
 const members=['one','two','three','other','former'].map((autodeskId,i)=>({
  autodeskId,status:i===4?'inactive':'active',companyGroupId:i===2?'777':'222',
  roles:i===0||i===1||i===4?[{id:'role',roleGroupId:'123'}]:[]
 }));
 const api={members:async()=>members};
 const job={name:'Building',workflow:{name:'W',id:'workflow'},number:1,reviewId:'review',files:[{}]};
 const review={id:'review',sequenceId:1,workflowId:'workflow',status:'OPEN',currentStepId:'first',
  nextActionBy:{claimedBy:[{autodeskId:'one'}],candidates:{roles:[{autodeskId:'123'}],companies:[{autodeskId:'777'}],users:[{autodeskId:'two'}]}}};
 async function call(id,payload,Origin='https://example.test'){
  app.sessions.get=async()=>id?{id}:null;
  return app.run(new Request('https://example.test/api/review-preview/assignments',
   payload?{method:'POST',headers:{Origin},body:JSON.stringify(payload)}:{}));
 }
 const read=async(id,payload)=>(await call(id,payload)).json();
 return {env,app,members,api,job,review,call,read};
}
test('M1 first-step requests resolve users, roles and companies once and stay private',async t=>{
 const {env,api,job,review,call,read}=setup(t);
 assert.equal((await call(null)).status,403);
 assert.equal((await call('one',{action:'read'},'https://wrong.test')).status,403);
 await invite(env,job,review,api);
 assert.equal(job.invitation.state,'posted');assert.equal(job.invitation.count,3);
 for(const user of ['one','two','three']){
  const data=await read(user);
  assert.equal(data.unread,1);assert.equal(data.items[0].name,'Building');
  assert.match(data.items[0].review,/\/reviews\/review$/);
 }
 for(const user of ['other','former'])assert.equal((await read(user)).items.length,0);
 await read('one',{action:'read',id:'review'});
 await invite(env,{...job,invitation:undefined},review,api);
 assert.equal((await read('one')).unread,0);assert.equal((await read('two')).unread,1);
 assert.equal((await read('one')).items.length,1);
});
test('membership failure retries without resubmission, reports unresolved assignments and stops on step change',async t=>{
 const {env,api,job,review,read}=setup(t);
 await invite(env,job,review,{members:async()=>{throw Error('unavailable')}});
 assert.equal(job.invitation.state,'pending');
 review.nextActionBy.candidates.roles.push({autodeskId:'unknown'});
 for(let i=0;i<4;i++)await invite(env,job,review,api);
 assert.equal(job.invitation.state,'attention');assert.equal(job.invitation.count,3);
 assert.equal((await read('one')).items.length,1);
 const other={...job,invitation:{step:'earlier',state:'pending'}};
 await invite(env,other,review,api);assert.equal(other.invitation.state,'ended');
});
test('unverified, closed and archived reviews cannot issue requests',async t=>{
 const {env,api,job,review,read}=setup(t);
 for(const diff of [{id:'bad'},{workflowId:'other'},{archived:true},{status:'CLOSED'}]){
  await invite(env,{...job},{...review,...diff},api);
 }
 assert.equal((await read('one')).unread,0);
});
test('device push is encrypted, respects read and revoked users, retries once after a failure',async t=>{
 const {env,api,job,review,read,members}=setup(t);
 const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const keys={p256dh:Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url'),auth:Buffer.alloc(16).toString('base64url')};
 for(const id of ['one','two','three','other']){
  const endpoint='https://fcm.googleapis.com/fcm/send/'+id;
  await read(id,{action:'subscribe',endpoint,keys});
  assert.equal((await read(id,{action:'status',endpoint})).subscribed,true);
 }
 await invite(env,job,review,api);
 await read('one',{action:'read',id:'review'});
 members[1].status='inactive';
 const calls=[];
 const mock=async(url,p)=>{calls.push({url,p});return {status:calls.length===1?503:201}};
 await dispatchInvitations(env,mock,api);
 env.SQL.exec('UPDATE review_queue SET next=0');
 await dispatchInvitations(env,mock,api);
 await dispatchInvitations(env,mock,api);
 assert.equal(calls.length,2);
 for(const {url,p} of calls){
  assert.ok(url.endsWith('/three'));
  assert.ok(new Headers(p.headers).get('authorization').startsWith('vapid '));
  assert.equal(Buffer.from(p.body).includes('Building'),false);
 }
});
