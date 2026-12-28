import {ReviewAPS,M1_ROOT as ROOT} from './review-pilot-aps.mjs';
import {alertRoute,isManager} from './review-alerts.mjs';
import {inbox} from './review-invitations.mjs';
import {OperationsAPS} from './operations-aps.mjs';
import {isRfiWorkflow,sourceFolder} from './review-pilot-core.mjs';
import {prepare,packageRoute} from './review-pilot.mjs';
import {body} from './operations.mjs';
import {ReviewSessions,exchange,credentials} from './review-sessions.mjs';

const auth='https://developer.api.autodesk.com/authentication/v2';
const cookie=(name,value,seconds)=>'__Host-m1-preview-'+name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+seconds;
const read=(req,n)=>req.headers.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith('__Host-m1-preview-'+n+'='))?.split('=')[1]||'';
const nonce=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const back=(message='')=>new Response(null,{status:303,headers:{Location:'/submit'+message,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
export function isTeamPreview(url){
 return url.pathname==='/submit'||url.pathname.startsWith('/api/review-preview/')||
  (url.pathname==='/api/forma/callback'&&url.searchParams.get('state')?.startsWith('preview_'));
}
// The sender's Autodesk sign-in reads their own source folder and starts the
// review, so ACC itself checks that they can open the files and initiate the
// workflow. Ordinary members usually cannot list Project Files or the
// 4.0_Review parents, so the fixed M1 review tree is navigated read-only with
// the M1 service account. Writes into 4.1 stay behind verifyTransfers.
// A missing or expired Autodesk sign-in is reported as 401 so the form can offer sign-in again.
export const signIn=message=>Object.assign(Error(message),{code:'M1_SIGNIN',status:401});

export function accountClient(session,env={},navigator=null){
 if(!session?.id||!session.token||session.expires<=Date.now())throw signIn('Sign in again with Autodesk.');
 const client=new ReviewAPS({});
 client.root=ROOT;
 client.token=async()=>{
  if(session.expires<=Date.now())throw signIn('Your Autodesk sign-in expired. Sign in again.');
  return session.token;
 };
 const nav=navigator||(env.APS_CLIENT_ID?new ReviewAPS(env):null);
 if(nav){
  nav.root=ROOT;
  const own=client.contents.bind(client);
  client.sourceContents=folder=>own(folder);
  client.contents=folder=>nav.contents(folder);
  client.sourceInfo=folder=>nav.sourceInfo(folder);
  client.route=async(parts,aliases,create=false,expected=null)=>{
   if(create)throw Error('Only the M1 service account creates review folders.');
   return nav.route(parts,aliases,false,expected);
  };
  client.typeFolder=async(parent,type,create=false)=>{
   if(create)throw Error('Only the M1 service account creates review folders.');
   return nav.typeFolder(parent,type,false);
  };
 }
 return client;
}
export class TeamPreview{
 constructor(env,html){this.env=env;this.html=html;this.sessions=new ReviewSessions(env);}
 async login(url){
  if(!this.env.M1_LOGIN_CLIENT_ID||!this.env.M1_LOGIN_CLIENT_SECRET)return back('?acc=unavailable');
  const verifier=nonce(),state='preview_'+nonce();
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const challenge=btoa(String.fromCharCode(...new Uint8Array(hash))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const params=new URLSearchParams({response_type:'code',client_id:this.env.M1_LOGIN_CLIENT_ID,redirect_uri:url.origin+'/api/forma/callback',scope:'user-profile:read data:read data:write data:create',state,code_challenge:challenge,code_challenge_method:'S256'});
  const headers=new Headers({Location:auth+'/authorize?'+params,'Cache-Control':'no-store'});
  headers.append('Set-Cookie',cookie('login',state+'.'+verifier,600));
  return new Response(null,{status:303,headers});
 }
 async callback(req,url){
  const [state,verifier]=read(req,'login').split('.'),code=url.searchParams.get('code');
  if(!code||code.length>4000||state!==url.searchParams.get('state')||!/^preview_[a-f0-9]{64}$/.test(state)||!/^[a-f0-9]{64}$/.test(verifier))return back('?acc=failed');
  const r=await exchange(this.env,{grant_type:'authorization_code',code,redirect_uri:url.origin+'/api/forma/callback',code_verifier:verifier});
  if(!r.ok)return back('?acc=failed');
  const token=await r.json(),access=credentials(token);
  const session=nonce(),response=back('?acc=connected');
  const identity=await fetch('https://api.userprofile.autodesk.com/userinfo',{headers:{Authorization:'Bearer '+token.access_token},redirect:'manual',signal:AbortSignal.timeout(15000)});
  if(!identity.ok)return back('?acc=failed');
  const user=await identity.json();
  if(!user.sub||!user.email||user.email_verified!==true)return back('?acc=failed');
  const account={id:user.sub,email:user.email.toLowerCase(),name:user.name||user.email,...access};
  // Reading workflow configuration is a separate privilege from M1 membership.
  try{
   const members=await new OperationsAPS(this.env,['account:read']).members();
   const member=members.some(m=>m.status?.toLowerCase()==='active'&&
    (m.autodeskId?m.autodeskId===account.id:m.email?.trim().toLowerCase()===account.email));
   if(!member)return back('?acc=denied');
   account.dc=isManager(members,account);
  }catch{return back('?acc=directory')}
  await this.sessions.end(read(req,'session'));
  const ttl=await this.sessions.create(session,account);
  response.headers.append('Set-Cookie',cookie('session',session,ttl));
  response.headers.append('Set-Cookie',cookie('login','',0));
  return response;
 }
 async workflows(){
  if(!this.list||this.until<Date.now()){
   const active=(await new ReviewAPS(this.env).workflows()).filter(w=>w.status==='ACTIVE'&&!/_REVIEW_MIXED$/i.test(w.name));
   this.list=active.map(w=>({id:w.id,name:w.name,rfi:isRfiWorkflow(w)}));
   this.until=Date.now()+60000;
  }
  return this.list;
 }
 async run(req){
  const url=new URL(req.url),path=url.pathname;
  if(!isTeamPreview(url))return json({error:'Unknown operation.'},404);
  if(req.method!=='GET'&&(req.method!=='POST'||req.headers.get('Origin')!==url.origin))return json({error:'Request refused.'},403);
  let session;
  if(path.startsWith('/api/review-preview/')&&!['login','logout'].includes(path.split('/').pop())){
   try{session=await this.sessions.get(read(req,'session'))}
   catch{return json({error:'Could not renew your Autodesk session. Please retry in a moment.'},503)}
  }
  const actor=session?.id?{id:session.id,name:session.name,email:session.email,session:read(req,'session'),client:()=>accountClient(session,this.env)}:null;
  const op=path.slice('/api/review-preview/'.length);
  if(op==='alerts')return alertRoute(this.env,req,session);
  if(op==='assignments')return inbox(this.env,req,session);
  if(actor&&session.dc)actor.dc=true;
  if(op==='folder-links'&&req.method==='POST'){
   if(!actor)return json({error:'Sign in with Autodesk to edit register links.'},401);
   try{
    const p=JSON.parse(new TextDecoder().decode(await body(req)));
    const snapshot=await this.env.readProject('snapshot');
    const review=snapshot.current?.reviews?.find(r=>String(r.id)===p.number&&r.autodeskId);
    if(!review)return json({error:'This review is not in the current M1 register.'},404);
    const info={number:review.id,id:review.autodeskId,name:review.name,folders:review.packageFolders,version:review.linkRevision||0};
    if(!p.changes)return json(info);
    if(p.id!==info.id||p.version!==info.version)return json({error:'The links changed. Reload before editing.'},409);
    const edits={};
    await new ReviewAPS(this.env).activeSender(actor.id,actor.email);
    for(const side of ['issued','approved']){
     const value=p.changes[side];
     if(value===null)edits[side]=null;
     else if(value)edits[side]=await verifyPackageLink(actor.client(),side,value);
    }
    if(!Object.keys(edits).length)throw Error('Choose a link to change.');
    if(!p.save)return json({edits});
    if(!await this.env.editReviewLinks(info.id,info.version,edits,actor.id))return json({error:'The links changed. Reload before editing.'},409);
    return json({ok:true});
   }catch(e){return json({error:e.code==='M1_INACTIVE'?'Sign in with an active M1 account.':e.message||'Could not verify this M1 package folder.'},400)}
  }
  if(actor&&path.startsWith('/api/review-preview/')&&(
   req.method==='GET'&&['status','workflows','das-callback'].includes(op)||
   req.method==='POST'&&op==='das-start'||
    req.method==='POST'&&['preview','begin','stage','upload-urls','upload-finish','handoff','submit','check','link-review','edit-package','cancel-edit','new-package','check-previous'].includes(op)
  ))return packageRoute(this.env,req,actor);
  if(req.method==='GET'){
   if(op==='das-callback')return back('?pilot=expired');
   if(op==='alerts-worker.js')return new Response(`
    self.addEventListener('push',event=>{
     const {id,assignment}=event.data.json();
     event.waitUntil(self.registration.showNotification(assignment?'M1 · New review request':'M1 · Review approved',{
      body:assignment?'Open M1 to see your review request.':'Open Document Control to check the approved review and filing status.',
      data:{assignment},tag:(assignment?'m1-review-':'m1-approval-')+id
     }));
    });
    self.addEventListener('notificationclick',event=>{
     event.notification.close();
     if(event.notification.data?.packageUpdate){
      event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(tabs=>{
       const form=tabs.find(tab=>new URL(tab.url).pathname==='/submit');
       return form?form.focus():self.clients.openWindow('/submit');
      }));
      return;
     }
     event.waitUntil(self.clients.openWindow(event.notification.data?.assignment?'/submit#assignments':'/submit#approvals'));
    });`,{headers:{'Content-Type':'application/javascript','Cache-Control':'no-cache'}});
   if(path==='/submit')return new Response(this.html,{headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' https://*.amazonaws.com; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'"}});
   if(path==='/api/forma/callback')return this.callback(req,url).catch(()=>back('?acc=failed'));
   if(path==='/api/review-preview/login')return this.login(url);
   if(path==='/api/review-preview/status')return json({connected:false});
   if(path==='/api/review-preview/workflows'){
    try{return json(await this.workflows())}catch{return json({error:'ACC workflows are temporarily unavailable.'},503)}
   }
  }
  if(req.method!=='POST')return json({error:'Request refused.'},403);
  if(path==='/api/review-preview/logout'){
   await this.sessions.end(read(req,'session'));
   const r=json({connected:false});r.headers.append('Set-Cookie',cookie('session','',0));return r;
  }
  if(path!=='/api/review-preview/preview')return json({error:'Sign in with Autodesk before submitting.'},401);
  try{
   const p=JSON.parse(new TextDecoder().decode(await body(req)));
   if(p.link){
    sourceFolder(p.link);
    return json({error:'Sign in with Autodesk to check your folder.'},401);
   }
   return json(await prepare(this.env,new ReviewAPS(this.env),p,{}));
  }catch(e){return json({error:e.message},400)}
 }
}

// Never use a pasted URL as an API endpoint. Resolve the folder up to the
// correct verified M1 root with the signed-in member's own ACC access.
export async function verifyPackageLink(client,side,value){
 const root={issued:'pLOvouW3RouxP1SFscvJNQ',approved:'jG0HNjsdQzSi0jUiGLOT2g'}[side];
 const id=sourceFolder(value),parts=[],seen=new Set();
 let current=id;
 while(current&&current!=='urn:adsk.wipemea:fs.folder:co.'+root){
  if(!root||current===ROOT||seen.has(current)||seen.size>=16)throw Error('Use a package folder under '+(side==='issued'?'4.1':'4.2')+'.');
  seen.add(current);
  const f=(await client.call(client.base+'/folders/'+encodeURIComponent(current))).data;
  const a=f?.attributes;
  if(f?.id!==current||f.type!=='folders'||!a?.name||a.hidden||a.extension?.data?.hidden||/^(archive|archived|superseded|obsolete)$/i.test(a.name))throw Error('Use an active M1 folder.');
  parts.unshift(a.name);
  current=f.relationships?.parent?.data?.id;
 }
 if(!current||parts.length<3||/^(drawings?|models?|reports?|specifications?|calculations?|pdf|dwg|rvt|ifc|nwc|excel|attachments?)$/i.test(parts.at(-1)))throw Error('Choose the package or revision folder, above the file types.');
 return {id,path:parts.join(' / ')};
}
