import test from 'node:test';
import assert from 'node:assert/strict';
import {stageLabel} from '../delivery-core.mjs';
import {stageScope,stageGroupScope,deliveryMatrixStages,deliveryCounts,incomingStage} from '../delivery-monitor-core.mjs';
test('RIBA 4 uses only code 42 and preserves contractual versus added scope',()=>{
 assert.match(stageLabel('42'),/RIBA 4/);assert.match(stageLabel('50'),/Stage to confirm/);
 assert.equal(stageScope('Island-G01','42'),'contractual');assert.equal(stageScope('Island-G01','50'),null);
 assert.equal(stageScope('Mainland-EW-ROD','05'),'contractual');assert.equal(stageScope('Mainland-EW-ROD','42'),'additional');
 assert.equal(stageScope('unknown','50'),null);assert.equal(stageScope('Island-G01','32'),'additional');
 assert.equal(stageScope('Mainland-EW-ROD','32'),null);
 assert.equal(incomingStage('Island-G01'),'RIBA 3');assert.equal(incomingStage('Mainland-EW-ROD'),'RIBA 4');
});
test('additional stage column does not invent deliverables or alter mixed scope',()=>{
 const rows=[{scopeId:'Island-G01',stage:'05',state:'outstanding'},{scopeId:'Mainland-EW-ROD',stage:'05',state:'progress'}];
 assert.deepEqual(deliveryMatrixStages(rows),['32','42','05']);assert.equal(deliveryCounts(rows).total,2);
 assert.deepEqual(deliveryMatrixStages(rows.slice(1)),['42','05']);
 assert.equal(stageGroupScope(rows,'32'),null);assert.equal(stageGroupScope(rows,'32','Island-G01'),'additional');
 assert.equal(stageGroupScope(rows,'32','Mainland-EW-ROD'),null);
 assert.equal(stageGroupScope([{scopeId:'Island-EW-UTL',stage:'32'}],'32','Island-EW-UTL'),'additional');
 assert.equal(stageGroupScope([{scopeId:'Island-EW-UTL',stage:'42'}],'32','Island-EW-UTL'),null);
 assert.equal(stageGroupScope([{scopeId:'Island-EW-UTL',stage:'42'}],'32'),null);
 assert.equal(stageGroupScope([{scopeId:'Mainland-EW-UTL',stage:'42'}],'32','Mainland-EW-UTL'),null);
 assert.equal(stageGroupScope(rows,'50'),null);assert.equal(stageGroupScope(rows,'05'),'contractual');
 assert.equal(stageGroupScope(rows,'42'),null);assert.equal(stageGroupScope(rows,'42','Island-G01'),'contractual');
 for(const [scopeId,stage] of [['Project-GEN','XX'],['Project-ATM-GEN','05'],['Island-G01','22'],['Mainland-EW-ROD','32']]){
  assert.equal(stageGroupScope([{scopeId,stage}],stage,scopeId),'additional');
  assert.equal(stageGroupScope([{scopeId,stage}],stage),'additional');
 }
 assert.equal(stageGroupScope([{scopeId:'Island-G01',stage:'05'},{scopeId:'Project-ATM-GEN',stage:'05'}],'05'),null);
 assert.deepEqual(deliveryMatrixStages([]),[]);
});
