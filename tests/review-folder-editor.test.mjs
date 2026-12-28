import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TeamPreview} from '../review-preview.mjs';
import {packagePlan} from '../review-pilot-core.mjs';
import {workflowNumbers} from '../delivery-gaps-ui.mjs';

test('only draft review creation offers folder edits and the historical edit endpoint is unavailable',async()=>{
 const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
 const html=read('cloudflare/review-pilot.html');
 assert.match(html,/<section id="checkPanel">.*<button id="editFolders"/);
 assert.equal(html.match(/id="editFolders"/g).length,1);
 for(const s of [html,read('app.js')])assert.doesNotMatch(s,/submit\?folders=|Edit register folder links|Edit folder links/);
 const url='https://app.test/api/review-preview/folder-links';
 const response=await new TeamPreview({},'').run(new Request(url,{method:'POST',headers:{Origin:'https://app.test'},body:'{}'}));
 assert.equal(response.status,401);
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
