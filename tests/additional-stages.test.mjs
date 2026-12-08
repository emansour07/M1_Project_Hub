import test from 'node:test';
import assert from 'node:assert/strict';
import {stageLabel} from '../delivery-core.mjs';
import {stageScope,stageGroupScope,deliveryMatrixStages,deliveryCounts,incomingStage} from '../delivery-monitor-core.mjs';
test('RIBA 4 Tender and IFC remain separate stages',()=>{
 assert.match(stageLabel('42'),/RIBA 4.*Tender/);assert.match(stageLabel('50'),/RIBA 4.*IFC/);
 assert.equal(stageScope('Island-G01','42'),'contractual');assert.equal(stageScope('Island-G01','50'),'additional');
 assert.equal(stageScope('Mainland-EW-ROD','05'),'contractual');assert.equal(stageScope('Mainland-EW-ROD','50'),'additional');
 assert.equal(stageScope('unknown','50'),null);assert.equal(stageScope('Island-G01','32'),'additional');
 assert.equal(stageScope('Mainland-EW-ROD','32'),null);
 assert.equal(incomingStage('Island-G01'),'RIBA 3');assert.equal(incomingStage('Mainland-EW-ROD'),'RIBA 4');
});
test('additional stage column does not invent deliverables or alter mixed scope',()=>{
 const rows=[{scopeId:'Island-G01',stage:'05',state:'outstanding'},{scopeId:'Mainland-EW-ROD',stage:'05',state:'progress'}];
 assert.deepEqual(deliveryMatrixStages(rows),['32','42','50','05']);assert.equal(deliveryCounts(rows).total,2);
 assert.deepEqual(deliveryMatrixStages(rows.slice(1)),['50','05']);
 assert.equal(stageGroupScope(rows,'32'),null);assert.equal(stageGroupScope(rows,'32','Island-G01'),'additional');
 assert.equal(stageGroupScope(rows,'50'),'additional');assert.equal(stageGroupScope(rows,'05'),'contractual');
 assert.equal(stageGroupScope(rows,'42'),null);assert.equal(stageGroupScope(rows,'42','Island-G01'),'contractual');
 assert.deepEqual(deliveryMatrixStages([]),[]);
});
