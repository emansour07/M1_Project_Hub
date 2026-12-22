import {OperationsAPS,PROJECT} from './operations-aps.mjs';
import {body} from './operations.mjs';
import {pushKeys,pushDevice,validEndpoint} from './review-alerts.mjs';

const rows=(sql,q,...args)=>sql.exec(q,...args).toArray();
const directory=env=>new OperationsAPS(env,['account:read']);
const active=m=>m.status?.toLowerCase()==='active'&&!!m.autodeskId;
function init(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS review_notices(account TEXT,id TEXT,stamp INTEGER,details TEXT,seen INTEGER DEFAULT 0,PRIMARY KEY(account,id))');
 sql.exec('CREATE TABLE IF NOT EXISTS review_devices(endpoint TEXT PRIMARY KEY,account TEXT,subscription TEXT)');
 sql.exec('CREATE TABLE IF NOT EXISTS review_queue(id TEXT,endpoint TEXT,attempt INTEGER DEFAULT 0,next INTEGER DEFAULT 0,PRIMARY KEY(id,endpoint))');
}

// Use assignments returned by ACC, never names or recipients passed by the sender.
// ACC Reviews can return a numeric group identifier instead of a project UUID.
export function recipients(review,members){
 const ids=new Set(),eligible=members.filter(active);
 let missing=0;
 const assignments=review.nextActionBy?[review.nextActionBy]:[review.nextActionByKey,review.nextActionByOptional].filter(Boolean);
 function include(list,keys){
  for(const ref of list||[]){
   const id=String(ref?.autodeskId||ref?.id||'');
   const matches=id?eligible.filter(m=>keys(m).some(k=>k&&String(k)===id)):[];
   if(!matches.length)missing++;
   for(const m of matches)ids.add(m.autodeskId);
  }
 }
 for(const a of assignments){
  const c=a.candidates||{};
  include([...(a.claimedBy||[]),...(c.users||[])],m=>[m.autodeskId,m.id]);
  include(c.roles,m=>[...m.roleIds||[],...(m.roles||[]).flatMap(r=>[r.id,r.roleGroupId])]);
  include(c.companies,m=>[m.companyId,m.companyGroupId]);
 }
 return {ids,missing};
}

