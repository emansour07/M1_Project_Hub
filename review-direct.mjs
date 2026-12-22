import {PROJECT} from './operations-aps.mjs';
import {reviewPayload} from './review-pilot-core.mjs';
import {updateSender} from './review-updates.mjs';
import {invite} from './review-invitations.mjs';
import {digest} from './editor-auth.mjs';
import {body} from './operations.mjs';

const origin='https://m1-project-api.eslam-mansour.workers.dev';
const path='/api/review-preview/';
const hex=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const back=(status)=>new Response(null,{status:303,headers:{Location:'/submit?pilot='+status,'Referrer-Policy':'no-referrer','Cache-Control':'no-store'}});
const error=(message,status=409)=>Response.json({error:message},{status,headers:{'Cache-Control':'no-store'}});
export const canDirect=(env,actor)=>!!env.M1_DAS_REVIEW?.fetch&&env.M1_DAS_PILOT==='enabled'&&!!actor?.email&&!!actor.id&&
 (env.M1_TEAM_REVIEWS==='enabled'||actor.email===env.M1_DAS_EMAIL);
export async function bridge(env,action,actor,fields){
 const resp=await env.M1_DAS_REVIEW.fetch('https://internal/'+action,{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({...fields,actor:actor.id,email:actor.email,project:PROJECT})});
 if(!resp.ok)throw Error('The personal sign-in service is unavailable.');
 return resp.json();
}
const onFile=(j,actor,awaiting)=>awaiting(j)&&j.actor===actor.id&&j.email===actor.email&&!j.directUncertain;
export async function dasRoute({request,actor,env,store,key,awaiting,reader,validate,verify}){
 const url=new URL(request.url),callback=url.pathname===path+'das-callback',j=store.get(key);
 const deny=()=>callback?back('expired'):error('Sign in with the Autodesk account that prepared this package.',403);
 if(url.origin!==origin||!canDirect(env,actor)||!actor.session||!onFile(j,actor,awaiting))return deny();
 if(!callback){
  if(url.pathname!==path+'das-start'||request.method!=='POST'||request.headers.get('Origin')!==origin)return deny();
  const p=JSON.parse(new TextDecoder().decode(await body(request,1200)));
  if(p.attempt!==j.created||p.confirm!==true||p.name!==j.name)return error('Check your package and confirm again.');
  const state=hex(),verifier=hex();
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const challenge=btoa(String.fromCharCode(...new Uint8Array(hash))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const auth=await bridge(env,'start',actor,{state,challenge});
  if(auth.result!=='login'||!auth.url?.startsWith('https://developer.api.autodesk.com/authentication/v2/authorize?'))return error('Personal sign-in unavailable.',503);
  const bound=await digest(actor.session+state);
  const latest=store.get(key);
  if(!onFile(latest,actor,awaiting)||latest.created!==j.created||latest.signature!==j.signature)return deny();
  latest.directAuth={bound,verifier,until:Date.now()+5*60000};
  store.put(latest);
  return Response.json({url:auth.url},{headers:{'Cache-Control':'no-store'}});
 }
 if(request.method!=='GET')return deny();
 const state=url.searchParams.get('state'),code=url.searchParams.get('code');
 if(!/^[0-9a-f]{64}$/.test(state))return deny();
 const bound=await digest(actor.session+state);
 const current=store.get(key);
 if(!onFile(current,actor,awaiting)||current.created!==j.created||current.signature!==j.signature||
    current.directAuth?.bound!==bound||current.directAuth.until<Date.now())return deny();
 const {verifier}=current.directAuth;
 delete current.directAuth;
 if(!code||code.length>4000){store.put(current);return back('cancelled')}
 if(!store.claim(key,current.state,'busy'))return deny();
 let sent=false;
 try{
  // Rerun the MIDP, workflow, membership and exact staged version checks.
  await validate(current);
  const reviews=await reader.list('/reviews?sort=sequenceId%20desc');
  if(reviews.some(r=>!r.archived&&r.name===current.name&&['OPEN','CLOSED'].includes(r.status))){
   current.directMessage='ACC already lists a review with this name. Check the review number before continuing.';
   current.directUncertain=true;
   return back('existing');
  }
  const data=reviewPayload(current);
  sent=true;
  const result=await bridge(env,'finish',actor,{code,state,verifier,body:data});
  if(['auth','identity','denied','disabled','refused'].includes(result.result)){
   current.directMessage=result.result==='refused'?'ACC declined this review ('+result.status+'). Check workflow and folder access.'+(result.reference?' Autodesk reference '+result.reference+'.':''):
    'Autodesk could not verify the sender. Use the same M1 account that prepared this package.';
   return back('declined');
  }
  if(result.result!=='created'||!result.id)throw Error('Unconfirmed result');
  const r=await reader.review(result.id);
  if(r.id!==result.id||!Number.isSafeInteger(r.sequenceId))throw Error('Missing review');
  current.directNumber=r.sequenceId;
  const confirmed=await verify(reader,current,r.sequenceId);
  if(confirmed.id!==result.id)throw Error('Review ID differs');
  delete current.failure;delete current.directMessage;
  Object.assign(current,{reviewId:r.id,number:r.sequenceId,state:'review',personalSubmission:true,
   message:'Submitted from M1 with your Autodesk account. Awaiting the ACC decision.'});
  updateSender(current,'submitted');
  await invite(env,current,confirmed);
  return back('submitted');
 }catch(e){
  current.directUncertain=sent;
  current.directMessage=sent?'ACC has not confirmed the result. Check the review number and link it here. Do not submit again.':
    'Stopped before submission. '+(e.reference?'Autodesk reference '+e.reference+'.':e.message);
  return back(sent?'verify':'stopped');
 }finally{store.put(current)}
}
