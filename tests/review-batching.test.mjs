import test from 'node:test';
import assert from 'node:assert/strict';
import {ReviewAPS} from '../review-pilot-aps.mjs';
import {stageLinked} from '../review-pilot.mjs';

function trial(){
 const counters={members:0,routes:0,rights:0,saves:0,reads:0,copies:0};
 const actual=['4.0_Review','4.1_Issued_For_Review','RIBA 4','Architecture','USA','R00'];
 const j={source:'rev',actor:'sender',plan:{revision:'R00',documents:[]},routes:[{actual,types:{Drawings:{id:'dest'}}}],
  files:Array.from({length:5},(_,i)=>({name:'sheet'+i+'.pdf',type:'Drawings',sourceFolder:'input',source:'dest',sourceId:'id'+i,sourceVersion:'v'+i}))};
 const sender={sourceContents:async()=>{counters.reads++;return j.files.map(f=>({id:f.sourceId,version:f.sourceVersion,name:f.name}))}};
 const writer={
  activeSender:async()=>{counters.members++;return {id:'sender'}},
  route:async()=>{counters.routes++;return {actual,id:'rev'}},
  typeFolder:async()=>({id:'dest'}),
  folderActions:async()=>{counters.rights++;return new Set(['VIEW','DOWNLOAD','PUBLISH'])},
  copy:async(folder,version)=>{counters.copies++;return {item:'copy'+version,version:'new'+version}}
 };
 const run=(index,batch=1)=>stageLinked(sender,j,new Request('https://example.test/stage?batch='+batch+'&index='+index),{},()=>counters.saves++,writer);
 return {run,counters,j,writer,sender};
}
test('a linked batch verifies shared destinations once and saves every individual copy',async()=>{
 const {run,counters,j}=trial();
 await run(0);
 assert.deepEqual(counters,{members:1,routes:1,rights:2,saves:4,reads:4,copies:4});
 assert.equal(j.files[4].version,undefined);
 await assert.rejects(run(0),/progress changed/);
 await run(4);
 assert.equal(counters.copies,5);
 assert.equal(counters.routes,2);
});
test('old form clients stage one file and changed permissions block subsequent batches',async()=>{
 const {run,counters,writer}=trial();
 await run(0,0);
 assert.equal(counters.copies,1);
 writer.folderActions=async()=>new Set(['VIEW']);
 await assert.rejects(run(1),/upload access/);
 assert.equal(counters.copies,1);
});
test('a changed source stops the batch and leaves the first receipt intact',async()=>{
 const {run,counters,sender,j}=trial();
 const load=sender.sourceContents;
 sender.sourceContents=async()=>{const a=await load();a[1].version='different';return a};
 await assert.rejects(run(0),/source changed/);
 assert.equal(counters.saves,1);
 assert.equal(j.files[0].version,'newv0');
 assert.equal(j.files[1].version,undefined);
});
test('folder reads share in-flight requests but recheck the folder on every later call',async()=>{
 let calls=0;
 const a=new ReviewAPS({},false,async()=>{calls++;return Response.json({data:[]})});
 a.token=async()=>'test';
 await Promise.all([a.contents('id'),a.contents('id'),a.contents('id')]);
 assert.equal(calls,1);
 await a.contents('id');
 assert.equal(calls,2);
});
