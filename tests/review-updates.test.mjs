import test from 'node:test';
import assert from 'node:assert/strict';
import {sendSenderUpdate,updateSender,trackOpenReview} from '../review-updates.mjs';
import {checkDecision} from '../review-pilot.mjs';

const pkg=()=>({reviewId:'r',number:1,name:'Package',actor:'u',email:'sender@example.org',workflow:{name:'Architecture',steps:[{id:'start',type:'INITIATOR'},{id:'check',type:'REVIEWER'}]}});
const config={M1_REVIEW_SENDER_MAIL:'true',M1_PROGRESS_MAIL_ENABLED:'true',M1_MAIL_TENANT_ID:'mock',M1_MAIL_CLIENT_ID:'mock',M1_MAIL_CLIENT_SECRET:'mock'};
test('sender sees each return and resumption once, even when polling repeatedly',async()=>{
 const j=pkg();
 updateSender(j,'submitted');
 for(const id of ['start','start','unknown','check','check','start']){
  trackOpenReview(j,{status:'OPEN',currentStepId:id});
 }
 assert.deepEqual(j.updates.map(x=>x.event),['submitted','back','resumed','back']);
 assert.equal(j.needsInitiator,true);
 const emails=[];
 await sendSenderUpdate({},j,()=>{},async(...args)=>emails.push(args));
 assert.equal(emails.length,0);
 for(let i=0;i<2;i++)await sendSenderUpdate(config,j,()=>{},async(...args)=>emails.push(args));
 assert.equal(emails.length,1);
 assert.equal(emails[0][2],j.email);
 assert.match(emails[0][3],/Sent back/);
 assert.equal(j.updates.at(-1).mail,'accepted');
});
test('unknown email result does not resend or affect approval',async()=>{
 const j=pkg();j.state='approved';updateSender(j,'verified');
 let sent=0;
 for(let i=0;i<2;i++)await sendSenderUpdate(config,j,()=>{},async()=>{sent++;throw Error('timeout')});
 assert.equal(sent,1);assert.equal(j.state,'approved');assert.equal(j.updates[0].mail,'unconfirmed');
});
test('open review uses the review-specific workflow to confirm the initiator step',async()=>{
 const j=pkg();
 await checkDecision(j,{review:async()=>({status:'OPEN',currentStepId:'actual'}),call:async()=>({steps:[{id:'actual',type:'INITIATOR'}]})},()=>{});
 assert.equal(j.needsInitiator,true);
 await checkDecision(j,{review:async()=>({status:'OPEN',archived:true})},()=>{});
 assert.equal(j.needsInitiator,false);assert.equal(j.updates.at(-1).event,'stopped');
});
test('unverified or private jobs have no sender notification',()=>{
 for(const missing of ['reviewId','actor','email']){
  const j=pkg();delete j[missing];updateSender(j,'submitted');assert.equal(j.updates,undefined);
 }
});
