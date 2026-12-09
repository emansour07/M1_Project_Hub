import test from 'node:test';import assert from 'node:assert/strict';
import release from '../tidp-description-release.json' with {type:'json'};
import {updateTidpDescriptions} from '../tidp-descriptions.mjs';
test('description release only changes exact authorized files and verifies persisted values',async()=>{
 let saved=null,calls=[];const env={ACC_PROJECT_ID:'e80ed581-2f73-4b70-a8d1-f100b9b95f4d',BUCKET:{get:async()=>saved?{json:async()=>saved}:null,put:async(k,v)=>{saved=JSON.parse(v);}}};
 const first=release.find(x=>x.itemId),services={list:async()=>[{id:first.itemId,name:first.name},{id:'wrong',name:release[1].name}],token:async()=>'test',fetch:async(url,o)=>{calls.push(o.method||'GET');return new Response(JSON.stringify(o.method==='PATCH'?{}:{data:{attributes:{extension:{data:{description:first.description}}}}}));}};
 const result=await updateTidpDescriptions(env,services);assert.equal(result.done.length,1);assert.deepEqual(calls,['PATCH','GET']);
 await updateTidpDescriptions(env,services);assert.equal(calls.length,2);
 await assert.rejects(()=>updateTidpDescriptions({...env,ACC_PROJECT_ID:'other'},services),/Unexpected project/);
});
