import {ReviewAPS} from './review-pilot-aps.mjs';
import {isRfiWorkflow,sourceFolder} from './review-pilot-core.mjs';
import {prepare} from './review-pilot.mjs';
import {body} from './operations.mjs';
import {digest} from './editor-auth.mjs';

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
// This isolated instance holds short-lived viewer tokens in memory only. It never
// gives preview users the project's service identity for reading source files.
export class TeamPreview{
 sessions=new Map();
 constructor(env,html){this.env=env;this.html=html;}
 async login(url){
  if(!this.env.M1_LOGIN_CLIENT_ID||!this.env.M1_LOGIN_CLIENT_SECRET)return back('?acc=unavailable');
  const verifier=nonce(),state='preview_'+nonce();
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const challenge=btoa(String.fromCharCode(...new Uint8Array(hash))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const params=new URLSearchParams({response_type:'code',client_id:this.env.M1_LOGIN_CLIENT_ID,redirect_uri:url.origin+'/api/forma/callback',scope:'data:read',state,code_challenge:challenge,code_challenge_method:'S256'});
  const headers=new Headers({Location:auth+'/authorize?'+params,'Cache-Control':'no-store'});
  headers.append('Set-Cookie',cookie('login',state+'.'+verifier,600));
  return new Response(null,{status:303,headers});
 }
 async callback(req,url){
  const [state,verifier]=read(req,'login').split('.'),code=url.searchParams.get('code');
  if(!code||code.length>4000||state!==url.searchParams.get('state')||!/^preview_[a-f0-9]{64}$/.test(state)||!/^[a-f0-9]{64}$/.test(verifier))return back('?acc=failed');
  const r=await fetch(auth+'/token',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),headers:{Authorization:'Basic '+btoa(this.env.M1_LOGIN_CLIENT_ID+':'+this.env.M1_LOGIN_CLIENT_SECRET),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:url.origin+'/api/forma/callback',code_verifier:verifier})});
  if(!r.ok)return back('?acc=failed');
  const token=await r.json(),ttl=Math.min(1800,Number(token.expires_in)||0);
  if(!token.access_token||ttl<=0)return back('?acc=failed');
  const session=nonce(),key=await digest(session),response=back('?acc=connected');
  this.sessions.set(key,{token:token.access_token,expires:Date.now()+ttl*1000});
  response.headers.append('Set-Cookie',cookie('session',session,ttl));
  response.headers.append('Set-Cookie',cookie('login','',0));
  return response;
 }
 async workflows(){
  if(!this.list||this.until<Date.now()){
   const active=(await new ReviewAPS(this.env).workflows()).filter(w=>w.status==='ACTIVE');
   this.list=active.map(w=>({id:w.id,name:w.name,rfi:isRfiWorkflow(w)}));
   this.until=Date.now()+60000;
  }
  return this.list;
 }
 async run(req){
  const url=new URL(req.url),path=url.pathname;
  for(const [id,s] of this.sessions)if(s.expires<=Date.now())this.sessions.delete(id);
  if(!isTeamPreview(url))return json({error:'Unknown operation.'},404);
  if(req.method==='GET'){
   if(path==='/submit')return new Response(this.html,{headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"}});
   if(path==='/api/forma/callback')return this.callback(req,url).catch(()=>back('?acc=failed'));
   if(path==='/api/review-preview/login')return this.login(url);
   if(path==='/api/review-preview/status')return json({connected:this.sessions.has(await digest(read(req,'session')))});
   if(path==='/api/review-preview/workflows'){
    try{return json(await this.workflows())}catch{return json({error:'ACC workflows are temporarily unavailable.'},503)}
   }
  }
  if(req.method!=='POST'||req.headers.get('Origin')!==url.origin)return json({error:'Request refused.'},403);
  if(path==='/api/review-preview/logout'){
   this.sessions.delete(await digest(read(req,'session')));
   const r=json({connected:false});r.headers.append('Set-Cookie',cookie('session','',0));return r;
  }
  if(path!=='/api/review-preview/preview')return json({error:'Preview only. Live operations are disabled.'},403);
  try{
   const p=JSON.parse(new TextDecoder().decode(await body(req)));
   let reader=null;
   if(p.link){
    sourceFolder(p.link);
    const s=this.sessions.get(await digest(read(req,'session')));
    if(!s)return json({error:'Sign in with Autodesk to check your folder.'},401);
    reader=new ReviewAPS({});
    reader.token=async()=>s.token;
   }
   if(!(await this.workflows()).some(w=>w.id===p.workflow))return json({error:'Choose an active M1 workflow.'},400);
   return json(await prepare(this.env,new ReviewAPS(this.env),p,{reader}));
  }catch(e){return json({error:e.message},400)}
 }
}
