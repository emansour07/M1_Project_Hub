import {digest} from './editor-auth.mjs';
import {ReviewAPS} from './review-pilot-aps.mjs';

const encoder=new TextEncoder();
export const sessionSeconds=12*60*60;
const renewBefore=120000;

export async function exchange(env,params){
 return fetch('https://developer.api.autodesk.com/authentication/v2/token',{
  method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),
  headers:{Authorization:'Basic '+btoa(env.M1_LOGIN_CLIENT_ID+':'+env.M1_LOGIN_CLIENT_SECRET),'Content-Type':'application/x-www-form-urlencoded'},
  body:new URLSearchParams(params)
 });
}
export function credentials(token){
 const ttl=Math.min(3600,Number(token.expires_in))-60;
 if(!token.access_token||!Number.isFinite(ttl)||ttl<=0)throw Error('Invalid Autodesk token response.');
 return {token:token.access_token,refresh:token.refresh_token||null,expires:Date.now()+ttl*1000};
}

// Only a digest of the random browser handle is indexed. Decrypting a record
// also requires the original HttpOnly handle and the server-side login secret.
async function cipher(env,handle){
 const raw=await crypto.subtle.digest('SHA-256',encoder.encode('m1-submit-v1:'+handle+':'+env.M1_LOGIN_CLIENT_SECRET));
 return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
}
async function encrypt(env,handle,data){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const bytes=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},await cipher(env,handle),encoder.encode(JSON.stringify(data))));
 return btoa(String.fromCharCode(...iv,...bytes));
}
async function decrypt(env,handle,payload){
 const bytes=Uint8Array.from(atob(payload),c=>c.charCodeAt(0));
 const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},await cipher(env,handle),bytes.slice(12));
 return JSON.parse(new TextDecoder().decode(raw));
}
function table(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS review_sessions (id TEXT PRIMARY KEY, until_ms INTEGER NOT NULL, payload TEXT NOT NULL)');
 return sql;
}
export function pruneReviewSessions(sql){
 table(sql).exec('DELETE FROM review_sessions WHERE until_ms<=?',Date.now());
}
export class ReviewSessions{
 pending=new Map();
 constructor(env){this.env=env}
 async create(handle,account){
  const until=account.refresh?Date.now()+sessionSeconds*1000:account.expires;
  const payload=await encrypt(this.env,handle,{...account,until});
  table(this.env.SQL).exec('INSERT INTO review_sessions VALUES(?,?,?)',await digest(handle),until,payload);
  return account.refresh?sessionSeconds:Math.max(0,Math.floor((until-Date.now())/1000));
 }
 async end(handle){
  if(handle)table(this.env.SQL).exec('DELETE FROM review_sessions WHERE id=?',await digest(handle));
 }
 async get(handle){
  if(!/^[a-f0-9]{64}$/.test(handle))return null;
  const id=await digest(handle);
  // A single pilot Durable Object owns these sessions. Concurrent tabs share
  // the refresh operation because Autodesk rotates refresh tokens.
  if(this.pending.has(id))return this.pending.get(id);
  const work=this.read(id,handle);
  this.pending.set(id,work);
  try{return await work}finally{this.pending.delete(id)}
 }
 async read(id,handle){
  const sql=table(this.env.SQL);
  const current=()=>sql.exec('SELECT payload FROM review_sessions WHERE id=? AND until_ms>?',id,Date.now()).toArray()[0]?.payload;
  const payload=current();
  if(!payload)return null;
  const expire=()=>{sql.exec('DELETE FROM review_sessions WHERE id=?',id);return null};
  let session;
  try{session=await decrypt(this.env,handle,payload)}catch{return expire()}
  if(session.until<=Date.now()||current()!==payload)return null;
  if(session.refresh&&session.expires-Date.now()<=renewBefore){
   try{await new ReviewAPS(this.env).activeSender(session.id,session.email)}
   catch(e){if(e.code==='M1_INACTIVE')return expire();throw e}
   if(current()!==payload)return null;
   const result=await exchange(this.env,{grant_type:'refresh_token',refresh_token:session.refresh});
   if(!result.ok){
    if(result.status===400||result.status===401)return expire();
    throw Error('Autodesk renewal unavailable.');
   }
   const fresh=credentials(await result.json());
   session={...session,...fresh,refresh:fresh.refresh||session.refresh};
   const updated=await encrypt(this.env,handle,session);
   // Never recreate a signed-out or expired session after a slow renewal.
   if(current()!==payload||session.until<=Date.now())return null;
   sql.exec('UPDATE review_sessions SET payload=? WHERE id=?',updated,id);
  }
  session.expires=Math.min(session.expires,session.until);
  return session.expires>Date.now()?session:expire();
 }
}
