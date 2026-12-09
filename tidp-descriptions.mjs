// One-time, owner-authorized metadata release for the backed-up December 9 TIDPs.
// Fixed project, folder, item IDs and names; no user-supplied mutation endpoint.
import release from './tidp-description-release.json' with {type:'json'};
import {listTidps} from './tidp-sync.mjs';
import {descriptionWriteToken} from './ssa.mjs';
const PROJECT='e80ed581-2f73-4b70-a8d1-f100b9b95f4d',KEY='m1/tidp-description-release/2026-12-09';
export async function descriptionStatus(env){return await(await env.BUCKET.get(KEY))?.json()||{complete:false,done:[],total:release.length};}
export async function updateTidpDescriptions(env,services={}){
 try{return await applyDescriptions(env,services);}catch(e){const state=await descriptionStatus(env);await env.BUCKET.put(KEY,JSON.stringify({...state,lastError:e.message,checkedAt:new Date().toISOString()}));throw e;}
}
async function applyDescriptions(env,services={}){
 if(env.ACC_PROJECT_ID?.replace(/^b\./,'')!==PROJECT)throw Error('Unexpected project for TIDP metadata release.');
 const state=await descriptionStatus(env);if(state.complete)return state;
 const files=await(services.list||listTidps)(env),done=new Set(state.done.map(x=>x.name));
 const pending=release.filter(x=>!done.has(x.name));
 const available=pending.map(x=>({expected:x,file:files.find(f=>f.name===x.name&&(!x.itemId||f.id===x.itemId))})).filter(x=>x.file);
 state.checkedAt=new Date().toISOString();state.lastError=null;state.waiting=pending.filter(x=>!available.some(a=>a.expected.name===x.name)).map(x=>({name:x.name,reason:files.some(f=>f.name===x.name)?'Item identity changed; verification required':'Waiting for ACC filename synchronization'}));
 await env.BUCKET.put(KEY,JSON.stringify(state));
 if(!available.length)return state;
 const token=await(services.token||descriptionWriteToken)(env),request=services.fetch||fetch;
 for(const {expected,file} of available.slice(0,8)){
  const url='https://developer.api.autodesk.com/data/v1/projects/b.'+PROJECT+'/items/'+encodeURIComponent(file.id);
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/vnd.api+json'};
  const r=await request(url,{method:'PATCH',redirect:'manual',signal:AbortSignal.timeout(20000),headers,body:JSON.stringify({jsonapi:{version:'1.0'},data:{type:'items',id:file.id,attributes:{extension:{data:{description:expected.description}}}}})});
  if(!r.ok)throw Error('TIDP description update failed ('+r.status+').');
  const check=await request(url,{headers,redirect:'manual',signal:AbortSignal.timeout(20000)});
  if(!check.ok)throw Error('TIDP description could not be verified.');
  const value=await check.json();
  if(value.data?.attributes?.extension?.data?.description!==expected.description)throw Error('ACC description differs from the approved description.');
  state.done.push({name:expected.name,itemId:file.id,description:expected.description,verifiedAt:new Date().toISOString()});
  state.complete=state.done.length===release.length;state.total=release.length;
  await env.BUCKET.put(KEY,JSON.stringify(state));
 }
 return state;
}
