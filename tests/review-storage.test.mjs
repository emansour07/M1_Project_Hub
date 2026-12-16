import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {SQLiteStore} from '../cloudflare/store.mjs';

test('large APS review batches preserve unicode, atomic replacement and optimistic locking',async()=>{
 const db=new DatabaseSync(':memory:');
 const store=new SQLiteStore({
  sql:{exec(s,...args){const rows=db.prepare(s).all(...args);return {toArray:()=>rows};}},
  transactionSync(fn){db.exec('BEGIN');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}}
 });
 for(const key of ['m1/shared-snapshot-v2.json','m1/forma/job']){
  const body=JSON.stringify('a'.repeat(449998)+'🌐'+'测'.repeat(670000));
  const a=await store.put(key,body);
  assert.equal(JSON.stringify(await(await store.get(key)).json()),body);
  assert.equal(await store.put(key,'{}',{onlyIf:{etagMatches:'stale'}}),null);
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON review_parts BEGIN SELECT RAISE(ABORT,'test failure'); END;");
  await assert.rejects(store.put(key,body+' '),/test failure/);
  db.exec('DROP TRIGGER fail');
  const current=await store.get(key);
  assert.equal(current.etag,a.etag);
  assert.equal(JSON.stringify(await current.json()),body);
  await store.put(key,'{}',{onlyIf:{etagMatches:a.etag}});
  assert.equal(db.prepare('SELECT count(*) n FROM review_parts WHERE key=?').get(key).n,0);
  assert.deepEqual(await(await store.get(key)).json(),{});
 }
 db.close();
});
