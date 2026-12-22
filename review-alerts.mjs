import {buildPushHTTPRequest} from '@pushforge/builder';
import {ReviewAPS,accLink} from './review-pilot-aps.mjs';
import {PROJECT} from './operations-aps.mjs';
import {body} from './operations.mjs';

// One private inbox in the M1 review Durable Object. Never derive the recipient
// from a browser field, a workflow title or the package sender.
export const manager='Kamran Shabbir';
export function isManager(members,account){
 const matches=members.filter(m=>m.status?.toLowerCase()==='active'&&/^[^\s@]+@arx\.ing$/i.test(m.email)&&
  [m.name,[m.firstName,m.lastName].join(' ')].some(s=>s?.trim().replace(/\s+/g,' ').toLowerCase()===manager.toLowerCase()));
 const m=matches.length===1&&matches[0];
 return !!(m&&account.id&&m.email.toLowerCase()===account.email&&(!m.autodeskId||m.autodeskId===account.id));
}
const rows=(sql,q,...args)=>sql.exec(q,...args).toArray();
function init(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS dc_config(k TEXT PRIMARY KEY,v TEXT NOT NULL)');
 sql.exec('CREATE TABLE IF NOT EXISTS dc_notices(id TEXT PRIMARY KEY,stamp INTEGER NOT NULL,details TEXT NOT NULL,seen INTEGER DEFAULT 0)');
 sql.exec('CREATE TABLE IF NOT EXISTS dc_devices(endpoint TEXT PRIMARY KEY,account TEXT NOT NULL,subscription TEXT NOT NULL)');
 sql.exec('CREATE TABLE IF NOT EXISTS dc_queue(id TEXT,endpoint TEXT,attempt INTEGER DEFAULT 0,next INTEGER DEFAULT 0,PRIMARY KEY(id,endpoint))');
 sql.exec("INSERT OR IGNORE INTO dc_config VALUES('since',?)",String(Date.now()));
 return Number(config(sql,'since'));
}
const config=(sql,k)=>rows(sql,'SELECT v FROM dc_config WHERE k=?',k)[0]?.v;
const set=(sql,k,v)=>sql.exec('INSERT OR REPLACE INTO dc_config VALUES(?,?)',k,String(v));
const isoTime=t=>typeof t==='number'?t:Date.parse(t);
function record(sql,id,stamp,details,tracked){
 const existing=rows(sql,'SELECT details FROM dc_notices WHERE id=?',id)[0];
 if(existing){
  if(tracked&&existing.details!==JSON.stringify(details))sql.exec('UPDATE dc_notices SET details=? WHERE id=?',JSON.stringify(details),id);
  return;
 }
 sql.exec('INSERT INTO dc_notices(id,stamp,details) VALUES(?,?,?)',id,stamp,JSON.stringify(details));
 sql.exec('INSERT OR IGNORE INTO dc_queue(id,endpoint) SELECT ?,endpoint FROM dc_devices',id);
}
export function trackApproval(sql,j){
 if(!j.approvalConfirmed||!j.reviewId||!j.approvedAt||!j.files?.length)return;
 const stamp=isoTime(j.approvedAt);
 if(!Number.isFinite(stamp)||stamp<init(sql))return;
 const ready=['approved','complete'].includes(j.state);
 const filing=ready?'Verified in 4.2':j.state==='removed'?'Copies removed':j.state==='attention'?'Check 4.2':'4.2 verification pending';
 record(sql,j.reviewId,stamp,{number:j.number,name:j.name,workflow:j.workflow.name,count:j.files.length,
  filing,target:ready&&j.target?accLink(j.target):null},true);
}

