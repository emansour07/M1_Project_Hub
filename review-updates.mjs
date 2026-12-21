import {graphMail,progressMailConfigured} from './progress-requests.mjs';
import {PROJECT} from './operations-aps.mjs';

// Only the account that staged this package can see its history on the team page.
// Review notifications and the 4.2 handover to document control are independent.
const titles={
 submitted:'Review started in ACC',
 back:'Sent back to the initiator for action',
 resumed:'Review resumed',
 returned:'Review closed with corrections required',
 approved:'Approved in ACC',
 verified:'Approved files verified in 4.2',
 stopped:'Review archived or voided',
 attention:'Review needs verification'
};
export const senderMailEnabled=env=>env.M1_REVIEW_SENDER_MAIL==='true'&&progressMailConfigured(env);
export function updateSender(j,event){
 if(!j.actor||!j.reviewId||!j.email||!titles[event])return;
 const events=j.updates??=[];
 if(events.at(-1)?.event===event)return;
 if(!['back','resumed'].includes(event)&&events.some(x=>x.event===event))return;
 events.push({event,title:titles[event],at:Date.now(),mail:'pending'});
}
export function trackOpenReview(j,r,workflow=j.workflow){
 if(r.status!=='OPEN'||r.archived)return;
 const step=workflow?.steps?.find(s=>s.id&&s.id===r.currentStepId);
 if(!step)return;
 if(step.type==='INITIATOR'){
  j.needsInitiator=true;
  j.message='ACC sent this review back to its initiator. Check the comments before resubmitting.';
  updateSender(j,'back');
 }else if(j.needsInitiator&&['REVIEWER','APPROVER'].includes(step.type)){
  j.needsInitiator=false;
  j.message='Review resumed in ACC.';
  updateSender(j,'resumed');
 }
}
export async function sendSenderUpdate(env,j,save,send=graphMail){
 if(!j.actor||!j.reviewId||!senderMailEnabled(env)||!/^\S+@[^\s@]+$/.test(j.email||''))return;
 const event=j.updates?.findLast(x=>x.mail==='pending');
 if(!event)return;
 // Do not email a stale action request when a newer outcome has already arrived.
 for(const x of j.updates)if(x!==event&&x.mail==='pending')x.mail='superseded';
 event.mail='sending';save();
 try{
  await send(env,'eslam.mansour@arx.ing',j.email,'M1 review #'+j.number+' · '+event.title,
   [event.title,j.name,j.workflow.name,'','https://acc.autodesk.eu/docs/reviews/projects/'+PROJECT+'/reviews/'+encodeURIComponent(j.reviewId)].join('\n'));
  event.mail='accepted';
 }catch{
  // Unknown transport outcomes must not trigger duplicate mail or stop the ACC review.
  event.mail='unconfirmed';
 }
 save();
}