// Only new, verified submissions opt into this process. The existing review check
// retries a failed roster lookup without replaying the ACC submission.
export async function invite(env,j,r,api=directory(env)){
 const old=j.invitation;
 if(old&&old.state!=='pending')return;
 const step=old?.step||r.currentStepId||null;
 const notice=j.invitation={state:'pending',step,count:old?.count||0,attempt:(old?.attempt||0)+1};
 try{
  if(!r.id||r.id!==j.reviewId||r.workflowId!==j.workflow.id||r.sequenceId!==j.number)throw Error('Unverified review');
  if(r.archived||r.status==='CLOSED'||step&&r.currentStepId&&step!==r.currentStepId){
   notice.state='ended';return;
  }
  if(r.status!=='OPEN'||!(r.nextActionBy||r.nextActionByKey||r.nextActionByOptional))throw Error('No assignment yet');
  const {ids,missing}=recipients(r,await api.members());
  const sql=env.SQL;
  init(sql);
  const details=JSON.stringify({number:j.number,name:j.name,workflow:j.workflow.name,count:j.files.length});
  for(const id of ids){
   const inserted=rows(sql,'INSERT OR IGNORE INTO review_notices(account,id,stamp,details) VALUES(?,?,?,?) RETURNING id',id,r.id,Date.now(),details);
   if(inserted.length)sql.exec('INSERT OR IGNORE INTO review_queue(id,endpoint) SELECT ?,endpoint FROM review_devices WHERE account=?',r.id,id);
  }
  notice.count=rows(sql,'SELECT COUNT(*) AS n FROM review_notices WHERE id=?',r.id)[0].n;
  if(ids.size&&!missing)notice.state='posted';
 }catch{
  // An alert failure cannot turn an accepted review into another submit attempt.
 }
 if(notice.state==='pending'&&notice.attempt>=5)notice.state='attention';
}
function forget(sql,endpoint){
 sql.exec('DELETE FROM review_queue WHERE endpoint=?',endpoint);
 sql.exec('DELETE FROM review_devices WHERE endpoint=?',endpoint);
}
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store'}});
export async function inbox(env,req,session){
 if(!session?.id)return json({error:'Sign in to M1.'},403);
 const sql=env.SQL,id=session.id;
 init(sql);
 if(req.method==='POST'){
  try{
   const p=JSON.parse(new TextDecoder().decode(await body(req,4096)));
   if(p.action==='status'&&validEndpoint(p.endpoint)){
    return json({subscribed:!!rows(sql,'SELECT 1 FROM review_devices WHERE endpoint=? AND account=?',p.endpoint,id).length});
   }
   if(p.action==='read'&&typeof p.id==='string'){
    sql.exec('UPDATE review_notices SET seen=1 WHERE account=? AND id=?',id,p.id);
    sql.exec('DELETE FROM review_queue WHERE id=? AND endpoint IN (SELECT endpoint FROM review_devices WHERE account=?)',p.id,id);
   }else if(validEndpoint(p.endpoint)&&p.action==='remove'){
    if(rows(sql,'SELECT 1 FROM review_devices WHERE endpoint=? AND account=?',p.endpoint,id).length)forget(sql,p.endpoint);
   }else if(validEndpoint(p.endpoint)&&p.action==='subscribe'&&/^[\w-]{87}$/.test(p.keys?.p256dh)&&/^[\w-]{22}$/.test(p.keys?.auth)){
    if(rows(sql,'SELECT endpoint FROM review_devices WHERE account=? AND endpoint<>?',id,p.endpoint).length>=8)return json({error:'Disconnect an older device first.'},409);
    if(rows(sql,'SELECT 1 FROM review_devices WHERE endpoint=? AND account<>?',p.endpoint,id).length)forget(sql,p.endpoint);
    sql.exec('INSERT OR REPLACE INTO review_devices VALUES(?,?,?)',p.endpoint,id,JSON.stringify({endpoint:p.endpoint,keys:{p256dh:p.keys.p256dh,auth:p.keys.auth}}));
   }else return json({error:'Invalid alert request.'},400);
  }catch{return json({error:'Could not update review alerts.'},400)}
 }
 const items=rows(sql,'SELECT * FROM review_notices WHERE account=? ORDER BY seen,stamp DESC LIMIT 100',id).map(n=>({
  ...JSON.parse(n.details),id:n.id,at:n.stamp,read:!!n.seen,review:'https://acc.autodesk.eu/docs/reviews/projects/'+PROJECT+'/reviews/'+encodeURIComponent(n.id)
 }));
 return json({items,unread:rows(sql,'SELECT COUNT(*) AS n FROM review_notices WHERE account=? AND seen=0',id)[0].n,
  publicKey:(await pushKeys(sql)).publicKey});
}
export async function dispatchInvitations(env,transport=fetch,api=directory(env)){
 const sql=env.SQL;
 init(sql);
 const queue=rows(sql,'SELECT q.*,d.account,d.subscription FROM review_queue q JOIN review_devices d USING(endpoint) WHERE next<=? ORDER BY next LIMIT 10',Date.now());
 if(!queue.length)return;
 const members=new Set((await api.members()).filter(active).map(m=>m.autodeskId));
 const keys=await pushKeys(sql);
 for(const n of queue){
  if(!members.has(n.account)){forget(sql,n.endpoint);continue}
  if(!rows(sql,'SELECT 1 FROM review_devices d JOIN review_notices a USING(account) WHERE d.endpoint=? AND d.account=? AND a.id=? AND a.seen=0',n.endpoint,n.account,n.id).length)continue;
  await pushDevice(sql,n,keys,transport,true,()=>forget(sql,n.endpoint));
 }
}