// Reviews started directly in ACC are discovered from the regular project sync.
// Only authoritative ACC decisions can generate an alert, never a text label.
export async function scanApprovals(sql,read,aps){
 const since=init(sql);
 if(!read||Number(config(sql,'scan')||0)>Date.now()-50000)return;
 const closed=await read(since);
 set(sql,'scan',Date.now());
 let remaining=8;
 const done=new Set(rows(sql,'SELECT id FROM dc_notices').map(r=>r.id));
 const delays=new Map(rows(sql,"SELECT k,v FROM dc_config WHERE k LIKE 'skip:%'").map(r=>[r.k.slice(5),Number(r.v)]));
 for(const id of new Set(closed)){
  if(!id||done.has(id)||delays.get(id)>Date.now())continue;
  if(remaining--<=0)break;
  try{
   const r=await aps.review(id),stamp=isoTime(r.approvedAt);
   if(r.id!==id||r.status!=='CLOSED'||r.archived||!Number.isFinite(stamp)||stamp<since){
    set(sql,'skip:'+id,Date.now()+3600000);continue;
   }
   const files=await aps.versions(id);
   if(files.some(f=>f.approveStatus?.value==='REJECTED')){set(sql,'skip:'+id,Number.MAX_SAFE_INTEGER);continue}
   if(files.length&&files.every(f=>f.urn&&f.approveStatus?.value==='APPROVED'))
    record(sql,id,stamp,{number:r.sequenceId,name:r.name,count:files.length,filing:'Check filing in ACC'},false);
   else set(sql,'skip:'+id,Date.now()+900000);
  }catch(e){
   set(sql,'skip:'+id,Date.now()+300000);
   if(e.status===429)break;
  }
 }
}
async function vapid(sql){
 if(!config(sql,'vapid')){
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const jwk=await crypto.subtle.exportKey('jwk',pair.privateKey);
  const raw=await crypto.subtle.exportKey('raw',pair.publicKey);
  sql.exec("INSERT OR IGNORE INTO dc_config VALUES('vapid',?)",JSON.stringify({jwk,publicKey:Array.from(new Uint8Array(raw))}));
 }
 return JSON.parse(config(sql,'vapid'));
}
export function validEndpoint(endpoint){
 if(typeof endpoint!=='string'||endpoint.length>2048)return false;
 let u;try{u=new URL(endpoint)}catch{return false}
 return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&u.pathname.length>1&&
  (/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com)$/.test(u.hostname)||
   /^([a-z0-9-]+\.)+notify\.windows\.com$/.test(u.hostname));
}
function remove(sql,endpoint){
 sql.exec('DELETE FROM dc_devices WHERE endpoint=?',endpoint);
 sql.exec('DELETE FROM dc_queue WHERE endpoint=?',endpoint);
}
const json=(v,s=200)=>Response.json(v,{status:s,headers:{'Cache-Control':'private, no-store'}});
export async function alertRoute(env,req,session){
 if(!session?.dc||!session.id)return json({error:'Sign in as the M1 DC specialist.'},403);
 const sql=env.SQL;
 init(sql);
 if(req.method==='POST'){
  try{
   const p=JSON.parse(new TextDecoder().decode(await body(req,4096)));
   if(p.action==='read'&&typeof p.id==='string'){
    sql.exec('UPDATE dc_notices SET seen=1 WHERE id=?',p.id);
    sql.exec('DELETE FROM dc_queue WHERE id=?',p.id);
   }else if(p.action==='remove'&&validEndpoint(p.endpoint))remove(sql,p.endpoint);
   else if(p.action==='subscribe'&&validEndpoint(p.endpoint)&&/^[\w-]{87}$/.test(p.keys?.p256dh)&&/^[\w-]{22}$/.test(p.keys?.auth)){
    if(rows(sql,'SELECT endpoint FROM dc_devices WHERE endpoint<>?',p.endpoint).length>=8)return json({error:'Disconnect an older device first.'},409);
    sql.exec('INSERT OR REPLACE INTO dc_devices VALUES(?,?,?)',p.endpoint,JSON.stringify({id:session.id,email:session.email}),
     JSON.stringify({endpoint:p.endpoint,keys:{p256dh:p.keys.p256dh,auth:p.keys.auth}}));
   }else return json({error:'Invalid alert request.'},400);
  }catch{return json({error:'Could not update approval alerts.'},400)}
 }
 const items=rows(sql,'SELECT * FROM dc_notices ORDER BY seen ASC,stamp DESC LIMIT 100').map(r=>({
  ...JSON.parse(r.details),id:r.id,at:r.stamp,read:!!r.seen,review:'https://acc.autodesk.eu/docs/reviews/projects/'+PROJECT+'/reviews/'+encodeURIComponent(r.id)
 }));
 return json({items,unread:rows(sql,'SELECT COUNT(*) AS n FROM dc_notices WHERE seen=0')[0].n,publicKey:(await vapid(sql)).publicKey});
}
export async function dispatchAlerts(env,transport=fetch,aps=new ReviewAPS(env)){
 const sql=env.SQL;
 init(sql);
 const queue=rows(sql,'SELECT q.*,d.account,d.subscription FROM dc_queue q JOIN dc_devices d USING(endpoint) WHERE next<=? ORDER BY next LIMIT 10',Date.now());
 if(!queue.length)return;
 const members=await aps.managers();
 const choices=members.find(m=>m.key===manager)?.options;
 if(!choices||choices.length!==1)return;
 const keys=await vapid(sql);
 for(const n of queue){
  const account=JSON.parse(n.account);
  if(choices[0].email!==account.email||choices[0].id&&choices[0].id!==account.id){remove(sql,n.endpoint);continue}
  await pushDevice(sql,n,keys,transport,false,()=>remove(sql,n.endpoint));
 }
}
export async function pushKeys(sql){
 init(sql);
 return vapid(sql);
}
export async function pushDevice(sql,n,keys,transport,assignment,forget){
 const table=assignment?'review_queue':'dc_queue';
  if(!rows(sql,'UPDATE '+table+' SET next=? WHERE id=? AND endpoint=? AND next<=? RETURNING id',Date.now()+120000,n.id,n.endpoint,Date.now()).length)return;
  let status;
  try{
   const subscription=JSON.parse(n.subscription);
   if(!validEndpoint(n.endpoint)||n.endpoint!==subscription.endpoint){forget();return}
   const push=await buildPushHTTPRequest({privateJWK:keys.jwk,subscription,
    message:{payload:{id:n.id,assignment},adminContact:'mailto:eslam.mansour@arx.ing'}});
   const r=await transport(n.endpoint,{method:'POST',headers:push.headers,body:push.body,redirect:'error',signal:AbortSignal.timeout(8000)});
   status=r.status;
  }catch{status=503}
  if([404,410].includes(status))forget();
  else if(status>=200&&status<300||n.attempt>=5)sql.exec('DELETE FROM '+table+' WHERE id=? AND endpoint=?',n.id,n.endpoint);
  else sql.exec('UPDATE '+table+' SET attempt=attempt+1,next=? WHERE id=? AND endpoint=?',Date.now()+60000*2**n.attempt,n.id,n.endpoint);
}
