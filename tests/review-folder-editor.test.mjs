import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {verifyPackageLink,TeamPreview} from '../review-preview.mjs';
import {packagePlan} from '../review-pilot-core.mjs';
import {accLink} from '../review-pilot-aps.mjs';
import {recordLinkChanges,addPackageLinks} from '../review-package-folders.mjs';
import {workflowNumbers} from '../delivery-gaps-ui.mjs';

const folder=n=>'urn:adsk.wipemea:fs.folder:co.'+n;
const root=folder('pLOvouW3RouxP1SFscvJNQ');
const stub={base:'/project',async call(path){
 const id=decodeURIComponent(path.split('/').at(-1));
 const data=[['R00','MVS'],['MVS','Structure'],['Structure','Stage'],['Stage','pLOvouW3RouxP1SFscvJNQ'],['Models','R00'],['gone','MVS']];
 const [name,parent]=data.find(([n])=>id===folder(n))||[];
 return {data:{id,type:'folders',attributes:{name,hidden:name==='gone'},relationships:{parent:{data:{id:folder(parent)}}}}};
}};
test('register path uses a real M1 package on the correct side, never a root or a type',async()=>{
 assert.deepEqual(await verifyPackageLink(stub,'issued',accLink(folder('R00'))),{id:folder('R00'),path:'Stage / Structure / MVS / R00'});
 for(const id of [root,folder('Stage'),folder('Structure'),folder('Models'),folder('gone')])await assert.rejects(verifyPackageLink(stub,'issued',accLink(id)));
 await assert.rejects(verifyPackageLink(stub,'approved',accLink(folder('R00'))));
 await assert.rejects(verifyPackageLink(stub,'issued','https://example.com/'));
 const url='https://app.test/api/review-preview/folder-links';
 const response=await new TeamPreview({},'').run(new Request(url,{method:'POST',headers:{Origin:'https://app.test'},body:'{}'}));
 assert.equal(response.status,401);
});
test('register corrections are per review and side, version checked, reversible and audited',async()=>{
 const db=new DatabaseSync(':memory:');
 const env={BUCKET:{async get(){return null}},SQL:{exec(q,...args){const s=db.prepare(q),result=s.all(...args);return {toArray:()=>result}}}};
 db.exec('CREATE TABLE review_directory(generation TEXT,page TEXT,body TEXT,PRIMARY KEY(generation,page))');
 const f={id:folder('R00'),path:'Stage / Structure / MVS / R00'};
 const rows={reviews:[{autodeskId:'A',files:[]},{autodeskId:'B',files:[]}]};
 assert.ok(recordLinkChanges(env.SQL,'A',0,{issued:f},'user','initial'));
 assert.equal(recordLinkChanges(env.SQL,'A',0,{issued:null},'other','initial'),false);
 await addPackageLinks(env,rows);
 assert.equal(rows.reviews[0].packageFolders.issued[0].id,f.id);
 assert.equal(rows.reviews[1].packageFolders.issued.length,0);
 assert.ok(recordLinkChanges(env.SQL,'A',1,{issued:null},'user','initial'));
 await addPackageLinks(env,rows);
 assert.equal(rows.reviews[0].packageFolders.issued.length,0);
 assert.equal(db.prepare('select count(*) n from review_link_changes').get().n,2);
 db.close();
});
test('draft corrections are limited to M1 folder choices and recheck identically before submission',()=>{
 const name='M1-102-SAP-MVS-42-AR002-DWG-MP-000001';
 const rows=[{scopeId:'Island-SG1',discipline:'STR',name}];
 const files=[{name:name+'-R00.pdf'}];
 const make=(key,edit)=>packagePlan(rows,files,'R00',{},key,undefined,undefined,edit);
 const plan=make('Island-SG1/42/ARCH',true);
 assert.ok(plan.paths.every(p=>p[3].endsWith('_Architecture')&&p.at(-1)==='R00'));
 assert.ok(plan.warnings.some(w=>w.rule==='folder'));
 assert.deepEqual(make(plan.key,plan.correctRoute),plan);
 for(const key of ['Island-SG1/05/ARCH','Island-SG1/42/other','fake/42/ARCH'])assert.throws(()=>make(key,true));
});
test('ARX WF and SAPAC WF de-duplicate formats without borrowing other stages or package references',()=>{
 assert.deepEqual(workflowNumbers({arxReviews:[{id:'33'},{id:'21'},{id:'21'}],workflows:[{reference:'9'},{reference:'#9'}],submissions:{arxSapac:{history:[{reference:'12'}]},sapacMace:{references:'777'}}}),['21, 33','9, 12']);
 assert.deepEqual(workflowNumbers({packageTracker:{reference:'78'}}),['','']);
});
