import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewStages,reviewDisciplines,reviewAssets,reviewPaths,assetNames} from '../workspace-guide.mjs';
import {contractName,contractNameHtml,CONTRACT_NAMES} from '../asset-names.mjs';
import {reviewFolders} from '../acc-folders-data.mjs';

test('folder finder builds paths only from folders that exist in ACC',()=>{
 const stage=reviewStages().find(s=>/RIBA_5/.test(s)),structure=reviewDisciplines(stage).find(d=>/Structure$/.test(d));assert.equal(stage,'4.1.3_RIBA_5_Manufacturing_And_Construction');assert.equal(structure,'4.1.3.2_Structure');
 const p=reviewPaths(stage,structure,'A33');assert.deepEqual(p.upload,{path:['4.0_Review','4.1_Issued_For_Review',stage,structure,'A33','R00'],missing:null});
 assert.deepEqual(p.approved.path.slice(0,5),['4.0_Review','4.2_Approved_Review','4.2.3_RIBA_5_Manufacturing_And_Construction','4.2.3.2_Structure','A33']);assert.equal(p.approved.missing,null);
 // Disciplines are listed in folder-number order, and assets come from either side.
 assert.deepEqual(reviewDisciplines(stage).slice(0,3).map(d=>d.replace(/^[\d.]+_/,'')),['Architecture','Structure','Mechanical']);assert.ok(reviewAssets(stage,structure).includes('A55'),'A55 exists only on the approved side');
 assert.equal(reviewPaths(stage,structure,'A55').upload.missing,'asset');assert.equal(reviewPaths(stage,structure,'ZZ9').approved.missing,'asset');
 // A missing level is reported, never invented.
 assert.deepEqual(reviewPaths('4.1.9_Nothing','x','A33').upload,{path:['4.0_Review','4.1_Issued_For_Review'],missing:'stage'});assert.equal(reviewPaths(stage,'4.1.3.99_Nothing','A33').upload.missing,'discipline');
 const early=reviewStages().find(s=>/RIBA_4/.test(s)),d=reviewDisciplines(early)[0];assert.equal(reviewPaths(early,d,'').upload.path.length,4);assert.match(reviewFolders.readOn,/^\d{4}-\d{2}-\d{2}$/);
});
test('assets carry two names: the descriptive name and, where the client file confirms it, the contractual name',()=>{
 assert.deepEqual(assetNames('A33'),{name:'Utility Staff Accommodation Building',contract:'Utility Staff accommodation Block A'});assert.deepEqual(assetNames('US1'),assetNames('A33'));
 assert.deepEqual(assetNames('WT1'),{name:'Mainland & Island Transfer Water Tank Phase 1',contract:'Water Tank 1'});assert.equal(assetNames('WT2').contract,'Water Tank 2');
 assert.equal(assetNames('SG1_MV_SWITCH_GEAR_BUILDING').contract,'MV Switchgears Building');assert.deepEqual(assetNames('General Report'),{name:'',contract:''});
 // Lookups by scope id or by any of the asset's codes; unconfirmed assets have no contractual name.
 assert.equal(contractName('Island-A36'),'Utility Staff accommodation Block B');assert.equal(contractName('USC'),'Utility Staff accommodation Block C');assert.equal(contractName('Mainland-DI1'),'');assert.equal(contractName('Island-EW-UTL'),'');assert.equal(contractName(''),'');
 assert.equal(contractNameHtml('A57'),'<small class="contract-name">Water Tank 3</small>');assert.equal(contractNameHtml('Mainland-SWR'),'');assert.equal(Object.keys(CONTRACT_NAMES).length,17);
});
