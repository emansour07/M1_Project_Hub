// No public route. Only an authorization-code grant can reach the M1 review endpoint.
// Never return bearer/refresh tokens, arbitrary provider responses or client secrets.
const project='e80ed581-2f73-4b70-a8d1-f100b9b95f4d';
// The private binding supplies the signed-in M1 sender. Verify the Autodesk identity again before posting.
const callback='https://m1-project-api.eslam-mansour.workers.dev/api/review-preview/das-callback';
const aps='https://developer.api.autodesk.com';
const reply=(result,extra={})=>Response.json({result,...extra},{headers:{'Cache-Control':'no-store'}});
const uuid=/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const hex=/^[0-9a-f]{64}$/;
const item=/^urn:adsk\.wipemea:fs\.file:vf\.[a-zA-Z0-9_-]+\?version=[1-9][0-9]*$/;
function payload(d){
 const b=d.body;
 if(!b||typeof b.name!=='string'||!b.name.trim()||b.name.length>255||typeof b.notes!=='string'||b.notes.length>500||
  !uuid.test(b.workflowId)||!Array.isArray(b.fileVersions)||!b.fileVersions.length||b.fileVersions.length>100||
  b.fileVersions.some(f=>!item.test(f?.urn))||new Set(b.fileVersions.map(f=>f.urn)).size!==b.fileVersions.length)return;
 const out={name:b.name,notes:b.notes,workflowId:b.workflowId,fileVersions:b.fileVersions.map(f=>({urn:f.urn}))};
 if(b.workflowOptions){
  const folderUrn=b.workflowOptions.copyFilesOptions?.folderUrn;
  if(!/^urn:adsk\.wipemea:fs\.folder:co\.[\w-]+$/.test(folderUrn))return;
  out.workflowOptions={copyFilesOptions:{folderUrn}};
 }
 return out;
}
export async function handle(request,env,transport=fetch){
 let posted=false;
 try{
  const team=env.M1_TEAM_REVIEWS==='enabled';
  if(request.method!=='POST'||!env.CLD_ID||!env.CLD_SECRET||(!team&&!env.M1_DAS_EMAIL))return reply('disabled');
  const d=await request.json();
  const sender=typeof d.email==='string'?d.email.trim().toLowerCase():'';
  if(d.project!==project||!sender||(!team&&sender!==env.M1_DAS_EMAIL)||typeof d.actor!=='string'||!d.actor||!hex.test(d.state))return reply('denied');
  if(request.url==='https://internal/start'&&/^[\w-]{43}$/.test(d.challenge)){
   const qs=new URLSearchParams({response_type:'code',client_id:env.CLD_ID,redirect_uri:callback,
    scope:'user-profile:read data:write',state:d.state,code_challenge:d.challenge,code_challenge_method:'S256'});
   return reply('login',{url:aps+'/authentication/v2/authorize?'+qs});
  }
  const body=payload(d);
  if(request.url!=='https://internal/finish'||!body||typeof d.code!=='string'||!d.code||d.code.length>4000||!hex.test(d.verifier))return reply('denied');
  const call=(url,options)=>transport(url,{...options,redirect:'manual',signal:AbortSignal.timeout(20000)});
  const token=await call(aps+'/authentication/v2/token',{method:'POST',headers:{
   Authorization:'Basic '+btoa(env.CLD_ID+':'+env.CLD_SECRET),'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({grant_type:'authorization_code',code:d.code,redirect_uri:callback,code_verifier:d.verifier})});
  if(!token.ok)return reply('auth');
  const {access_token}=await token.json();
  if(!access_token)return reply('auth');
  const Authorization='Bearer '+access_token;
  const me=await call('https://api.userprofile.autodesk.com/userinfo',{headers:{Authorization}});
  if(!me.ok)return reply('auth');
  const u=await me.json();
  if(!u.sub||u.sub!==d.actor||u.email_verified!==true||u.email?.toLowerCase()!==sender)return reply('identity');
  posted=true;
  const r=await call(aps+'/construction/reviews/v1/projects/'+project+'/reviews',{method:'POST',
   headers:{Authorization,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const ref=r.headers.get('x-request-id')||r.headers.get('x-ads-request-id');
  if([400,401,403,404,422].includes(r.status))return reply('refused',{status:r.status,reference:uuid.test(ref)?ref:null});
  if(!r.ok)return reply('unknown');
  const created=await r.json();
  if(!uuid.test(created.id))return reply('unknown');
  return reply('created',{id:created.id});
 }catch{return reply(posted?'unknown':'auth')}
}
export default {fetch(req,env){return handle(req,env)}};
