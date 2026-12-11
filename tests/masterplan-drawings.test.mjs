import test from 'node:test';
import assert from 'node:assert/strict';
import {referencePlan,referencePublishedAt} from '../masterplan-reference.mjs';
import {drawingLayout,drawingPanel,cgiCompanyLayer,masterplanView,infrastructureItems,infrastructurePanel} from '../masterplan-drawing-ui.mjs';
test('reviewed drawing snapshot has two regions, printed coordinates and table levels',()=>{
 const island=referencePlan('Island'),main=referencePlan('Mainland');
 assert.equal(island.assets.length,18);assert.equal(main.assets.length,11);
 assert.equal(island.assets.some(a=>a.id==='Island-A51'),false);
 const ids=new Set();let corners=0,levels=0;
 for(const p of [island,main])for(const a of p.assets){assert.ok(!ids.has(a.id));ids.add(a.id);assert.ok(a.x>=0&&a.x<=100&&a.y>=0&&a.y<=100);corners+=a.drawing.corners.length;levels+=Number(a.drawing.levels.length>0);for(const c of a.drawing.corners){assert.ok(Number.isFinite(Number(c.east)));assert.ok(Number.isFinite(Number(c.north)));}assert.ok(a.drawing.footprint.length>=4);}
 assert.equal(corners,45);assert.equal(levels,22);
 const wp=main.assets.find(a=>a.id==='Mainland-WP1');assert.equal(wp.drawing.levels[0].ffl,'-0.008');assert.equal(wp.drawing.taggedFfl,'5.749');assert.ok(wp.drawing.notes.some(n=>n.includes('differs')));
 const wt1=main.assets.find(a=>a.id==='Mainland-WT1');assert.equal(wt1.drawing.levels[0].road,'5.345');assert.equal(wt1.drawing.corners[0].east,'323839.766');
 const wt2=main.assets.find(a=>a.id==='Mainland-WT2');assert.equal(wt2.drawing.levels[0].road,'4.871');assert.equal(wt2.drawing.corners[0].east,'323769.804');
 assert.equal(main.assets.find(a=>a.id==='Mainland-DI1').drawing.corners[0].east,'323775.132');
 assert.equal(main.assets.find(a=>a.id==='Mainland-FP1').drawing.corners[0].east,'323799.002');
});
test('later owner plan takes precedence, legacy plan storage is not mutated',()=>{const old={revision:4,updatedAt:1,assets:[]};assert.equal(referencePlan('Island',old).revision,4);assert.deepEqual(old.assets,[]);const latest={...old,updatedAt:referencePublishedAt+1};assert.equal(referencePlan('Island',latest),latest);});
test('CGI colours use current assignments and only scoped buildings; the viewer has no mode switch',()=>{
 const p=referencePlan('Island'),before=JSON.stringify(p);
 const blue=cgiCompanyLayer(p,0,()=>({party:'Company A',color:'#123abc'}));
 const orange=cgiCompanyLayer(p,0,()=>({party:'Company B',color:'#aa7711'}));
 assert.equal((blue.match(/class="asset-shape cgi-roof"/g)||[]).length,16);
 assert.match(blue,/--company-color:#123abc/);assert.match(orange,/--company-color:#aa7711/);
 assert.ok(!orange.includes('#123abc'));assert.ok(!blue.includes('context-Island-PSS1'));
 assert.match(blue,/data-scope-id="Island-A33"/);assert.equal(JSON.stringify(p),before);
 const view=masterplanView(p,0,()=>({party:'Company A',color:'#123abc'}),'');
 assert.ok(!view.includes('data-plan-mode'));assert.ok(!view.includes('Source drawing'));assert.match(view,/<aside class="plan-inspector" hidden/);assert.match(view,/data-close-plan/);
 assert.match(view,/cgi-company-layer/);assert.ok(!view.includes('data-plan-layer="drawing"'));
});
test('asset panel retains source conflicts, escapes source text and does not invent missing levels',()=>{const p=referencePlan('Mainland'),a=p.assets.find(a=>a.id==='Mainland-WP1');const html=drawingPanel(a,p.drawingSource);assert.match(html,/-0.008/);assert.match(html,/5.749/);assert.match(html,/confirmation required/);assert.ok(!html.includes('drawing-reference'));const g=p.assets.find(a=>a.id==='Mainland-G03');assert.match(drawingPanel(g,p.drawingSource),/Not listed in the level table/);const malicious={...a,drawing:{...a.drawing,tag:'<script>x</script>'}};assert.ok(!drawingPanel(malicious,p.drawingSource).includes('<script>'));assert.match(drawingLayout(p,0,()=>({color:'#227766'})),/role="button"/);});

test('infrastructure groups retain row quantities and isolate regions and disciplines',()=>{
 const entries=[{scopeId:'Island-EW-ROD',discipline:'CVL',name:'M1-102-SAP-ERF-42-CV001-DWG-XX-000001'},{scopeId:'Island-EW-ROD',discipline:'CVL',name:'M1-102-SAP-ERF-42-CV001-DWG-XX-000001'},{scopeId:'Mainland-EW-ROD',discipline:'CVL',name:'M1-121-SAP-ERF-05-CV001-DWG-XX-000001'},{scopeId:'Island-DC1',discipline:'GEO',name:'M1-102-SAP-DC1-42-GS001-DWG-XX-000001'}];
 const items=infrastructureItems({zone:'Island'},entries);
 assert.equal(items.find(i=>i.key==='roads').total,2);
 assert.equal(items.find(i=>i.key==='geo').total,1);
 assert.equal(items.find(i=>i.key==='utilities').total,0);
 assert.match(infrastructurePanel(items[0]),/42 · 2/);
 assert.ok(!infrastructurePanel(items[0]).includes('05 ·'));
 assert.match(infrastructurePanel(infrastructureItems({zone:'Mainland'},[]).find(i=>i.key==='geo')),/No geotechnical deliverables/);
});
