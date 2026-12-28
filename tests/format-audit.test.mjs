import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {syncFormats,formatSnapshot} from '../format-audit.mjs';import {sources} from '../sources.mjs';
function environment(){const db=new DatabaseSync(':memory:'),objects=new Map();const env={ACC_PROJECT_ID:'test',SQL:{exec(query,...args){const stmt=db.prepare(query);const rows=stmt.columns().length?stmt.all(...args):(stmt.run(...args),[]);return {toArray:()=>rows};}},BUCKET:{async get(key){return objects.has(key)?{json:async()=>JSON.parse(objects.get(key))}:null;},async put(key,value){objects.set(key,value);return {etag:'x'};}}};objects.set('m1/scope',JSON.stringify({rows:[],source:{version:1}}));objects.set('m1/workbooks/tidp',JSON.stringify({rows:[{existing:'A48',proposed:'CRA'}]}));objects.set('m1/workbooks/tracker',JSON.stringify({rows:[]}));return {env,objects,db};}

const folder=(id,name)=>({id,type:'folders',attributes:{name}});
test('format audit only publishes complete folder trees and respects the request budget',async()=>{
 const {env,objects,db}=environment();let count=0;
 const read=async path=>{count++;const id=decodeURIComponent(path.split('/folders/')[1].split('/contents')[0]);return {data:id===sources.progress1?Array.from({length:25},(_,i)=>folder('audit'+i,'Model '+i)):[]};};
 assert.equal((await syncFormats(env,read,async()=>'test')).updating,true);assert.equal(count,18);assert.equal(await formatSnapshot(env),null);
 const state=JSON.parse(objects.get('m1/formats/state'));state.nextBatch=0;objects.set('m1/formats/state',JSON.stringify(state));
 assert.equal((await syncFormats(env,read,async()=>'test')).updating,false);assert.ok((await formatSnapshot(env)).checkedAt);db.close();
});
test('format audit retains a previous snapshot and honors Retry-After after errors',async()=>{
 const {env,objects,db}=environment();objects.set('m1/formats/state',JSON.stringify({published:'old',checkedAt:123}));let calls=0;const until=Date.now()+600000;
 await assert.rejects(()=>syncFormats(env,async()=>{calls++;const e=Error('Provider limit');e.retryAt=until;throw e;},async()=>'test'));
 assert.equal((await formatSnapshot(env)).checkedAt,123);const before=calls;await syncFormats(env,async()=>{calls++;return {data:[]};},async()=>'test');assert.equal(calls,before);assert.ok(JSON.parse(objects.get('m1/formats/state')).nextBatch>=until);db.close();
});

test('dedicated format requests cap reads at 36 and never inherit the larger review budget',async()=>{
 const {env,objects,db}=environment();let count=0;const read=async path=>{count++;const id=decodeURIComponent(path.split('/folders/')[1].split('/contents')[0]);return {data:id===sources.progress1?Array.from({length:60},(_,i)=>folder('dedicated'+i,'Model '+i)):[]};};
 assert.equal((await syncFormats(env,read,async()=>'test',100)).updating,true);assert.equal(count,36);assert.equal(await formatSnapshot(env),null);db.close();
});
import {attachPackageFolders,addPackageLinks,lineage} from '../review-package-folders.mjs';
test('register resolves source identities and matching revision folders, omitting ambiguous names, roots and archives',()=>{
 const id=s=>'urn:adsk.wipemea:fs.folder:co.'+s;
 const src=['4.1_Issued_For_Review','4.1.2_RIBA_4','4.1.2.1_Architecture','MVS','R00'];
 const dst=['4.2_Approved_Review','4.2.2_RIBA_4','4.2.2.1_Architecture','MVS','R00'];
 const file=lineage('urn:adsk.wipemea:fs.file:vf.abc?version=12');
 assert.equal(file,'urn:adsk.wipemea:dm.lineage:abc');
 const pages=[{id:id('root'),path:src.slice(0,1),files:[['a','test.pdf']]},
 {id:id('a'),path:src,files:[]},{id:id('b'),path:dst,files:[]},
 {id:id('models'),path:[...src,'Models'],files:[[file,'test.rvt']]},
 {id:id('other'),path:[...src.slice(0,-1),'R01'],files:[['x','test.rvt']]},
 {id:id('archive'),path:[...dst,'Archive'],files:[['z','test.pdf']]}];
 const rows=[{files:[{name:'test.rvt',sourceItem:file}]},{files:[{name:'test.rvt'},{name:'test.pdf'}]}];
 attachPackageFolders(rows,pages);
 assert.equal(rows[0].packageFolders.issued[0].id,id('a'));
 assert.equal(rows[0].packageFolders.approved[0].id,id('b'));
 assert.deepEqual(rows[1].packageFolders,{issued:[],approved:[]});
 assert.ok(!('sourceItem' in rows[0].files[0]));
});
test('register directory includes PDFs and empty mirrored folders without changing the model scan',async()=>{
 const {env,db}=environment(),id=s=>'urn:adsk.wipemea:fs.folder:co.'+s;
 const read=async path=>{
  const f=decodeURIComponent(path.split('/folders/')[1].split('/contents')[0]);
  if(f.endsWith('kWJCSblxQaaYrIWQVDZeow'))return {data:[folder(id('one'),'4.1_Issued_For_Review'),folder(id('two'),'4.2_Approved_Review')]};
  if([id('one'),id('two')].includes(f))return {data:[folder(f+'Stage','Stage')]};
  if(f.endsWith('Stage'))return {data:[folder(f+'A','MVS')]};
  return {data:f===id('oneStageA')?[{type:'items',id:'pdf',attributes:{name:'AR002.pdf'}}]:[]};
 };
 await syncFormats(env,read,async()=>'test');
 const current={reviews:[{files:[{name:'ar002.PDF'}]}]};
 await addPackageLinks(env,current);
 const folders=current.reviews[0].packageFolders;
 assert.equal(folders.issued[0].id,id('oneStageA'));assert.equal(folders.approved[0].id,id('twoStageA'));
 assert.equal((await formatSnapshot(env)).files.length,0);
 db.close();
});
